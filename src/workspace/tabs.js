// @ts-check
/** @typedef {'current' | 'left' | 'right' | 'others' | 'all'} CloseMode */

/** @param {string[]} tabs @param {string} anchor @param {CloseMode} mode @param {string[]} pinned */
export function tabsToClose(tabs, anchor, mode, pinned = []) {
  const closable = tabs.filter(id => !pinned.includes(id));
  const index = tabs.indexOf(anchor);
  if (mode === 'all') {
    return closable;
  }
  if (index < 0) {
    return [];
  }
  if (mode === 'left') {
    return tabs.slice(0, index).filter(id => closable.includes(id));
  }
  if (mode === 'right') {
    return tabs.slice(index + 1).filter(id => closable.includes(id));
  }
  if (mode === 'others') {
    return closable.filter(id => id !== anchor);
  }
  return closable.includes(anchor) ? [anchor] : [];
}

/** @param {string[]} tabs @param {string} current @param {string} anchor @param {CloseMode} mode @param {string[]} pinned */
export function planTabClose(tabs, current, anchor, mode, pinned = []) {
  const closing = new Set(tabsToClose(tabs, anchor, mode, pinned));
  const remaining = tabs.filter(id => !closing.has(id));
  let next = current;
  if (closing.has(current)) {
    if (remaining.includes(anchor)) {
      next = anchor;
    } else {
      next = remaining[Math.min(tabs.indexOf(current), remaining.length - 1)] || 'home';
    }
  }
  return { closing: [...closing], remaining, current: next };
}


/** @param {unknown} value */
export function normalizeTabLimit(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 3;
}

/** @param {string[]} tabs @param {string} current @param {number} limit @param {string[]} pinned */
export function limitOpenTabs(tabs, current, limit, pinned = []) {
  const remaining = [...tabs];
  let unpinnedCount = remaining.filter(id => !pinned.includes(id)).length;
  while (unpinnedCount > limit) {
    const oldest = remaining.findIndex(id => id !== current && !pinned.includes(id));
    remaining.splice(oldest,1);
    unpinnedCount -= 1;
  }
  return remaining;
}

/** 固定页放在最前，两个分组各自保留原有顺序。 @param {string[]} tabs @param {string[]} pinned */
export function sortPinnedTabs(tabs, pinned) {
  return [...tabs.filter(id => pinned.includes(id)), ...tabs.filter(id => !pinned.includes(id))];
}
