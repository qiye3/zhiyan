import { resolveKnowledgeReference, parseSectionReference, knowledgeReferenceTarget } from '../editor/knowledge-reference.js';
import { documentSections } from '../workspace/sections.js';
import { isTerm, normalizeTerm, termAliases } from '../workspace/terms.js';
import { checkText } from './content.js';

export const categories = { content: '正文', math: '公式', links: '链接', terms: '词典' };
export const severity = { error: '错误', review: '待复核', tip: '建议' };
export const rules = {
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

function addName(map, name, page) {
  if (!map.has(name)) {
    map.set(name, new Set());
  }
  map.get(name).add(page);
}

function indexNames(pages) {
  const titles = new Map();
  const terms = new Map();
  const children = new Set();
  for (const page of pages) {
    children.add(page.parent);
    addName(titles, page.title, page);
    if (isTerm(page)) {
      for (const name of [page.title, ...termAliases(page)]) {
        addName(terms, normalizeTerm(name), page);
      }
    }
  }
  return { titles, terms, children };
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
    if (matches.size < 2) {
      continue;
    }
    const others = [...matches].filter(other => other !== page);
    const sameTitle = name === title && others.some(other => normalizeTerm(other.title) === title);
    const examples = others.slice(0, 3).map(other => other.title).join('、');
    report(sameTitle ? 'duplicate' : 'alias', 0, '“' + name + '”也指向 ' + examples + '，可能属于不同领域');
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
  if (link.section) {
    const id = link.page.id;
    if (!index.sections.has(id)) {
      index.sections.set(id, documentSections(link.page.body));
    }
    const { title, occurrence } = parseSectionReference(link.section);
    const exists = index.sections.get(id).some(heading =>
      heading.occurrence === occurrence && normalizeTerm(heading.title) === normalizeTerm(title));
    if (!exists) {
      report('section', offset, target);
    }
  } else if (link.page === page) {
    report('self', offset, '链接指向当前页面');
  }
}

function pageKeys(page) {
  const names = [page.id, page.title];
  if (isTerm(page)) {
    names.push(...termAliases(page));
  }
  return names.map(normalizeTerm);
}

function inspectPage(page, index) {
  const keys = pageKeys(page);
  const dependencies = new Set(keys);
  const issues = [];
  function reporter(field, text) {
    return (rule, offset, detail) => {
      const [category, level, label] = rules[rule];
      const line = text ? text.slice(0, offset).split('\n').length : 0;
      const excerpt = text.slice(Math.max(0, offset - 26), offset + 80).trim();
      issues.push({
        id: page.id, title: page.title, field, rule, category, level, label, line, offset,
        detail: detail.slice(0, 200), excerpt, query: text.slice(offset, offset + 42),
      });
    };
  }
  function checkLink(target, offset, report) {
    const name = knowledgeReferenceTarget(target);
    dependencies.add(normalizeTerm(name));
    dependencies.add(normalizeTerm(name.split('#')[0]));
    checkTarget(target, page, index, report, offset);
  }
  const report = reporter('正文', page.body);
  if (!page.body.trim() && !isTerm(page) && ['article', 'note'].includes(page.type) && !index.children.has(page.id)) {
    report('blank', 0, '该页面没有正文或子页');
  }
  checkText(page.body, report, checkLink);
  if (isTerm(page)) {
    checkTerm(page, index.terms, reporter('词条信息', ''));
    const definition = page.props.term_definition || '';
    checkText(definition, reporter('简释', definition), checkLink);
  }
  const relation = reporter('手动关联', '');
  for (const id of page.relations) {
    dependencies.add(normalizeTerm(id));
    const target = index.get(id);
    if (!target || target.deleted) {
      relation(target ? 'deleted' : 'missing', 0, target?.title || id);
    } else if (target.id === page.id) {
      relation('self', 0, '手动关联指向当前页面');
    }
  }
  return { keys, dependencies, issues, parent: page.parent };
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

export function checkPage(page, { pages, get, resolve }) {
  return inspectPage(page, { ...indexNames(pages), get, resolve, sections: new Map() }).issues;
}

// 只读访问当前页面。编辑、导入或整库恢复时由工作区取消，避免发布混合版本的报告。
export async function scanLibrary({ pages, get, resolve, signal, progress, previous, changed }) {
  if (signal.aborted) {
    return null;
  }
  const index = { ...indexNames(pages), get, resolve, sections: new Map() };
  const issues = [];
  const cache = new Map();
  const keys = previous && changed ? affectedKeys(changed, previous, get) : null;
  let checked = 0;
  let completed = 0;
  let started = performance.now();
  for (const page of pages) {
    if (signal.aborted) {
      return null;
    }
    let entry = previous?.get(page.id);
    if (!keys || !entry || changed.has(page.id) || [...entry.dependencies].some(key => keys.has(key))) {
      entry = inspectPage(page, index);
      checked += 1;
    }
    cache.set(page.id, entry);
    for (const issue of entry.issues) {
      issues.push(issue);
    }
    completed += 1;
    if (performance.now() - started >= 10) {
      progress(completed);
      await new Promise(resume => setTimeout(resume, 0));
      started = performance.now();
    }
  }
  if (signal.aborted) {
    return null;
  }
  const order = { error: 0, review: 1, tip: 2 };
  issues.sort((left, right) => order[left.level] - order[right.level]);
  return { issues, cache, checked, total: pages.length, time: new Date(), affected: new Set(issues.map(issue => issue.id)).size };
}
