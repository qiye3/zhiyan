import { listTrash, planTrash } from './page-trash.js';
import { rankedResults } from '../workspace/ranked-results.js';
import { healthTools } from '../health/service.js';
import { resolveKnowledgeReference } from '../editor/knowledge-reference.js';
import { createKnowledgeIndex } from '../workspace/knowledge-index.js';
import { builtInIcons, summarizePageIcon } from '../workspace/icons.js';
import { pagePath, requirePage, directorySiblings, isDirectoryPage, planPageIcon, planPageOrder } from './page-metadata.js';
import { sortTreePages } from '../workspace/tree-arrangement.js';
import { parseTermImport } from './term-import.js';
import { validateSnapshot } from '../storage/validation.js';
import { isTerm, termAliases } from '../workspace/terms.js';
import { knowledgeReferences } from '../editor/markdown.js';

const titleOrder = new Intl.Collator('zh-CN');

export function searchKnowledgePages(snapshot, arguments_, versionFor, index) {
  const { query = '', parent_id, limit = 30, offset = 0 } = arguments_;
  if (typeof query !== 'string' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('query 必须是字符串，limit 必须为 1–100 的整数');
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('offset 必须是非负整数');
  }
  if (parent_id !== undefined && parent_id !== null) {
    requirePage(snapshot, parent_id);
  }
  const normalized = query.toLocaleLowerCase();
  const candidates = index?.pages() ?? Object.values(snapshot.nodes);
  const matches = candidates.filter(page => !page.deleted
    && (parent_id === undefined || page.parent === parent_id)
    && (!normalized || [page.id, page.title, page.code || '', ...(isTerm(page) ? termAliases(page) : [])]
      .some(value => value.toLocaleLowerCase().includes(normalized))));
  let ordered;
  if (query || parent_id === undefined) {
    const ranked = rankedResults((left, right) => Number(right.exact) - Number(left.exact)
      || titleOrder.compare(left.page.title, right.page.title)
      || (left.page.sortOrder ?? Number.MAX_SAFE_INTEGER) - (right.page.sortOrder ?? Number.MAX_SAFE_INTEGER), offset + limit);
    for (const page of matches) {
      ranked.add({ page, exact: page.id === query || page.title === query || page.code === query });
    }
    ordered = ranked.finish().rows.map(entry => entry.page);
  } else {
    ordered = sortTreePages(matches);
    if (parent_id === null) {
      const roots = directorySiblings(snapshot.nodes, null);
      ordered = [...roots, ...ordered.filter(page => !isDirectoryPage(page, snapshot.nodes))];
    }
  }
  return {
    total: matches.length,
    next_offset: offset + limit < matches.length ? offset + limit : null,
    pages: ordered.slice(offset, offset + limit).map(page => ({
      id: page.id,
      title: page.title,
      type: isTerm(page) ? 'term' : page.type,
      parent_id: page.parent,
      path: pagePath(snapshot, page),
      version: versionFor(page.id),
      body_length: page.body.length,
      icon: summarizePageIcon(page.icon),
      sort_order: page.sortOrder ?? null,
      reorderable: isDirectoryPage(page, snapshot.nodes),
    })),
  };
}

export function readKnowledgePage(snapshot, identifier, versionFor, index) {
  const page = requirePage(snapshot, identifier);
  const result = {
    id: page.id,
    title: page.title,
    type: page.type,
    parent_id: page.parent,
    path: pagePath(snapshot, page),
    version: versionFor(page.id),
    markdown: page.body,
    status: page.status,
    icon: page.icon ?? null,
    sort_order: page.sortOrder ?? null,
    reorderable: isDirectoryPage(page, snapshot.nodes),
    children: sortTreePages(index?.allChildren(identifier) ?? Object.values(snapshot.nodes)
      .filter(child => !child.deleted && child.parent === page.id))
      .map(child => ({
        id: child.id,
        title: child.title,
        type: child.type,
        version: versionFor(child.id),
        icon: summarizePageIcon(child.icon),
        sort_order: child.sortOrder ?? null,
        reorderable: isDirectoryPage(child, snapshot.nodes),
      })),
  };
  if (isTerm(page)) {
    result.term = {
      aliases: termAliases(page),
      definition: page.props.term_definition || '',
      domain: page.props.term_domain || '',
    };
  }
  return result;
}

