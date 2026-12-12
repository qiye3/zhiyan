import { sameSource } from './source-text.js';
import { knowledgeReferences } from '../editor/markdown.js';
import { addConcepts, matchConcepts, isSourceLine, qualityIssues, selectPages, sourceRecord } from './quality.js';
import { resolveKnowledgeReference, parseSectionReference, knowledgeReferenceTarget } from '../editor/knowledge-reference.js';
import { documentSections } from '../workspace/sections.js';
import { isTerm, normalizeTerm, termAliases } from '../workspace/terms.js';
import { checkText } from './content.js';

export const categories = { content: '正文', math: '公式', links: '链接', terms: '词典', sources: '来源', structure: '结构' };
export const severity = { error: '错误', review: '待复核', tip: '建议' };
export const rules = {
  sourceChanged: ['sources', 'review', '来源已更新'],
  unsourced: ['sources', 'tip', '词条未注明来源'],
  isolated: ['structure', 'tip', '孤立页面'],
  emptyFolder: ['structure', 'tip', '空目录'],
  concept: ['structure', 'review', '疑似重复概念'],
  blank: ['content', 'tip', '正文为空'],
  codeOpen: ['content', 'error', '代码块未闭合'],
  placeholder: ['content', 'tip', '占位文字'],
  repeated: ['content', 'review', '段落重复'],
  truncated: ['content', 'review', '疑似截断'],
  mathOpen: ['math', 'error', '公式未闭合'],
  inlineOpen: ['math', 'review', '定界符异常'],
  mathError: ['math', 'error', '公式解析失败'],
  missing: ['links', 'error', '链接目标不存在'],
  deleted: ['links', 'review', '目标在回收站'],
  ambiguous: ['links', 'review', '链接有歧义'],
  section: ['links', 'error', '小节不存在'],
  self: ['links', 'tip', '页面自引用'],
  definition: ['terms', 'review', '缺少简释'],
  domain: ['terms', 'tip', '缺少领域'],
  duplicate: ['terms', 'review', '词条同名'],
  alias: ['terms', 'review', '别名有多个含义'],
};

function createScanIndex(get, resolve, baselines, versionFor) {
  return {
    get, resolve, baselines, versionFor,
    titles: new Set(), terms: new Map(), children: new Set(),
    sections: new Map(), sources: new Map(), concepts: new Map(),
  };
}

function indexPage(index, groups, page) {
  index.children.add(page.parent);
  index.titles.add(page.title);
  addConcepts(groups, page);
  if (!isTerm(page)) {
    return;
  }
  const names = new Set([page.title, ...termAliases(page)].map(normalizeTerm));
  for (const name of names) {
    const existing = index.terms.get(name);
    if (!existing) {
      index.terms.set(name, { first: page });
      continue;
    }
    existing.members ??= [existing.first];
    existing.members.push(page);
  }
}

function checkTerm(page, terms, report) {
  if (!page.props.term_definition?.trim()) {
    report('definition', 0, '可补充简短释义，方便阅读时查词');
  }
  if (!page.props.term_domain?.trim()) {
    report('domain', 0, '未设置词条所属领域');
  }
  const title = normalizeTerm(page.title);
  const names = new Set([title, ...termAliases(page).map(normalizeTerm)]);
  for (const name of names) {
    const matches = terms.get(name);
    if (!matches.members) {
      continue;
    }
    if (!matches.group) {
      matches.group = JSON.stringify([name, matches.members.map(match => match.id).sort()]);
      matches.titleCount = matches.members.filter(other => normalizeTerm(other.title) === name).length;
    }
    const sameTitle = name === title && matches.titleCount > 1;
    const examples = matches.members.slice(0, 4).filter(other => other !== page)
      .slice(0, 3).map(other => other.title).join('、');
    const group = matches.group;
    report(sameTitle ? 'duplicate' : 'alias', 0, '“' + name + '”也指向 ' + examples + '，可能属于不同领域', { group });
  }
}

