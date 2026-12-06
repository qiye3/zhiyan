import { isThemeColor } from '../theme.js';
import { matchesSearchQuery } from './search-query.js';

const initialCategories = [
  { id: 'color_red', name: '重点研究', color: '#e5666a' },
  { id: 'color_amber', name: '待复看', color: '#d6a64c' },
  { id: 'color_blue', name: '参考资料', color: '#5798e3' },
];

export function validateColorCollections(data, nodes) {
  if (data.colorCategories === undefined && data.pageCategories === undefined) {
    return;
  }
  const categories = data.colorCategories;
  if (!Array.isArray(categories) || categories.some(category => !category || typeof category.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(category.id)
      || typeof category.name !== 'string' || !category.name.trim() || !isThemeColor(category.color))
      || new Set(categories.map(category => category.id)).size !== categories.length) {
    throw new Error('彩色分类无效');
  }
  const assignments = data.pageCategories;
  if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) {
    throw new Error('页面分类无效');
  }
  const categoryIds = new Set(categories.map(category => category.id));
  for (const [id, values] of Object.entries(assignments)) {
    if (!Object.hasOwn(nodes, id) || !Array.isArray(values) || values.some(value => !categoryIds.has(value))
        || new Set(values).size !== values.length) {
      throw new Error('页面分类引用无效：' + id);
    }
  }
}