function importExistingPage(snapshot, document, versionFor, editingId) {
  const page = requirePage(snapshot, document.page_id);
  if (page.id === editingId) {
    throw new Error('页面正在编辑，请结束编辑后再导入：' + page.title);
  }
  if (!Number.isInteger(document.expected_version) || document.expected_version !== versionFor(page.id)) {
    throw new Error('页面版本已变化；请先 get_page，再使用返回的 version 导入：' + page.id);
  }
  const body = document.mode === 'append'
    ? page.body + (page.body ? '\n\n' : '') + document.markdown : document.markdown;
  const term = parseTermImport(document.term);
  if (term && ['module', 'company', 'industry', 'chain'].includes(page.type)) {
    throw new Error('此类型页面不能直接设为词条：' + page.title);
  }
  const props = term ? { ...page.props, ...term.props } : page.props;
  const relations = term ? [...new Set([...page.relations, ...term.relatedIds])] : page.relations;
  if (body === page.body && JSON.stringify(props) === JSON.stringify(page.props)
      && JSON.stringify(relations) === JSON.stringify(page.relations)) {
    return { page, changed: false };
  }
  const revision = {
    at: new Date().toISOString(),
    reason: term ? 'MCP 导入词条' : 'MCP 导入 Markdown',
    body: page.body,
    status: page.status,
    props: { ...page.props },
    title: page.title,
    valueChain: page.valueChain === undefined ? null : structuredClone(page.valueChain),
  };
  return {
    page: {
      ...page,
      body,
      props,
      relations,
      status: page.status === '待研究' && body.trim() ? '初步研究' : page.status,
      history: [revision, ...page.history],
    },
    changed: true,
  };
}

function createImportedPage(snapshot, document, createId) {
  const pageType = document.page_type === undefined ? 'article' : document.page_type;
  if (!['article', 'module'].includes(pageType)) {
    throw new Error('page_type 必须为 article 或 module');
  }
  const term = parseTermImport(document.term);
  const directory = pageType === 'module';
  if (directory && term) {
    throw new Error('目录不能同时设为词条');
  }
  const parent = document.parent_id ?? null;
  if (parent === null && !directory && !term) {
    throw new Error('新建知识文章需要 parent_id；顶层目录请使用 page_type: module');
  }
  if (parent !== null && typeof parent !== 'string') {
    throw new Error('parent_id 必须为页面 ID 或 null');
  }
  if (typeof document.title !== 'string' || !document.title.trim()) {
    throw new Error('新建页面需要非空 title');
  }
  const identifier = document.page_id || createId();
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(identifier) || ['__proto__', 'constructor', 'prototype'].includes(identifier)) {
    throw new Error('页面 ID 无效：' + identifier);
  }
  if (Object.hasOwn(snapshot.nodes, identifier)) {
    throw new Error('页面 ID 已存在：' + identifier);
  }
  const page = {
    id: identifier,
    title: document.title.trim(),
    type: pageType,
    parent,
    body: document.markdown,
    status: document.markdown.trim() ? '初步研究' : '待研究',
    tags: [],
    props: term ? term.props : {},
    relations: term ? term.relatedIds : [],
    history: [],
  };
  if (directory) {
    page.custom = true;
  }
  return { changed: true, page };
}

export function planMarkdownImports(snapshot, documents, versionFor, editingId, createId) {
  if (!Array.isArray(documents) || !documents.length || documents.length > 50) {
    throw new Error('documents 必须包含 1–50 篇 Markdown');
  }
  const changes = {};
  const results = [];
  const identifiers = new Set();
  for (let document of documents) {
    if (document?.mode === 'create' && document.page_type === 'module' && document.markdown === undefined) {
      document = { ...document, markdown: '' };
    }
    if (!document || typeof document.markdown !== 'string' || !['create', 'append', 'replace'].includes(document.mode)) {
      throw new Error('每篇文档需要 markdown 和 mode（create、append 或 replace）');
    }
    if (document.mode !== 'create' && document.page_type !== undefined) {
      throw new Error('page_type 仅用于新建页面，不能修改已有页类型');
    }
    const imported = document.mode === 'create'
      ? createImportedPage(snapshot, document, createId)
      : importExistingPage(snapshot, document, versionFor, editingId);
    if (identifiers.has(imported.page.id)) {
      throw new Error('同一批次不能重复写入页面：' + imported.page.id);
    }
    identifiers.add(imported.page.id);
    if (imported.changed) {
      changes[imported.page.id] = imported.page;
    }
    results.push({
      id: imported.page.id,
      title: imported.page.title,
      type: imported.page.type,
      parent_id: imported.page.parent,
      changed: imported.changed,
    });
  }
  const updated = { ...snapshot, nodes: { ...snapshot.nodes, ...changes } };
  // 在整批节点齐备后校验父级，允许子页引用同批任意位置的新目录。
  for (const page of Object.values(changes)) {
    if (page.parent !== null) {
      const parent = requirePage(updated, page.parent);
      if (page.type === 'module' && ['company', 'comparison'].includes(parent.type)) {
        throw new Error('不能在公司档案或对比页下新建目录：' + parent.title);
      }
    }
  }
  validateSnapshot(updated);
  const knowledgeIndex = createKnowledgeIndex(() => updated.nodes);
  // 永久 ID 优先。整批只有 ID 引用时，无需为所有页面建立一次性名称索引。
  function resolve(target) {
    const direct = Object.hasOwn(updated.nodes, target) && updated.nodes[target];
    if (direct && !direct.deleted) {
      return direct;
    }
    return knowledgeIndex.resolve(target);
  }
  for (const result of results) {
    result.path = pagePath(updated, updated.nodes[result.id]);
    result.unresolved_references = knowledgeReferences(updated.nodes[result.id].body)
      .filter(reference => !resolveKnowledgeReference(reference, resolve).page);
  }
  return { changes, results };
}

