import { isTerm, normalizeTerm, termAliases } from './terms.js';
import { searchTokens, isSearchBoundary, searchAcronyms } from './search-query.js';

const collator = new Intl.Collator('zh-CN');

function indexPage(node) {
  const aliases = isTerm(node) ? termAliases(node).map(normalizeTerm) : [];
  const names = [node.title.toLowerCase(), String(node.code || '').toLowerCase(), ...aliases];
  return {
    names,
    body: node.body.toLowerCase(),
    metadata: [...node.tags, ...Object.values(node.props)].join(' ').toLowerCase(),
    domains: (node.props.term_domain || '').split(/[;；、\n/]/).map(part => part.trim()),
  };
}

function findToken(text, token, acronyms) {
  let offset = text.indexOf(token);
  while (offset >= 0 && acronyms.has(token) && !isSearchBoundary(text, offset, token.length)) {
    offset = text.indexOf(token, offset + 1);
  }
  return offset;
}

function matchEntry(entry, query, field) {
  let rank = 1;
  let position = Infinity;
  for (const token of query.tokens) {
    const inName = field !== 'body' && entry.names.some(name => findToken(name, token, query.acronyms) >= 0);
    const offset = field === 'title' ? -1 : findToken(entry.body, token, query.acronyms);
    if (offset >= 0) {
      position = Math.min(position, offset);
    }
    if (inName) {
      continue;
    }
    if (offset >= 0) {
      rank = Math.max(rank, 2);
    } else if (field === 'all' && findToken(entry.metadata, token, query.acronyms) >= 0) {
      rank = 3;
    } else {
      return null;
    }
  }
  if (field !== 'body' && entry.names.includes(query.normalized)) {
    rank = 0;
  }
  if (position !== Infinity && query.tokens.length > 1 && !query.acronyms.size) {
    const phrase = entry.body.indexOf(query.needle);
    if (phrase >= 0) {
      position = phrase;
    }
  }
  return { rank, position: position === Infinity ? -1 : position };
}

export function createPageSearch(getPages) {
  let cache = new WeakMap();

  function read(node) {
    if (!cache.has(node)) {
      cache.set(node, indexPage(node));
    }
    return cache.get(node);
  }

  function invalidate(ids) {
    if (!ids) {
      cache = new WeakMap();
      return;
    }
    const pages = getPages();
    for (const id of ids) {
      if (pages[id]) {
        cache.delete(pages[id]);
      }
    }
  }

  function prepare(pages) {
    let offset = 0;
    function advance() {
      const started = performance.now();
      while (offset < pages.length && performance.now() - started < 5) {
        read(pages[offset]);
        offset += 1;
      }
      if (offset < pages.length) {
        setTimeout(advance, 16);
      }
    }
    setTimeout(advance, 100);
  }

  function belongsTo(node, root, getModule) {
    return read(node).domains.includes(root.title) || getModule(node.id) === root.id;
  }

  function search(pages, text, { field = 'all', root, getModule, localOnly = false } = {}) {
    const query = {
      tokens: searchTokens(text),
      needle: text.trim().toLowerCase(),
      normalized: normalizeTerm(text),
      acronyms: searchAcronyms(text),
    };
    const results = [];
    if (!query.tokens.length) {
      return results;
    }
    for (const node of pages) {
      if (field === 'terms' && !isTerm(node)) {
        continue;
      }
      const entry = read(node);
      const match = matchEntry(entry, query, field === 'terms' ? 'all' : field);
      if (!match) {
        continue;
      }
      // 独立词条没有目录父级，按领域归入当前学科。
      const local = Boolean(root && belongsTo(node, root, getModule));
      if (localOnly && !local) {
        continue;
      }
      const start = Math.max(0, match.position - 40);
      const excerpt = match.position < 0 ? '' : node.body.slice(start, start + text.length + 110);
      results.push({ node, ...match, local, excerpt });
    }
    // 精确命中始终排在前面，再优先展示当前学科的结果。
    return results.sort((left, right) => Number(right.rank === 0) - Number(left.rank === 0)
      || Number(right.local) - Number(left.local)
      || left.rank - right.rank
      || collator.compare(left.node.title, right.node.title));
  }

  return { search, invalidate, prepare, belongsTo };
}

export function searchPages(pages, text) {
  return createPageSearch().search(pages, text);
}
