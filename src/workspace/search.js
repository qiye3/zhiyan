// @ts-check
export { searchPages, createPageSearch } from './page-search.js';
/** @typedef {{id: string, title: string, body: string, code?: string, tags: string[], props: Record<string,string>, relations: string[]}} SearchPage */
/**
 * @param {(source: string) => string[]} extractReferences
 * @param {(reference: string) => string | null} resolve
 * @param {(() => number) | null} resolutionVersion
 */
export function createReferenceIndex(extractReferences, resolve, resolutionVersion = null) {
  /** @typedef {{body: string, references: string[], outgoing: Set<string>, targets: Set<string>, version: number | symbol}} ReferenceEntry */
  /** @type {Map<string, ReferenceEntry>} */
  const cache = new Map();
  /** @type {Map<string, Set<string>>} */
  const incoming = new Map();
  /** @type {Set<string>} */
  const dirty = new Set();
  /** @type {SearchPage[] | null} */
  let indexedPages = null;
  /** @type {Map<string, number>} */
  let positions = new Map();
  /** @type {Map<string, SearchPage>} */
  let pagesById = new Map();
  /** @type {number | symbol | null} */
  let indexedVersion = null;

  /** @param {string} identifier @param {Set<string>} targets */
  function removeEdges(identifier, targets) {
    for (const target of targets) {
      const sources = /** @type {Set<string>} */ (incoming.get(target));
      sources.delete(identifier);
      if (!sources.size) {
        incoming.delete(target);
      }
    }
  }

  /** @param {SearchPage} node @param {number | symbol} version */
  function update(node, version) {
    const previous = cache.get(node.id);
    const bodyChanged = previous?.body !== node.body;
    const references = previous && !bodyChanged ? previous.references : extractReferences(node.body);
    /** @type {Set<string>} */
    let outgoing = previous?.outgoing || new Set();
    if (!previous || bodyChanged || previous.version !== version) {
      outgoing = new Set();
      for (const reference of references) {
        const target = resolve(reference);
        if (target) {
          outgoing.add(target);
        }
      }
    }
    const targets = new Set([...node.relations, ...outgoing]);
    if (previous) {
      removeEdges(node.id, previous.targets);
    }
    for (const target of targets) {
      if (!incoming.has(target)) {
        incoming.set(target, new Set());
      }
      const sources = /** @type {Set<string>} */ (incoming.get(target));
      sources.add(node.id);
    }
    cache.set(node.id, {
      body: node.body,
      references,
      outgoing,
      targets,
      version,
    });
    dirty.delete(node.id);
    return outgoing;
  }

  /** @param {SearchPage[]} pages */
  function synchronize(pages) {
    // 未提供名称版本时保留动态解析语义；工作区通过版本和失效通知走增量路径。
    const version = resolutionVersion ? resolutionVersion() : Symbol();
    if (pages !== indexedPages) {
      pagesById = new Map(pages.map(page => [page.id, page]));
      positions = new Map(pages.map((page, index) => [page.id, index]));
      for (const [identifier, entry] of cache) {
        if (!pagesById.has(identifier)) {
          removeEdges(identifier, entry.targets);
          cache.delete(identifier);
        }
      }
      for (const page of pages) {
        update(page, version);
      }
      indexedPages = pages;
    } else if (version !== indexedVersion) {
      for (const page of pages) {
        update(page, version);
      }
    } else {
      for (const identifier of dirty) {
        const page = pagesById.get(identifier);
        if (page) {
          update(page, version);
        }
      }
    }
    dirty.clear();
    indexedVersion = version;
  }

  return {
    /** @param {string[] | undefined} identifiers */
    invalidate(identifiers) {
      if (identifiers === undefined) {
        cache.clear();
        incoming.clear();
        indexedPages = null;
        pagesById.clear();
        positions.clear();
        indexedVersion = null;
        dirty.clear();
        return;
      }
      for (const identifier of identifiers) {
        dirty.add(identifier);
      }
    },
    /** @param {SearchPage} node */
    outgoing(node) {
      const version = resolutionVersion ? resolutionVersion() : Symbol();
      const cached = cache.get(node.id);
      if (cached?.body === node.body && cached.version === version && !dirty.has(node.id)) {
        return cached.outgoing;
      }
      return update(node, version);
    },
    /** @param {SearchPage} node @param {SearchPage[]} pages */
    related(node, pages) {
      synchronize(pages);
      const entry = /** @type {ReferenceEntry} */ (cache.get(node.id));
      const targets = new Set([
        ...entry.targets,
        ...(incoming.get(node.id) || []),
      ]);
      targets.delete(node.id);
      return [...targets].filter(identifier => pagesById.has(identifier))
        .sort((left, right) => (positions.get(left) ?? 0) - (positions.get(right) ?? 0))
        .map(identifier => /** @type {SearchPage} */ (pagesById.get(identifier)));
    },
  };
}
