export function createContentNotices(nodes, onChange, duration = 2600) {
  const introduced = new Set(Object.values(nodes)
    .filter(node => node.body.trim() || node.hasContentHistory || node.history.some(revision => revision.body.trim()))
    .map(node => node.id));
  const notices = new Set();

  return {
    has: identifier => notices.has(identifier),
    observe(savedNodes) {
      let changed = false;
      for (const node of Object.values(savedNodes)) {
        if (node.deleted || introduced.has(node.id) || !node.body.trim()) {
          continue;
        }
        introduced.add(node.id);
        notices.add(node.id);
        changed = true;
        setTimeout(() => {
          notices.delete(node.id);
          onChange();
        }, duration);
      }
      if (changed) {
        onChange();
      }
    },
  };
}