function checkTarget(target, page, index, report, offset) {
  const link = resolveKnowledgeReference(target, index.resolve);
  if (!link.page) {
    const name = link.reference;
    const ambiguous = index.titles.has(name) || index.terms.has(normalizeTerm(name));
    let rule = 'missing';
    if (index.get(name)?.deleted) {
      rule = 'deleted';
    } else if (ambiguous) {
      rule = 'ambiguous';
    }
    report(rule, offset, name);
    return;
  }
  let heading;
  if (link.section) {
    const id = link.page.id;
    if (!index.sections.has(id)) {
      index.sections.set(id, documentSections(link.page.body));
    }
    const { title, occurrence } = parseSectionReference(link.section);
    heading = index.sections.get(id).find(heading =>
      heading.occurrence === occurrence && normalizeTerm(heading.title) === normalizeTerm(title));
    if (!heading) {
      report('section', offset, target);
    }
  } else if (link.page === page) {
    report('self', offset, '链接指向当前页面');
  }
  return { page: link.page, valid: !link.section || !!heading, heading };
}

function pageKeys(page) {
  const names = [page.id, page.title];
  if (isTerm(page)) {
    names.push(...termAliases(page));
  }
  return names.map(normalizeTerm);
}

function reporter(page, issues, field, text) {
  return (rule, offset, detail, metadata) => {
    const [category, level, label] = rules[rule];
    const line = text ? text.slice(0, offset).split('\n').length : 0;
    const excerpt = text.slice(Math.max(0, offset - 26), offset + 80).trim();
    issues.push({
      ...metadata, id: page.id, title: page.title, field, rule, category, level, label, line, offset,
      detail: detail.slice(0, 200), excerpt, query: text.slice(offset, offset + 42),
    });
  };
}

function inspectPage(page, index) {
  const keys = pageKeys(page);
  const dependencies = new Set(keys);
  const issues = [];
  const outgoing = new Set();
  const sources = new Map();
  let hasSource = false;
  function checkLink(target, offset, report, visible) {
    const name = knowledgeReferenceTarget(target);
    dependencies.add(normalizeTerm(name));
    dependencies.add(normalizeTerm(name.split('#')[0]));
    const link = checkTarget(target, page, index, report, offset);
    if (!link || link.page.id === page.id) {
      return;
    }
    outgoing.add(link.page.id);
    if (report === bodyReport && isTerm(page) && isSourceLine(visible, offset)) {
      hasSource = true;
      if (link.valid) {
        const source = sourceRecord(link.page, link.heading, index);
        sources.set(source.key, { source, offset });
      }
    }
  }
  const bodyReport = reporter(page, issues, '正文', page.body);
  if (!page.body.trim() && !isTerm(page) && ['article', 'note'].includes(page.type) && !index.children.has(page.id)) {
    bodyReport('blank', 0, '该页面没有正文或子页');
  }
  const visible = checkText(page.body, bodyReport, checkLink) || '';
  if (isTerm(page)) {
    hasSource ||= /^#{1,6} +(?:资料来源|来源|参考文献|出处|原文展开)[ \t]*\r?\n\s*[^#\s]/m.test(visible)
      || /^\s*(?:[-*+]\s*)?(?:来源|资料来源|出处)[:：]\s*\S/m.test(visible);
    checkTerm(page, index.terms, reporter(page, issues, '词条信息', ''));
    const definition = page.props.term_definition || '';
    checkText(definition, reporter(page, issues, '简释', definition), checkLink);
  }
  const relation = reporter(page, issues, '手动关联', '');
  for (const id of page.relations) {
    dependencies.add(normalizeTerm(id));
    const target = index.get(id);
    if (!target || target.deleted) {
      relation(target ? 'deleted' : 'missing', 0, target?.title || id);
    } else if (target.id === page.id) {
      relation('self', 0, '手动关联指向当前页面');
    } else {
      outgoing.add(id);
    }
  }
  return { keys, dependencies, issues, sources, outgoing, hasSource, parent: page.parent };
}

// 使用变更前后的名称，覆盖改名、别名消歧和已删除目标。父页可能随子页移动变成空页。
function affectedKeys(changed, previous, get) {
  const names = new Set();
  for (const id of changed) {
    const before = previous.get(id);
    const after = get(id);
    for (const key of before?.keys || []) {
      names.add(key);
    }
    if (after && !after.deleted) {
      for (const key of pageKeys(after)) {
        names.add(key);
      }
    }
    for (const parent of [before?.parent, after?.parent]) {
      if (parent) {
        names.add(normalizeTerm(parent));
      }
    }
  }
  return names;
}

function collectIncoming(page, resolve, incoming) {
  const references = knowledgeReferences(page.body);
  if (isTerm(page)) {
    references.push(...knowledgeReferences(page.props.term_definition || ''));
  }
  for (const reference of references) {
    const target = resolveKnowledgeReference(reference, resolve).page;
    if (target && target.id !== page.id) {
      incoming.add(target.id);
    }
  }
  for (const id of page.relations) {
    if (id !== page.id) {
      incoming.add(id);
    }
  }
}