function planKnowledgeChange(snapshot, tool, arguments_, runtime) {
  if (tool === 'set_page_icon' || tool === 'import_page_icon') {
    if (tool === 'import_page_icon' && arguments_.icon?.type !== 'image') {
      throw new Error('import_page_icon 需要 MCP 读取本地图标文件');
    }
    return planPageIcon(snapshot, arguments_, runtime.versionFor, runtime.editingId());
  }
  if (tool === 'reorder_pages') {
    return planPageOrder(snapshot, arguments_, runtime.versionFor, runtime.editingId());
  }
  let documents;
  if (tool === 'create_directory') {
    documents = [{
      mode: 'create',
      page_type: 'module',
      page_id: arguments_.page_id,
      parent_id: arguments_.parent_id,
      title: arguments_.title,
      markdown: '',
    }];
  } else if (tool === 'import_markdown' || tool === 'import_markdown_batch') {
    documents = tool === 'import_markdown' ? [arguments_] : arguments_.documents;
  } else {
    throw new Error('不支持的接口：' + tool);
  }
  return planMarkdownImports(snapshot, documents, runtime.versionFor, runtime.editingId(), runtime.createId);
}

export function createKnowledgeApi(runtime) {
  let queue = Promise.resolve();
  async function execute(tool, arguments_) {
    if (runtime.blocked()) {
      throw new Error('知识库正在处理未完成操作，请稍后重试');
    }
    if (arguments_.dry_run !== undefined && typeof arguments_.dry_run !== 'boolean') {
      throw new Error('dry_run 必须是布尔值');
    }
    if (arguments_.backup !== undefined && typeof arguments_.backup !== 'boolean') {
      throw new Error('backup 必须是布尔值');
    }
    await runtime.flush();
    if (healthTools.has(tool)) {
      return runtime.health(tool, arguments_);
    }
    const snapshot = runtime.snapshot();
    if (tool === 'search_pages') {
      return searchKnowledgePages(snapshot, arguments_, runtime.versionFor, runtime.knowledgeIndex);
    }
    if (tool === 'get_page') {
      return readKnowledgePage(snapshot, arguments_.page_id, runtime.versionFor, runtime.knowledgeIndex);
    }
    if (tool === 'list_trash') {
      return listTrash(snapshot, arguments_, runtime.versionFor);
    }
    if (tool === 'list_icons') {
      return { icons: Object.keys(builtInIcons).map(id => ({ id })), image_max_bytes: 512 * 1024 };
    }
    if (tool === 'backup_library') {
      return { backup_path: await runtime.backup() };
    }
    const trash = tool === 'trash_page' || tool === 'restore_page';
    const plan = trash ? planTrash(snapshot, tool, arguments_, runtime)
      : planKnowledgeChange(snapshot, tool, arguments_, runtime);
    if (arguments_.dry_run ?? trash) {
      return { dry_run: true, pages: plan.results };
    }
    if (!Object.keys(plan.changes).length) {
      return { pages: plan.results, backup_path: null };
    }
    const baseline = Object.fromEntries(Object.keys(plan.changes).map(identifier => [identifier, structuredClone(snapshot.nodes[identifier])]));
    const backupPath = arguments_.backup === false ? null : await runtime.backup();
    plan.verify?.(runtime.snapshot());
    await runtime.commit(plan.changes, baseline);
    return {
      pages: plan.results.map(page => ({ ...page, version: runtime.versionFor(page.id) })),
      backup_path: backupPath,
    };
  }
  return (tool, arguments_) => {
    const request = queue.then(() => execute(tool, arguments_));
    queue = request.catch(() => {});
    return request;
  };
}
