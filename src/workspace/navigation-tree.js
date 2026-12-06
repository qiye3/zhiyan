// @ts-check
/** @typedef {{id:string, parent?:string|null, deleted?:boolean}} TreeNode */

/** @param {string} id @param {string} root @param {Record<string, TreeNode>} nodes */
export function withinTree(id, root, nodes) {
  let current = id;
  while (nodes[current]) {
    if (current === root) {
      return true;
    }
    current = nodes[current].parent || '';
  }
  return false;
}

/** @param {unknown} saved @param {Record<string, TreeNode>} nodes @param {string[]} tabs */
export function restoreTreeRoots(saved, nodes, tabs) {
  const mapping = saved && typeof saved === 'object' && !Array.isArray(saved)
    ? /** @type {Record<string, unknown>} */ (saved) : {};
  /** @type {Record<string, string|null>} */
  const roots = {};
  for (const id of tabs) {
    const root = mapping[id];
    roots[id] = null;
    if (typeof root === 'string' && nodes[root] && !nodes[root].deleted && withinTree(id,root,nodes)) {
      roots[id] = root;
    }
  }
  return roots;
}
