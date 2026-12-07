export function createContentNotices(nodes, onChange, duration = 2600) {
  const introduced = new Set(Object.values(nodes)
    .filter(node => node.body.trim() || node.hasContentHistory || node.history.some(revision => revision.body.trim()))
    .map(node => node.id));
  const notices = new Set();
  const expirations = new Map();
  let timer = null;

  function scheduleExpiration() {
    clearTimeout(timer);
    if (!expirations.size) {
      timer = null;
      return;
    }
    const next = Math.min(...expirations.values());
    timer = setTimeout(expireNotices, Math.max(0, next - Date.now()));
  }

  function expireNotices() {
    const now = Date.now();
    for (const [id, expiration] of expirations) {
      if (expiration <= now) {
        notices.delete(id);
        expirations.delete(id);
      }
    }
    onChange();
    scheduleExpiration();
  }

  return {
    has: identifier => notices.has(identifier),
    observe(savedNodes, identifiers = Object.keys(savedNodes)) {
      let changed = false;
      const expiration = Date.now() + duration;
      for (const id of identifiers) {
        const node = savedNodes[id];
        if (!node || node.deleted || introduced.has(node.id) || !node.body.trim()) {
          continue;
        }
        introduced.add(node.id);
        notices.add(node.id);
        changed = true;
        expirations.set(node.id, expiration);
      }
      if (changed) {
        onChange();
        scheduleExpiration();
      }
    },
  };
}
