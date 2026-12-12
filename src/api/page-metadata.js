import { validatePageIcon, summarizePageIcon } from '../workspace/icons.js';
import { libraryDirectories } from '../workspace/library.js';
import { sortTreePages } from '../workspace/tree-arrangement.js';

export function pagePath(snapshot, page) {
  const titles = [page.title];
  let parent = page.parent;
  while (parent) {
    const ancestor = snapshot.nodes[parent];
    titles.unshift(ancestor.title);
    parent = ancestor.parent;
  }
  return titles.join(' / ');
}

export function requirePage(snapshot, identifier) {
  const page = typeof identifier === 'string' && Object.hasOwn(snapshot.nodes, identifier) ? snapshot.nodes[identifier] : null;
  if (!page || page.deleted) {
    throw new Error('页面不存在或已回收：' + identifier);
  }
  return page;
}

export function directorySiblings(nodes, parentId) {
  const pages = parentId === null
    ? libraryDirectories(nodes, [], true)
    : Object.values(nodes).filter(page => !page.deleted && page.parent === parentId && page.type !== 'company');
  return sortTreePages(pages);
}

export function isDirectoryPage(page, nodes) {
  if (page.parent === null) {
    return page.type === 'module' && page.id !== 'companies';
  }
  return page.type !== 'company' && !['company', 'comparison'].includes(nodes[page.parent].type);
}

function requireVersion(page, expectedVersion, versionFor, editingId) {
  if (page.id === editingId) {
    throw new Error('页面正在编辑，请结束编辑后再修改：' + page.title);
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion !== versionFor(page.id)) {
    throw new Error('页面版本已变化；请先 get_page，再使用返回的 version 修改：' + page.id);
  }
}

export function planPageIcon(snapshot, arguments_, versionFor, editingId) {
  const page = requirePage(snapshot, arguments_.page_id);
  requireVersion(page, arguments_.expected_version, versionFor, editingId);
  if (arguments_.icon !== null) {
    validatePageIcon(arguments_.icon);
  }
  const updated = { ...page };
  if (arguments_.icon === null) {
    delete updated.icon;
  } else {
    updated.icon = structuredClone(arguments_.icon);
  }
  const changed = JSON.stringify(page.icon ?? null) !== JSON.stringify(updated.icon ?? null);
  return {
    changes: changed ? { [page.id]: updated } : {},
    results: [{ id: page.id, title: page.title, changed, icon: summarizePageIcon(updated.icon) }],
  };
}

function orderedDirectoryPages(snapshot, arguments_, versionFor, editingId) {
  const { parent_id: parentId, pages } = arguments_;
  if (parentId !== null) {
    const parent = requirePage(snapshot, parentId);
    if (['company', 'comparison'].includes(parent.type)) {
      throw new Error('此页面不是可排序的资料库目录：' + parent.title);
    }
  }
  if (!Array.isArray(pages) || !pages.length) {
    throw new Error('pages 必须列出该目录的完整同级顺序');
  }
  const siblings = directorySiblings(snapshot.nodes, parentId);
  const identifiers = pages.map(page => page?.page_id);
  if (new Set(identifiers).size !== identifiers.length) {
    throw new Error('排序列表不能包含重复页面');
  }
  const allowed = new Set(siblings.map(page => page.id));
  if (identifiers.length !== siblings.length || identifiers.some(identifier => !allowed.has(identifier))) {
    throw new Error('排序列表必须包含该目录全部现有同级页面；请重新读取目录，不能跨目录移动');
  }
  for (const item of pages) {
    requireVersion(snapshot.nodes[item.page_id], item.expected_version, versionFor, editingId);
  }
  return { siblings, identifiers };
}

export function planPageOrder(snapshot, arguments_, versionFor, editingId) {
  const { siblings, identifiers } = orderedDirectoryPages(snapshot, arguments_, versionFor, editingId);
  const unchanged = siblings.every((page, index) => page.id === identifiers[index]);
  const changes = {};
  const results = identifiers.map((identifier, sortOrder) => {
    const page = snapshot.nodes[identifier];
    const changed = !unchanged && page.sortOrder !== sortOrder;
    if (changed) {
      changes[identifier] = { ...page, sortOrder };
    }
    return {
      id: identifier,
      title: page.title,
      parent_id: page.parent,
      sort_order: changed ? sortOrder : page.sortOrder ?? null,
      changed,
    };
  });
  return {
    changes,
    results,
    // 备份期间仍可使用界面；新建、回收或改挂同级页后须重新规划。
    verify: current => orderedDirectoryPages(current, arguments_, versionFor, editingId),
  };
}
