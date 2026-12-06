import { modules } from '../seed.js';

const builtInIds = new Set(modules.map(([id]) => id));

export function isBuiltInModule(page) {
  return page?.type === 'module' && builtInIds.has(page.id);
}

export function libraryDirectories(nodes, archived = [], includeArchived = false) {
  const builtIn = modules.map(([id]) => nodes[id]).filter(Boolean);
  const custom = Object.values(nodes).filter(page => page.type === 'module' && page.parent === null && !builtInIds.has(page.id));
  const hidden = new Set(archived);
  return [...builtIn,...custom].filter(page => page.id !== 'companies' && !page.deleted
    && (includeArchived || !hidden.has(page.id)));
}
