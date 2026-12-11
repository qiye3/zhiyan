import { isTerm, normalizeTerm, termAliases } from './terms.js';
import { dictionaryGroups } from './dictionary-index.js';
import { createDictionaryDomains } from './dictionary-domains.js';

const titleCollator = new Intl.Collator('zh-CN');

/** 索引只在词条变动时更新，会话保存、滚动和打开同一词典不重新排序。 */
export function createDictionaryModel(getNodes) {
  let source = null;
  const entries = new Map();
  const pending = new Set();
  let rescan = false;
  let orderedPages = null;
  let domains = null;
  let searchCache = null;
  let groupCache = null;

  function update(identifier) {
    const page = source[identifier];
    const previous = entries.get(identifier);
    if (!page || page.deleted || !isTerm(page)) {
      if (entries.delete(identifier)) {
        orderedPages = null;
        domains = null;
        searchCache = null;
        groupCache = null;
      }
      return;
    }
    const aliases = page.props.term_aliases || '';
    const definition = page.props.term_definition || '';
    const domain = page.props.term_domain || '';
    const namesChanged = !previous || previous.title !== page.title || previous.aliases !== aliases;
    const contentChanged = !previous || previous.body !== page.body || previous.definition !== definition;
    const domainChanged = !previous || previous.domain !== domain;
    const replaced = previous?.page !== page;
    if (!namesChanged && !contentChanged && !domainChanged && !replaced) {
      return;
    }
    const entry = {
      page,
      title: page.title,
      aliases,
      definition,
      domain,
      body: page.body,
      names: namesChanged ? [page.title, ...termAliases(page)].map(normalizeTerm) : previous.names,
      text: contentChanged ? null : previous.text,
    };
    entries.set(identifier, entry);
    searchCache = null;
    if (namesChanged || replaced) {
      orderedPages = null;
      groupCache = null;
    }
    if (domainChanged) {
      domains = null;
    }
  }

  function ensureSource() {
    const current = getNodes();
    if (source !== current) {
      source = current;
      entries.clear();
      orderedPages = null;
      domains = null;
      searchCache = null;
      groupCache = null;
      rescan = true;
    }
    const changed = rescan ? new Set([...entries.keys(), ...Object.keys(source)]) : pending;
    for (const identifier of changed) {
      update(identifier);
    }
    pending.clear();
    rescan = false;
  }

  function domainIndex() {
    ensureSource();
    if (!domains) {
      domains = createDictionaryDomains([...entries.values()].map(entry => entry.domain));
    }
    return domains;
  }

  function pages() {
    ensureSource();
    if (!orderedPages) {
      orderedPages = [...entries.values()].map(entry => entry.page)
        .sort((left, right) => titleCollator.compare(left.title, right.title));
    }
    return orderedPages;
  }

  function matchRank(entry, needle) {
    if (entry.names.includes(needle)) {
      return 0;
    }
    if (entry.names.some(name => name.includes(needle))) {
      return 1;
    }
    if (entry.text === null) {
      entry.text = normalizeTerm(entry.definition + ' ' + entry.body);
    }
    return entry.text.includes(needle) ? 2 : -1;
  }

  return {
    invalidate(identifiers) {
      if (identifiers === undefined) {
        rescan = true;
        return;
      }
      for (const identifier of identifiers) {
        pending.add(identifier);
      }
    },
    domains: domainIndex,
    search(query, domain = '') {
      const ordered = pages();
      const needle = normalizeTerm(query);
      if (searchCache?.query === needle && searchCache.domain === domain) {
        return searchCache.pages;
      }
      const domainLookup = domain ? domainIndex() : null;
      const selected = domainLookup ? ordered.filter(page => domainLookup.contains(entries.get(page.id).domain, domain)) : ordered;
      let result = selected;
      if (needle) {
        const ranks = [[], [], []];
        for (const page of selected) {
          const rank = matchRank(entries.get(page.id), needle);
          if (rank >= 0) {
            ranks[rank].push(page);
          }
        }
        result = ranks.flat();
      }
      searchCache = { query: needle, domain, pages: result };
      return result;
    },
    groups(pages) {
      ensureSource();
      if (groupCache?.pages === pages) {
        return groupCache.groups;
      }
      const groups = dictionaryGroups(pages);
      groupCache = { pages, groups };
      return groups;
    },
  };
}
