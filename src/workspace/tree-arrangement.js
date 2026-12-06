import { isBuiltInModule } from './library.js';
import { withinTree } from './navigation-tree.js';

export function sortTreePages(pages) {
  return [...pages].sort((left, right) => (left.sortOrder ?? Number.MAX_SAFE_INTEGER)
    - (right.sortOrder ?? Number.MAX_SAFE_INTEGER));
}

export function treeDestination(nodes, sourceId, targetId, position) {
  const source = nodes[sourceId];
  const target = nodes[targetId];
  if (!source || !target || source.deleted || target.deleted || sourceId === targetId
      || ['company', 'comparison'].includes(source.type) || ['company', 'comparison'].includes(target.type)) {
    return null;
  }
  const parent = position === 'inside' ? targetId : target.parent;
  if ((isBuiltInModule(source) && parent !== null) || (source.type !== 'module' && parent === null)
      || (parent !== null && withinTree(parent, sourceId, nodes))) {
    return null;
  }
  return { parent };
}

export function planTreeMove(nodes, sourceId, targetId, position) {
  const destination = treeDestination(nodes, sourceId, targetId, position);
  if (!destination) {
    return null;
  }
  const currentSiblings = sortTreePages(Object.values(nodes).filter(page => !page.deleted
    && page.parent === destination.parent && page.type !== 'company'
    && (destination.parent !== null || page.type === 'module')));
  const siblings = currentSiblings.filter(page => page.id !== sourceId);
  let index = siblings.length;
  if (position !== 'inside') {
    index = siblings.findIndex(page => page.id === targetId) + Number(position === 'after');
  }
  siblings.splice(index, 0, nodes[sourceId]);
  const unchanged = nodes[sourceId].parent === destination.parent
    && siblings.length === currentSiblings.length
    && siblings.every((page, ordinal) => currentSiblings[ordinal].id === page.id);
  if (unchanged) {
    return { parent: destination.parent, updates: [] };
  }
  const updates = siblings.map((page, sortOrder) => ({ id: page.id, parent: destination.parent, sortOrder }))
    .filter(update => nodes[update.id].parent !== update.parent || nodes[update.id].sortOrder !== update.sortOrder);
  return { parent: destination.parent, updates };
}