export function createColorCollections(options) {
  const { escape: escapeHtml, icon, button } = options;
  let categories;
  let assignments;
  let selectedView;
  let treeHidden;
  let query = '';
  let editingCategory = null;
  let assignmentTargets = [];
  let selected = new Set();
  let bulkMode = false;
  let committing = false;
  let returnToAssignment = false;
  let assignmentDraft = {};

  function restore(data) {
    categories = data.colorCategories || structuredClone(initialCategories);
    assignments = data.pageCategories || {};
    selectedView = data.collectionView?.selected || 'favorites';
    treeHidden = data.collectionView?.treeHidden === true;
    if (!['favorites', 'unclassified', ...categories.map(category => category.id)].includes(selectedView)) {
      selectedView = 'favorites';
    }
    query = '';
    selected = new Set();
    bulkMode = false;
    returnToAssignment = false;
    assignmentDraft = {};
  }
  restore(options.initial);

  function snapshot() {
    return {
      colorCategories: categories,
      pageCategories: assignments,
      collectionView: { selected: selectedView, treeHidden },
    };
  }

  function dots(id) {
    const marked = categories.filter(category => assignments[id]?.includes(category.id));
    if (!marked.length) {
      return '';
    }
    return `<span class="category-dots" aria-label="${escapeHtml(marked.map(category => category.name).join('、'))}">${marked.map(category => `<i class="category-dot" style="--category-color:${category.color}" title="${escapeHtml(category.name)}"></i>`).join('')}</span>`;
  }

  function tree() {
    const row = (view, label, symbol) => `<button class="collection-folder ${selectedView === view ? 'active' : ''}" data-action="collection:view:${view}">${symbol}<span>${escapeHtml(label)}</span></button>`;
    return `<div class="tree-head"><strong>收藏与分类</strong></div>
      <div class="tree-list collection-folders" id="treeList">${row('favorites','全部收藏',icon('star'))}${row('unclassified','未分类收藏',icon('folder'))}
      <div class="collection-folder-heading"><span>彩色分类</span>${button('','collection:new','plus','icon-btn','aria-label="新增分类" title="新增分类"')}</div>
      ${categories.map(category => `<div class="tree-row collection-category ${selectedView === category.id ? 'selected' : ''}" data-category-id="${category.id}" data-tree-page-id="${category.id}"><button class="tree-open" data-action="collection:view:${category.id}" title="${escapeHtml(category.name)}"><i class="category-dot" style="--category-color:${category.color}"></i><span>${escapeHtml(category.name)}</span></button></div>`).join('')}</div>`;
  }

  function visiblePages() {
    return options.pages().filter(page => {
      const favorite = options.isFavorite(page.id);
      let matchesView = assignments[page.id]?.includes(selectedView);
      if (selectedView === 'favorites') {
        matchesView = favorite;
      } else if (selectedView === 'unclassified') {
        matchesView = favorite && !assignments[page.id]?.length;
      }
      return matchesView && matchesSearchQuery(`${page.title} ${page.body} ${Object.values(page.props).join(' ')}`, query);
    });
  }

  function page() {
    const category = categories.find(entry => entry.id === selectedView);
    const title = category?.name || (selectedView === 'unclassified' ? '未分类收藏' : '全部收藏');
    const pages = visiblePages();
    const selectionActions = bulkMode
      ? `<span class="muted">已选 ${selected.size} 项</span>${button('全选','collection:selectAll','','plain')}${button('设置分类','collection:assignSelection','tag','btn',selected.size ? '' : 'disabled')}`
      : `<span class="muted">${pages.length} 项</span>`;
    const bulkButton = button('', 'collection:bulk', bulkMode ? 'x' : 'checkcircle', 'icon-btn', `aria-label="${bulkMode ? '退出批量管理' : '批量管理'}" title="${bulkMode ? '退出批量管理' : '批量管理'}" aria-pressed="${bulkMode}"`);
    return `<div class="page-head"><h1>${category ? `<i class="category-dot" style="--category-color:${category.color}"></i>` : ''}${escapeHtml(title)}</h1>${bulkButton}</div>
      <div class="collection-toolbar"><input class="input" id="collectionQuery" aria-label="搜索收藏与分类" placeholder="搜索当前列表" value="${escapeHtml(query)}"><span class="spacer"></span>${selectionActions}</div>
      <div class="collection-list">${pages.map(node => `<div class="collection-row" data-node-id="${escapeHtml(node.id)}">${bulkMode ? `<input type="checkbox" data-collection-select="${escapeHtml(node.id)}" aria-label="选择 ${escapeHtml(node.title)}" ${selected.has(node.id) ? 'checked' : ''}>` : ''}<button class="list-row" data-action="go:${escapeHtml(node.id)}">${icon('file')}<span class="spacer truncate">${escapeHtml(node.title)}</span>${dots(node.id)}</button><button class="icon-btn" data-action="favoriteNode:${escapeHtml(node.id)}" aria-label="${options.isFavorite(node.id) ? '取消收藏' : '收藏'}" aria-pressed="${options.isFavorite(node.id)}">${icon('star')}</button></div>`).join('') || '<div class="dictionary-empty">暂无页面</div>'}</div>`;
  }

  async function commit(nextCategories, nextAssignments, nextView = selectedView) {
    const previous = { categories, assignments, selectedView };
    committing = true;
    try {
      await options.flush();
      categories = nextCategories;
      assignments = nextAssignments;
      selectedView = nextView;
      await options.persist();
    } catch (error) {
      categories = previous.categories;
      assignments = previous.assignments;
      selectedView = previous.selectedView;
      throw error;
    } finally {
      committing = false;
    }
  }

  function editCategory(id = null, fromAssignment = false) {
    returnToAssignment = fromAssignment;
    if (fromAssignment) {
      captureAssignmentDraft();
    }
    editingCategory = id;
    const category = categories.find(entry => entry.id === id);
    options.modal(category ? '编辑分类' : '新建分类', `<div class="form-field"><label class="form-label" for="categoryName">名称</label><input class="input" id="categoryName" value="${escapeHtml(category?.name || '')}" autocomplete="off"></div><label class="form-label" for="categoryColor">颜色</label><input type="color" id="categoryColor" aria-label="分类颜色" value="${category?.color || '#e5666a'}">`,
      (category ? button('删除分类','collection:delete:'+id,'trash','btn danger') : '')
      + button('取消', fromAssignment ? 'collection:backToAssignment' : 'closeModal') + button('保存','collection:save','save','btn primary'));
  }

  function assign(ids) {
    assignmentTargets = ids;
    assignmentDraft = Object.fromEntries(categories.map(category => {
      const count = ids.filter(id => assignments[id]?.includes(category.id)).length;
      let value = false;
      if (count === ids.length) {
        value = true;
      } else if (count > 0) {
        value = null;
      }
      return [category.id, value];
    }));
    showAssignments();
  }

  function captureAssignmentDraft() {
    for (const checkbox of document.querySelectorAll('[data-category-option]')) {
      assignmentDraft[checkbox.dataset.categoryOption] = checkbox.indeterminate ? null : checkbox.checked;
    }
  }

  function showAssignments() {
    returnToAssignment = false;
    const heading = `<div class="category-picker-heading"><span>彩色分类</span>${button('','collection:newFromAssignment','plus','icon-btn','aria-label="新增分类" title="新增分类"')}</div>`;
    options.modal(assignmentTargets.length === 1 ? '页面分类' : '批量设置分类', `${heading}<div class="category-choices">${categories.map(category => {
      const value = assignmentDraft[category.id];
      return `<div class="category-choice" data-category-id="${category.id}"><label><input type="checkbox" data-category-option="${category.id}" ${value === true ? 'checked' : ''} ${value === null ? 'data-partial="true"' : ''}><i class="category-dot" style="--category-color:${category.color}"></i><span>${escapeHtml(category.name)}</span></label>${button('','collection:editFromAssignment:'+category.id,'edit','icon-btn',`aria-label="编辑 ${escapeHtml(category.name)}"`)}</div>`;
    }).join('')}</div>`,button('取消','closeModal')+button('应用','collection:apply','','btn primary'));
    for (const checkbox of document.querySelectorAll('[data-partial]')) {
      checkbox.indeterminate = true;
    }
  }

  function finishCategoryEdit() {
    options.closeModal();
    options.refresh();
    if (returnToAssignment) {
      showAssignments();
    }
  }

  async function saveCategory() {
    const name = document.getElementById('categoryName').value.trim();
    if (!name) {
      throw new Error('请输入分类名称');
    }
    const category = {
      id: editingCategory || options.createId(),
      name,
      color: document.getElementById('categoryColor').value,
    };
    const next = editingCategory
      ? categories.map(entry => entry.id === editingCategory ? category : entry)
      : [...categories,category];
    await commit(next, assignments);
    if (!editingCategory && returnToAssignment) {
      assignmentDraft[category.id] = true;
    }
    finishCategoryEdit();
  }

  async function deleteCategory(id) {
    const nextAssignments = {};
    for (const [pageId, values] of Object.entries(assignments)) {
      nextAssignments[pageId] = values.filter(value => value !== id);
    }
    const nextView = selectedView === id ? 'favorites' : selectedView;
    await commit(categories.filter(category => category.id !== id), nextAssignments, nextView);
    delete assignmentDraft[id];
    finishCategoryEdit();
  }

  async function moveCategory(id, targetId, position) {
    if (id === targetId || !categories.some(category => category.id === targetId)) {
      return;
    }
    const category = categories.find(entry => entry.id === id);
    const next = categories.filter(entry => entry.id !== id);
    const target = next.findIndex(entry => entry.id === targetId);
    next.splice(target + (position === 'after' ? 1 : 0), 0, category);
    await commit(next, assignments);
    options.refresh();
  }

  async function applyAssignments() {
    const next = { ...assignments };
    const choices = [...document.querySelectorAll('[data-category-option]')];
    for (const pageId of assignmentTargets) {
      // 批量选择里的半选状态保留各页原值，只有明确勾选/取消才改动。
      next[pageId] = categories.filter(category => {
        const checkbox = choices.find(choice => choice.dataset.categoryOption === category.id);
        return checkbox.indeterminate ? assignments[pageId]?.includes(category.id) : checkbox.checked;
      }).map(category => category.id);
    }
    await commit(categories, next);
    options.closeModal();
    options.refresh();
  }

  async function action(command) {
    const [kind, id] = command.split(':');
    if (kind === 'view') {
      selectedView = id;
      selected.clear();
      bulkMode = false;
      query = '';
      options.refresh();
      options.onSessionChange();
    } else if (kind === 'new' || kind === 'edit') {
      editCategory(kind === 'edit' ? id : null);
    } else if (kind === 'newFromAssignment' || kind === 'editFromAssignment') {
      editCategory(kind === 'editFromAssignment' ? id : null, true);
    } else if (kind === 'backToAssignment') {
      showAssignments();
    } else if (kind === 'save') {
      await saveCategory();
    } else if (kind === 'delete') {
      await deleteCategory(id);
    } else if (kind === 'assign' || kind === 'assignSelection') {
      const targets = kind === 'assign' ? [id] : [...selected];
      if (targets.length) {
        assign(targets);
      }
    } else if (kind === 'apply') {
      await applyAssignments();
    } else if (kind === 'clear') {
      selected.clear();
      options.refresh();
    } else if (kind === 'bulk') {
      bulkMode = !bulkMode;
      selected.clear();
      options.refreshPage();
    } else if (kind === 'selectAll') {
      selected = new Set(visiblePages().map(page => page.id));
      options.refreshPage();
    }
  }

  return {
    snapshot, restore, dots, tree, page, action,
    move: moveCategory,
    get busy() { return committing; },
    canMove(source, target) {
      return source !== target && [source, target].every(id => categories.some(category => category.id === id));
    },
    contextItems(id, fromAssignment = false) {
      return [{ label: '编辑分类', action: `collection:${fromAssignment ? 'editFromAssignment' : 'edit'}:${id}` }];
    },
    get treeHidden() { return treeHidden; },
    toggleTree() { treeHidden = !treeHidden; },
    search(value) {
      query = value;
      selected.clear();
      options.refreshPage();
    },
    select(id, checked) {
      if (checked) {
        selected.add(id);
      } else {
        selected.delete(id);
      }
      options.refreshPage();
    },
  };
}
