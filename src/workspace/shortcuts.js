// @ts-check
import { modules } from '../seed.js';

/** @typedef {{id:string, title:string, type:string, code?:string, deleted?:boolean, icon?:object}} ShortcutNode */
const virtualShortcuts = [
  { id:'library', title:'资料库', icon:'book' },
  { id:'companyLibrary', title:'公司', icon:'building' },
  { id:'allstocks', title:'全部公司', icon:'building' },
  { id:'home', title:'首页', icon:'home' },
  { id:'settings', title:'设置与数据', icon:'settings' },
  { id:'trash', title:'回收站', icon:'trash' },
];
const moduleIcons = new Map(modules.map(([id,,icon]) => [id,icon]));
moduleIcons.set('math', 'sigma');
moduleIcons.set('computer_science', 'monitor');
moduleIcons.set('physics', 'atom');
moduleIcons.set('bcs', 'brain');
const pageIcons = {
  industry:'folder', chain:'network', theme:'tag', company:'building',
  note:'note', source:'library', comparison:'note', module:'folder',
};

/** @param {string} pageId */
export function rootModuleIcon(pageId) {
  return moduleIcons.get(pageId);
}

/** @param {Record<string, ShortcutNode>} nodes */
export function shortcutPages(nodes) {
  const pages = Object.values(nodes).filter(node => !node.deleted && node.id !== 'companies').map(node => ({
    id: node.id,
    title: node.title,
    icon: node.icon || rootModuleIcon(node.id) || pageIcons[/** @type {keyof typeof pageIcons} */ (node.type)] || 'file',
    code: node.code || '',
  }));
  return [...virtualShortcuts.map(page => ({ ...page, code:'' })),...pages];
}

/** @param {unknown} saved @param {Record<string, ShortcutNode>} nodes */
export function restoreShortcuts(saved, nodes) {
  const defaults = modules.map(([id]) => id).filter(id => id !== 'companies');
  const shortcutIds = Array.isArray(saved) ? saved : defaults;
  const virtualIds = new Set(virtualShortcuts.map(page => page.id));
  // 回收的页面保留固定 ID，恢复页面后重新出现在快捷访问。
  return [...new Set(shortcutIds.filter(id => typeof id === 'string' && !['companies','favorites','recent'].includes(id)
    && (virtualIds.has(id) || Object.hasOwn(nodes,id))))];
}

/** @param {string[]} ids @param {string} source @param {string} target @param {boolean} after */
export function moveShortcut(ids, source, target, after) {
  if (source === target || !ids.includes(source) || !ids.includes(target)) {
    return ids;
  }
  const reordered = ids.filter(id => id !== source);
  const position = reordered.indexOf(target) + Number(after);
  reordered.splice(position, 0, source);
  return reordered.every((id,index) => id === ids[index]) ? ids : reordered;
}
