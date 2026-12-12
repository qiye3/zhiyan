import { isTerm, normalizeTerm, termAliases } from './terms.js';

function addMatch(index, name, identifier) {
  if (!index.has(name)) {
    index.set(name, new Set());
  }
  index.get(name).add(identifier);
}

function removeMatch(index, name, identifier) {
  const matches = index.get(name);
  matches.delete(identifier);
  if (!matches.size) {
    index.delete(name);
  }
}

// 仅保存定位所需的元数据；正文与历史继续共用原页面对象。
export function createKnowledgeIndex(getNodes) {
  let source = null;
  const entries = new Map();
  const titles = new Map();
  const termNames = new Map();
  const parents = new Map();
  const childLists = new Map();
  let activePages = null;
  let resolutionVersion = 0;
  let nextOrdinal = 0;
  const pending = new Set();
  let rescan = false;

  function removeNames(entry) {
    removeMatch(titles, entry.title, entry.page.id);
    for (const name of entry.termNames) {
      removeMatch(termNames, name, entry.page.id);
    }
  }

  function update(identifier) {
    const previous = entries.get(identifier);
    const page = source[identifier];
    const active = !!page && !page.deleted;
    const term = isTerm(page);
    const aliases = page?.props?.term_aliases || '';
    const namesChanged = active !== !!previous?.active || (active && (
      previous?.title !== page.title || previous?.term !== term || previous?.aliases !== aliases
    ));
    const childrenChanged = active !== !!previous?.active || previous?.page !== page
      || previous?.parent !== page?.parent || previous?.type !== page?.type
      || previous?.sortOrder !== page?.sortOrder;

    if (namesChanged && previous?.active) {
      removeNames(previous);
    }
    if (childrenChanged && previous?.active) {
      removeMatch(parents, previous.parent, identifier);
      childLists.delete(previous.parent);
    }
    if (!page) {
      entries.delete(identifier);
      activePages = null;
      if (namesChanged) {
        resolutionVersion += 1;
      }
      return;
    }
    let names = previous?.termNames || [];
    if (namesChanged) {
      names = term ? [...new Set([page.title, ...termAliases(page)].map(normalizeTerm))] : [];
    }
    const entry = {
      page,
      active,
      title: page.title,
      term,
      aliases,
      termNames: names,
      parent: page.parent,
      type: page.type,
      sortOrder: page.sortOrder,
      ordinal: previous?.ordinal ?? nextOrdinal++,
    };
    entries.set(identifier, entry);
    // 正文与目录顺序变化不会让全库知识链接重新解析。
    if (namesChanged) {
      resolutionVersion += 1;
      if (active) {
        addMatch(titles, entry.title, identifier);
        for (const name of names) {
          addMatch(termNames, name, identifier);
        }
      }
    }
    if (childrenChanged && active) {
      addMatch(parents, entry.parent, identifier);
      childLists.delete(entry.parent);
    }
    if (active !== !!previous?.active || page !== previous?.page) {
      activePages = null;
    }
  }

  function ensureSource() {
    const current = getNodes();
    if (source !== current) {
      source = current;
      entries.clear();
      titles.clear();
      termNames.clear();
      parents.clear();
      childLists.clear();
      activePages = null;
      nextOrdinal = 0;
      resolutionVersion += 1;
      rescan = true;
    }
    const changed = rescan ? new Set([...entries.keys(), ...Object.keys(source)]) : pending;
    for (const identifier of changed) {
      update(identifier);
    }
    pending.clear();
    rescan = false;
  }

  function uniquePage(matches) {
    if (matches?.size === 1) {
      return source[matches.values().next().value];
    }
    return null;
  }

  return {
    // 延迟到读取时更新，保存失败回滚后不会保留未落盘的定位信息。
    invalidate(identifiers) {
      if (identifiers === undefined) {
        rescan = true;
        return;
      }
      for (const identifier of identifiers) {
        pending.add(identifier);
      }
    },
    get resolutionVersion() {
      ensureSource();
      return resolutionVersion;
    },
    resolve(reference) {
      ensureSource();
      const byId = Object.hasOwn(source, reference) ? source[reference] : null;
      if (byId && !byId.deleted) {
        return byId;
      }
      const byTitle = uniquePage(titles.get(reference));
      if (byTitle) {
        return byTitle;
      }
      // 同名标题仍可由唯一词条消歧，与原解析顺序一致。
      const normalized = normalizeTerm(reference);
      return normalized ? uniquePage(termNames.get(normalized)) : null;
    },
    pages() {
      ensureSource();
      if (!activePages) {
        activePages = [...entries.values()].filter(entry => entry.active).map(entry => entry.page);
      }
      return activePages;
    },
    // MCP 还需要公司档案，保留完整子列表，沿用节点原始次序。
    allChildren(parent) {
      ensureSource();
      return [...(parents.get(parent) || [])].map(id => entries.get(id))
        .sort((left, right) => left.ordinal - right.ordinal).map(entry => entry.page);
    },
    children(parent) {
      ensureSource();
      if (!childLists.has(parent)) {
        const siblings = [...(parents.get(parent) || [])].map(identifier => entries.get(identifier))
          .filter(entry => entry.type !== 'company');
        siblings.sort((left, right) => (left.sortOrder ?? Number.MAX_SAFE_INTEGER)
          - (right.sortOrder ?? Number.MAX_SAFE_INTEGER) || left.ordinal - right.ordinal);
        childLists.set(parent, siblings.map(entry => entry.page));
      }
      return childLists.get(parent);
    },
  };
}
