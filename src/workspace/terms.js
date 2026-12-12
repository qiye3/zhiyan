import { findToken, searchAcronyms, searchTokens } from './search-query.js';

// 词条沿用页面属性，正文、历史、备份和永久链接继续使用原保存链路。
export function isTerm(page) {
  return page?.props?.term_entry === '1';
}

export function normalizeTerm(value) {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export function termAliases(page) {
  return (page.props.term_aliases || '').split(/[\n,，;；]+/).map(alias => alias.trim()).filter(Boolean);
}

export function termProperties({ aliases = '', definition = '', domain = '' }) {
  const uniqueAliases = new Map();
  for (const alias of aliases.split(/[\n,，;；]+/)) {
    if (alias.trim() && !uniqueAliases.has(normalizeTerm(alias))) {
      uniqueAliases.set(normalizeTerm(alias), alias.trim());
    }
  }
  return {
    term_entry: '1',
    term_aliases: [...uniqueAliases.values()].join('\n'),
    term_definition: definition.trim(),
    term_domain: domain.trim(),
  };
}

export function exactTerms(pages, query) {
  const needle = normalizeTerm(query);
  if (!needle) {
    return [];
  }
  return pages.filter(page => !page.deleted && isTerm(page)
    && [page.title, ...termAliases(page)].some(name => normalizeTerm(name) === needle));
}

export function termMatcher(query) {
  const needle = normalizeTerm(query);
  const tokens = searchTokens(needle);
  const acronyms = searchAcronyms(query);
  return function matchRank(entry) {
    if (entry.names.includes(needle)) {
      return 0;
    }
    let rank = 1;
    for (const token of tokens) {
      if (entry.names.some(name => findToken(name, token, acronyms) >= 0)) {
        continue;
      }
      if (entry.text === null) {
        entry.text = normalizeTerm(entry.definition + ' ' + entry.body);
      }
      if (findToken(entry.text, token, acronyms) < 0) {
        return -1;
      }
      rank = 2;
    }
    return rank;
  };
}

export function searchTerms(pages, query, domain = '') {
  const matchRank = termMatcher(query);
  return pages.filter(page => !page.deleted && isTerm(page)
    && (!domain || page.props.term_domain === domain)).map(page => {
    const rank = matchRank({
      names: [page.title, ...termAliases(page)].map(normalizeTerm),
      definition: page.props.term_definition || '',
      body: page.body,
      text: null,
    });
    return { page, rank };
  }).filter(match => match.rank >= 0)
    .sort((left, right) => left.rank - right.rank || left.page.title.localeCompare(right.page.title, 'zh-CN'))
    .map(match => match.page);
}

export function resolveKnowledgePage(nodes, reference) {
  const byId = Object.hasOwn(nodes, reference) ? nodes[reference] : null;
  if (byId && !byId.deleted) {
    return byId;
  }
  const pages = Object.values(nodes).filter(page => !page.deleted);
  const byTitle = pages.filter(page => page.title === reference);
  if (byTitle.length === 1) {
    return byTitle[0];
  }
  // 别名和同名词条可能跨领域重名；有歧义时保留待解析状态，交由查词选择。
  const terms = exactTerms(pages, reference);
  if (terms.length === 1) {
    return terms[0];
  }
  return null;
}


export function restoreTermVisits(saved, nodes) {
  const visits = Array.isArray(saved) ? saved : [];
  return [...new Set(visits)].filter(id => Object.hasOwn(nodes, id) && !nodes[id].deleted && isTerm(nodes[id])).slice(0, 15);
}