function appendQuality(page, entry, index, incoming, concepts, issues) {
  qualityIssues(page, entry, index, incoming, concepts, reporter(page, issues, '页面', ''));
  for (const { source, offset } of entry.sources.values()) {
    const previous = index.baselines.get(JSON.stringify([page.id, source.key]));
    if (previous && !sameSource(previous, source)) {
      const report = reporter(page, issues, '正文', page.body);
      report('sourceChanged', offset, source.title, { source, previous });
    }
  }
}

export function checkPage(page, { pages, get, resolve, baselines = new Map(), versionFor }) {
  const index = createScanIndex(get, resolve, baselines, versionFor);
  const groups = new Map();
  for (const other of pages) {
    indexPage(index, groups, other);
  }
  for (const [key, group] of groups) {
    matchConcepts(key, group, index.concepts);
  }
  const entry = inspectPage(page, index);
  const incoming = new Set();
  if (!isTerm(page) && !entry.outgoing.size && page.body.trim()) {
    for (const other of pages) {
      const text = other.body + (other.props.term_definition || '');
      if (!other.relations.includes(page.id) && !text.includes(page.id) && !text.includes(page.title)) {
        continue;
      }
      collectIncoming(other, resolve, incoming);
      if (incoming.has(page.id)) {
        break;
      }
    }
  }
  appendQuality(page, entry, index, incoming, index.concepts, entry.issues);
  return entry.issues;
}

// 只读访问当前页面。编辑、导入或整库恢复时由工作区取消，避免发布混合版本的报告。
export async function scanLibrary({
  pages, get, resolve, signal, progress, previous, changed, scope = {},
  baselines = new Map(), versionFor, selected = selectPages(pages, get, scope),
}) {
  if (signal.aborted) {
    return null;
  }
  const index = createScanIndex(get, resolve, baselines, versionFor);
  const incoming = new Set();
  const groups = new Map();
  const scoped = selected === pages ? null : new Set(selected.map(page => page.id));
  const issues = [];
  const cache = new Map();
  // 范围外页面没有旧名称缓存，改名时需重新解析范围内所有引用。
  const outsideChanged = changed && [...changed].some(id => !previous?.has(id));
  const reuse = previous && changed && !(outsideChanged && (scope.directory_id || scope.domain));
  const keys = reuse ? affectedKeys(changed, previous, get) : null;
  const needIncoming = selected.some(page => !isTerm(page) && ['article', 'note'].includes(page.type));
  let checked = 0;
  let completed = 0;
  let started = performance.now();
  // 索引构建和汇总也要让出主线程，尤其是只复查少数页面时。
  async function pause() {
    progress(completed);
    await new Promise(resume => setTimeout(resume, 0));
    started = performance.now();
  }

  for (const page of pages) {
    indexPage(index, groups, page);
    if (needIncoming && scoped && !scoped.has(page.id)) {
      collectIncoming(page, resolve, incoming);
    }
    if (performance.now() - started >= 10) {
      await pause();
      if (signal.aborted) {
        return null;
      }
    }
  }
  for (const [key, group] of groups) {
    matchConcepts(key, group, index.concepts);
    if (performance.now() - started >= 10) {
      await pause();
      if (signal.aborted) {
        return null;
      }
    }
  }
  groups.clear();
  for (const page of selected) {
    if (signal.aborted) {
      return null;
    }
    let entry = previous?.get(page.id);
    if (!keys || !entry || changed.has(page.id) || [...entry.dependencies].some(key => keys.has(key))) {
      entry = inspectPage(page, index);
      checked += 1;
    }
    cache.set(page.id, entry);
    for (const id of entry.outgoing) {
      incoming.add(id);
    }
    for (const issue of entry.issues) {
      issues.push(issue);
    }
    completed += 1;
    if (performance.now() - started >= 10) {
      await pause();
    }
  }
  if (signal.aborted) {
    return null;
  }
  for (const page of selected) {
    appendQuality(page, cache.get(page.id), index, incoming, index.concepts, issues);
    if (performance.now() - started >= 10) {
      await pause();
      if (signal.aborted) {
        return null;
      }
    }
  }
  const order = { error: 0, review: 1, tip: 2 };
  issues.sort((left, right) => order[left.level] - order[right.level]);
  return { issues, cache, checked, total: selected.length, time: new Date(), affected: new Set(issues.map(issue => issue.id)).size };
}
