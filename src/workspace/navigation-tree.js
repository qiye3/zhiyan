// @ts-check
import { isTerm } from './terms.js';
/** @typedef {{id:string, parent?:string|null, deleted?:boolean}} TreeNode */
/** @typedef {'library'|'dictionary'} TermSection */
/** @typedef {{parent?:string|null, props?:Record<string,string>}} TermNavigationNode */

/** 页面是否收录为词条，与这次从哪个入口浏览分别记录。 */
/** @param {TermNavigationNode|undefined} page @param {unknown} preferred @returns {TermSection|null} */
export function termNavigationSection(page, preferred = undefined) {
  if (!page || !isTerm(page)) {
    return null;
  }
  if (preferred === 'library' || preferred === 'dictionary') {
    return preferred;
  }
  return page.parent ? 'library' : 'dictionary';
}

/** @param {unknown} saved @param {Record<string, TermNavigationNode>} nodes @param {string[]} tabs */
export function restoreTermSections(saved, nodes, tabs) {
  const mapping = saved && typeof saved === 'object' && !Array.isArray(saved)
    ? /** @type {Record<string, unknown>} */ (saved) : {};
  /** @type {Record<string, TermSection>} */
  const sections = {};
  for (const id of tabs) {
    const section = termNavigationSection(nodes[id], mapping[id]);
    if (section) {
      sections[id] = section;
    }
  }
  return sections;
}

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
