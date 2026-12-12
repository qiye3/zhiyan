import { rankedResults } from './ranked-results.js';
import { isTerm, normalizeTerm, termAliases } from './terms.js';
import { searchTokens, findToken, searchAcronyms } from './search-query.js';
import { createDictionaryDomains } from './dictionary-domains.js';

const collator = new Intl.Collator('zh-CN');

function indexPage(node) {
  const aliases = isTerm(node) ? termAliases(node).map(normalizeTerm) : [];
  const names = [node.title.toLowerCase(), String(node.code || '').toLowerCase(), ...aliases];
  return {
    names,
    body: (node.body || '').toLowerCase(),
    metadata: [...(node.tags || []), ...Object.values(node.props || {})].join(' ').toLowerCase(),
    domain: node.props?.term_domain || '',
    definition: isTerm(node) ? (node.props.term_definition || '').toLowerCase() : '',
  };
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

export function createPageSearch(getPages, getDomains) {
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

  function domainsFor(pages) {
    if (getDomains) {
      return getDomains();
    }
    return createDictionaryDomains(pages.filter(isTerm).map(node => read(node).domain));
  }

  function belongsTo(node, root, getModule, domains) {
    if (getModule(node.id) === root.id) {
      return true;
    }
    return isTerm(node) && domains.contains(read(node).domain, root.title);
  }

  function compare(left, right) {
    return Number(right.rank === 0) - Number(left.rank === 0)
      || Number(right.local) - Number(left.local)
      || left.rank - right.rank
      || collator.compare(left.node.title, right.node.title);
  }

  function first(pages, text, { field = 'all', root, getModule, localOnly = false } = {}, limit = Infinity) {
    const query = {
      tokens: searchTokens(text),
      needle: text.trim().toLowerCase(),
      normalized: normalizeTerm(text),
      acronyms: searchAcronyms(text),
    };
    const results = rankedResults(compare, limit);
    if (!query.tokens.length) {
      return results.finish();
    }
    const domains = root && domainsFor(pages);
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
      const local = Boolean(root && belongsTo(node, root, getModule, domains));
      if (localOnly && !local) {
        continue;
      }
      results.add({ node, rank: match.rank, position: match.position, local });
    }
    const result = results.finish();
    for (const hit of result.rows) {
      const start = Math.max(0, hit.position - 40);
      hit.excerpt = hit.position < 0 ? '' : hit.node.body.slice(start, start + text.length + 110);
    }
    return result;
  }

  function search(pages, text, options) {
    return first(pages, text, options).rows;
  }

  return { first, search, invalidate, prepare, belongsTo, domainsFor, read };
}

export function searchPages(pages, text) {
  return createPageSearch().search(pages, text);
}
