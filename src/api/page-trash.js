import { knowledgeReferences } from '../editor/markdown.js';
import { resolveKnowledgeReference } from '../editor/knowledge-reference.js';
import { createKnowledgeIndex } from '../workspace/knowledge-index.js';
import { isBuiltInModule } from '../workspace/library.js';
import { isTerm, termAliases } from '../workspace/terms.js';
import { pagePath } from './page-metadata.js';

function summary(snapshot, page, versionFor) {
  return {
    id: page.id, title: page.title, type: isTerm(page) ? 'term' : page.type,
    path: pagePath(snapshot, page), parent_id: page.parent, version: versionFor(page.id),
    deleted: !!page.deleted,
  };
}

export function listTrash(snapshot, { query = '', offset = 0, limit = 30 }, versionFor) {
  if (typeof query !== 'string' || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('query 须为字符串，offset 须为非负整数，limit 须为 1–100 的整数');
  }
  const name = query.trim().toLocaleLowerCase();
  const matches = Object.values(snapshot.nodes).filter(page => page.deleted &&
    [page.id, page.title, ...termAliases(page)].some(value => value.toLocaleLowerCase().includes(name)));
  matches.sort((a, b) => a.id.localeCompare(b.id));
  return {
    total: matches.length, next_offset: offset + limit < matches.length ? offset + limit : null,
    pages: matches.slice(offset, offset + limit).map(page => summary(snapshot, page, versionFor)),
  };
}

// 先筛选可能命中的页面，再用编辑器的解析器排除代码和公式里的示例。
function blockers(snapshot, page, restoring, runtime) {
  const result = [];
  const parent = snapshot.nodes[page.parent];
  if (restoring) {
    if (parent?.deleted) {
      result.push({ id: parent.id, title: parent.title, reason: '请先恢复父页面' });
    }
    return result;
  }
  const index = runtime.knowledgeIndex ?? createKnowledgeIndex(() => snapshot.nodes);
  const pointsHere = value => resolveKnowledgeReference(value, name => index.resolve(name)).page?.id === page.id;
  function references(text) {
    if (!text?.includes('[[')) {
      return false;
    }
    for (const match of text.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
      if (pointsHere(match[1])) {
        return knowledgeReferences(text).some(pointsHere);
      }
    }
    return false;
  }
  for (const other of Object.values(snapshot.nodes)) {
    if (other.deleted || other.id === page.id) {
      continue;
    }
    const reasons = [];
    if (other.parent === page.id) {
      reasons.push('存在子页面');
    }
    if (other.relations.includes(page.id) || other.industry === page.id) {
      reasons.push('页面关联');
    }
    if (references(other.body)) {
      reasons.push('正文引用');
    }
    if (references(other.props.term_definition)) {
      reasons.push('简释引用');
    }
    if (reasons.length) {
      result.push({ id: other.id, title: other.title, reason: reasons.join('、') });
    }
  }
  return result;
}

export function planTrash(snapshot, tool, args, runtime) {
  const restoring = tool === 'restore_page';
  const { page_id: id, expected_version: version } = args;
  function inspect(current) {
    const page = typeof id === 'string' && Object.hasOwn(current.nodes, id) && current.nodes[id];
    if (!page || !!page.deleted !== restoring) {
      throw new Error(restoring ? '回收站中没有该页面' : '页面不存在或已回收');
    }
    if (isBuiltInModule(page)) {
      throw new Error('内置目录不支持回收操作');
    }
    if (!Number.isSafeInteger(version) || version < 1 || runtime.versionFor(id) !== version) {
      throw new Error('页面版本不匹配，请重新读取 ' + (restoring ? 'list_trash' : 'get_page'));
    }
    if (runtime.editingId() === id || runtime.trashBusy?.(id)) {
      throw new Error('页面正在编辑或分栏中打开，请先结束编辑或关闭分栏');
    }
    const conflicts = blockers(current, page, restoring, runtime);
    if (args.dry_run === false && conflicts.length) {
      throw new Error('无法操作：' + conflicts[0].reason + '（' + conflicts[0].id + '），请预览查看影响');
    }
    return { page, conflicts };
  }
  const { page, conflicts } = inspect(snapshot);
  const changed = { ...page, deleted: !restoring };
  return {
    changes: { [id]: changed },
    results: [{
      ...summary(snapshot, changed, runtime.versionFor),
      can_apply: !conflicts.length, blocker_count: conflicts.length, blockers: conflicts.slice(0, 100),
    }],
    verify: current => {
      if (runtime.blocked()) {
        throw new Error('备份期间工作区状态已变化，请重新预览');
      }
      inspect(current);
    },
  };
}
