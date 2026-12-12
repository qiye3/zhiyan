import { createDictionaryDomains } from '../workspace/dictionary-domains.js';
import { isTerm, normalizeTerm } from '../workspace/terms.js';
import { parseSectionReference } from '../editor/knowledge-reference.js';

export function selectPages(pages, get, scope) {
  const { directory_id: directory, domain } = scope;
  if (!directory && !domain) {
    return pages;
  }
  const domains = domain && createDictionaryDomains(pages.map(page => page.props.term_domain || ''));
  const path = domain?.split('/').map(label => label.trim()).join(' / ');
  return pages.filter(page => {
    if (domains && !domains.contains(page.props.term_domain || '', path)) {
      return false;
    }
    if (!directory) {
      return true;
    }
    const seen = new Set();
    let node = page;
    while (node && !seen.has(node.id)) {
      if (node.id === directory) {
        return true;
      }
      seen.add(node.id);
      node = get(node.parent);
    }
    return false;
  });
}

// 只留短指纹，避免把整篇来源复制进每个词条或工作区设置。
function fingerprint(text) {
  let first = 2166136261;
  let second = 5381;
  for (let position = 0; position < text.length; position++) {
    const code = text.charCodeAt(position);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second, 33) ^ code;
  }
  return [text.length, first >>> 0, second >>> 0].join('.');
}

export function sourceRecord(page, heading, index) {
  const section = heading?.section || '';
  const key = JSON.stringify([page.id, section]);
  if (!index.sources.has(key)) {
    const body = heading ? page.body.slice(heading.from, heading.to) : page.body;
    const title = section ? page.title + ' › ' + parseSectionReference(section).title : page.title;
    index.sources.set(key, {
      key, title, section, id: page.id, version: index.versionFor?.(page.id),
      fingerprint: fingerprint(body.trim().replace(/\r\n/g, '\n')),
    });
  }
  return index.sources.get(key);
}

export function isSourceLine(body, offset) {
  const prefix = body.slice(body.lastIndexOf('\n', offset - 1) + 1, offset);
  if (/^\s*(?:[-*+]\s*)?(?:\*\*)?(?:资料来源|来源|出处)(?:\*\*)?\s*[:：]/.test(prefix)) {
    return true;
  }
  const heading = body.slice(0, offset).lastIndexOf('\n#');
  const section = body.slice(heading < 0 ? 0 : heading + 1, offset);
  return /^#{1,6} +(?:原文展开|来源|出处|资料来源|参考文献)[ \t]*\r?\n/.test(section);
}

function conceptKeys(page) {
  const result = [];
  const definition = normalizeTerm(page.props.term_definition || '');
  if (isTerm(page) && definition.length >= 24) {
    result.push('释义相同:' + definition);
  }
  if (isTerm(page) && page.props.term_domain) {
    const title = normalizeTerm(page.title).replace(/(?:方法|法)$/, '');
    if (title.length >= 4) {
      result.push('同领域名称近似:' + page.props.term_domain + ':' + title);
    }
  }
  if (['article', 'note'].includes(page.type) && page.body.trim().length >= 160) {
    result.push('正文相同:' + page.body.trim().replace(/\r\n/g, '\n'));
  }
  return result;
}

export function addConcepts(groups, page) {
  for (const key of conceptKeys(page)) {
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, page);
    } else if (Array.isArray(existing)) {
      existing.push(page);
    } else {
      groups.set(key, [existing, page]);
    }
  }
}

// 每组只需首篇和第一篇不同标题的文章，避免同名页面两两比较。
export function matchConcepts(key, group, matches) {
  if (!Array.isArray(group)) {
    return;
  }
  const first = group[0];
  const different = group.find(candidate => candidate.title !== first.title);
  const reason = key.slice(0, key.indexOf(':'));
  for (const page of group) {
    if (matches.has(page.id) || (!different && isTerm(page))) {
      continue;
    }
    let other = first;
    if (page.title === first.title) {
      other = different || (page === first ? group[1] : first);
    }
    matches.set(page.id, { reason, other });
  }
}

export function qualityIssues(page, entry, index, incoming, concepts, report) {
  const match = concepts.get(page.id);
  if (match) {
    report('concept', 0, match.reason + ' · ' + match.other.title, { relatedId: match.other.id });
  }
  if (isTerm(page)) {
    if (!entry.hasSource) {
      report('unsourced', 0, '未找到明确的来源标记，可在正文中注明来源');
    }
    return;
  }
  if (index.children.has(page.id)) {
    return;
  }
  if (page.type === 'module' && !page.body.trim()) {
    report('emptyFolder', 0, '目录没有正文或有效子页');
  }
  if (['article', 'note'].includes(page.type) && page.body.trim() && !incoming.has(page.id) && !entry.outgoing.size) {
    report('isolated', 0, '没有与其他有效页面相连的知识链接或手动关联');
  }
}
