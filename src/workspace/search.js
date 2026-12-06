// @ts-check
import { isTerm, termAliases, normalizeTerm } from './terms.js';
import { searchTokens } from './search-query.js';
/** @typedef {{id: string, title: string, body: string, code?: string, tags: string[], props: Record<string,string>, relations: string[]}} SearchPage */
/** @param {SearchPage[]} nodes @param {string} query */
export function searchPages(nodes, query) {
  const needle = query.trim().toLowerCase();
  const normalizedNeedle = normalizeTerm(query);
  const tokens = searchTokens(query);
  if (!needle) {
    return [];
  }
  return nodes.map(node => {
    const code = String(node.code || '');
    /** @type {string[]} */
    const aliases = isTerm(node) ? termAliases(node).map(normalizeTerm) : [];
    const exact = [code, node.title].some(value => value.toLowerCase() === needle) || aliases.includes(normalizedNeedle);
    const names = [node.title.toLowerCase(), code.toLowerCase(), ...aliases];
    const body = node.body.toLowerCase();
    const metadata = [...node.tags, ...Object.values(node.props)].join(' ').toLowerCase();
    const tokenRanks = tokens.map(token => {
      if (names.some(name => name.includes(token))) {
        return 1;
      }
      if (body.includes(token)) {
        return 2;
      }
      return metadata.includes(token) ? 3 : 4;
    });
    const rank = exact ? 0 : Math.max(...tokenRanks);
    const positions = tokens.map(token => body.indexOf(token)).filter(position => position >= 0);
    const phrasePosition = body.indexOf(needle);
    let bodyPosition = phrasePosition;
    if (phrasePosition < 0 && positions.length) {
      bodyPosition = Math.min(...positions);
    }
    const start = Math.max(0, bodyPosition - 40);
    const excerpt = bodyPosition >= 0 ? node.body.slice(start, start + needle.length + 110) : '';
    return { node, rank, excerpt, position: bodyPosition };
  }).filter(hit => hit.rank < 4).sort((left, right) => left.rank - right.rank || left.node.title.localeCompare(right.node.title, 'zh-CN'));
}

/** @param {(source: string) => string[]} extractReferences @param {(reference: string) => string | null} resolve */
export function createReferenceIndex(extractReferences, resolve) {
  /** @type {Map<string, {body: string, references: string[]}>} */
  const cache = new Map();
  return {
    /** @param {SearchPage} node */
    outgoing(node) {
      let cached = cache.get(node.id);
      if (cached?.body !== node.body) {
        cached = { body: node.body, references: extractReferences(node.body) };
        cache.set(node.id, cached);
      }
      return new Set(cached.references.map(resolve).filter(Boolean));
    },
    /** @param {SearchPage} node @param {SearchPage[]} nodes */
    related(node, nodes) {
      const targets = new Set([...node.relations, ...this.outgoing(node)]);
      for (const candidate of nodes) {
        if (candidate.relations.includes(node.id) || this.outgoing(candidate).has(node.id)) {
          targets.add(candidate.id);
        }
      }
      targets.delete(node.id);
      return nodes.filter(candidate => targets.has(candidate.id));
    },
  };
}
