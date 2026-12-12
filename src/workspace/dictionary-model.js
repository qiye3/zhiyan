import { isTerm, normalizeTerm, termAliases, termMatcher } from './terms.js';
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
  let orderedEntries = null;
  let domains = null;
  let searchCache = null;
  let groupCache = null;

  function update(identifier) {
    const page = source[identifier];
    const previous = entries.get(identifier);
    if (!page || page.deleted || !isTerm(page)) {
      if (entries.delete(identifier)) {
        orderedPages = null;
        orderedEntries = null;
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
    const entry = previous || {};
    Object.assign(entry, {
      page,
      title: page.title,
      aliases,
      definition,
      domain,
      body: page.body,
      names: namesChanged ? [page.title, ...termAliases(page)].map(normalizeTerm) : previous.names,
      text: contentChanged ? null : previous.text,
    });
    entries.set(identifier, entry);
    searchCache = null;
    if (namesChanged || replaced) {
      orderedPages = null;
      orderedEntries = null;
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
      orderedEntries = null;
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
      orderedEntries = [...entries.values()].sort((left, right) => titleCollator.compare(left.title, right.title));
      orderedPages = orderedEntries.map(entry => entry.page);
    }
    return orderedPages;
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
      if (searchCache?.query === query && searchCache.domain === domain) {
        return searchCache.pages;
      }
      const domainLookup = domain ? domainIndex() : null;
      let result = ordered;
      if (query.trim() || domainLookup) {
        const matchRank = query.trim() ? termMatcher(query) : null;
        const ranks = [[], [], []];
        for (const entry of orderedEntries) {
          if (domainLookup && !domainLookup.contains(entry.domain, domain)) {
            continue;
          }
          const rank = matchRank ? matchRank(entry) : 0;
          if (rank >= 0) {
            ranks[rank].push(entry.page);
          }
        }
        result = ranks[0].concat(ranks[1], ranks[2]);
      }
      searchCache = { query, domain, pages: result };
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
