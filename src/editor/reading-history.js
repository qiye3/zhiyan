function bodyChange(before, after) {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) {
    from++;
  }
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > from && afterEnd > from && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd--;
    afterEnd--;
  }
  return { from, removed: before.slice(from, beforeEnd), inserted: after.slice(from, afterEnd) };
}

function applyChange(body, entry, direction) {
  const removed = direction === 'undo' ? entry.inserted : entry.removed;
  const inserted = direction === 'undo' ? entry.removed : entry.inserted;
  return body.slice(0, entry.from) + inserted + body.slice(entry.from + removed.length);
}

export function createReadingHistory() {
  const pages = new Map();

  function historyFor(identifier) {
    if (!pages.has(identifier)) {
      pages.set(identifier, { undo: [], redo: [], expectedBody: null });
    }
    return pages.get(identifier);
  }

  function plan(identifier, body, direction) {
    const history = historyFor(identifier);
    const entry = history[direction].at(-1);
    if (!entry) {
      return null;
    }
    if (body !== history.expectedBody) {
      pages.delete(identifier);
      return null;
    }
    return { entry, body: applyChange(body, entry, direction) };
  }

  return {
    record(identifier, before, after, label = '高亮') {
      const history = historyFor(identifier);
      if (history.undo.length && history.expectedBody !== before) {
        history.undo = [];
      }
      // 每页只持有一份当前正文；撤销条目保存实际变更，避免每次高亮保留整篇副本。
      history.undo.push({ ...bodyChange(before, after), label });
      history.undo = history.undo.slice(-100);
      history.redo = [];
      history.expectedBody = after;
    },
    plan,
    commit(identifier, direction) {
      const history = historyFor(identifier);
      const entry = history[direction].pop();
      history.expectedBody = applyChange(history.expectedBody, entry, direction);
      const destination = direction === 'undo' ? 'redo' : 'undo';
      history[destination].push(entry);
    },
  };
}
