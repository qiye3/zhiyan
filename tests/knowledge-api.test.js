import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { createKnowledgeApi, planMarkdownImports, searchKnowledgePages, readKnowledgePage } from '../src/api/knowledge-api.js';
import { libraryDirectories } from '../src/workspace/library.js';

function workspace() {
  return { format: 'zhiyan-prototype-v1', nodes: structuredClone(initial), fav: [], customAttrs: [], dark: true };
}

const versionFor = identifier => identifier.startsWith('new_') ? 0 : 3;
const createId = () => 'new_generated';

test('API search returns stable IDs, hierarchy and committed versions', () => {
  const data = workspace();
  const result = searchKnowledgePages(data, { query: '002371' }, versionFor);
  assert.equal(result.pages[0].id, 'c002371');
  assert.equal(result.pages[0].version, 3);
  assert.match(result.pages[0].path, /北方华创/);
  const industry = readKnowledgePage(data, 'equipment', versionFor);
  assert.equal(industry.markdown, data.nodes.equipment.body);
  assert.equal(industry.children.length, 7);
  assert.ok(industry.children.some(page => page.id === 'products_section' && page.version === 3));
  assert.throws(() => readKnowledgePage(data, '__proto__', versionFor), /不存在/);
  assert.throws(() => searchKnowledgePages(data, { limit: 101 }, versionFor), /limit/);
});

test('updates preserve company identity, properties, references, Markdown and history', () => {
  const data = workspace();
  data.nodes.c002371.props.products = '已有研究';
  const previous = structuredClone(data.nodes.c002371);
  const markdown = '## 新正文\r\n\r\n==重点== [[equipment]] https://example.com';
  const plan = planMarkdownImports(data, [{ mode: 'replace', page_id: 'c002371', expected_version: 3, markdown }], versionFor, null, createId);
  const page = plan.changes.c002371;
  assert.equal(page.body, markdown);
  for (const field of ['id', 'parent', 'industry', 'code', 'exchange', 'title', 'props', 'relations']) {
    assert.deepEqual(page[field], previous[field], field);
  }
  assert.equal(page.history[0].body, previous.body);
  assert.deepEqual(data.nodes.c002371, previous);
  assert.deepEqual(plan.results[0].unresolved_references, []);
});

test('bad versions, editing targets and duplicate IDs reject entire batches', () => {
  const data = workspace();
  const document = { mode: 'replace', page_id: 'equipment', expected_version: 3, markdown: '正文' };
  assert.throws(() => planMarkdownImports(data, [{ ...document, expected_version: 2 }], versionFor, null, createId), /版本/);
  assert.throws(() => planMarkdownImports(data, [document], versionFor, 'equipment', createId), /正在编辑/);
  assert.throws(() => planMarkdownImports(data, [document, document], versionFor, null, createId), /重复/);
  assert.throws(() => planMarkdownImports(data, [document, { ...document, page_id: 'missing' }], versionFor, null, createId), /不存在/);
});

test('create, append and batch references are planned together without changing the library', () => {
  const data = workspace();
  data.nodes.equipment.body = '已有';
  const plan = planMarkdownImports(data, [
    { mode: 'create', page_id: 'new_note', parent_id: 'personal', title: '新研究', markdown: '[[equipment]]' },
    { mode: 'append', page_id: 'equipment', expected_version: 3, markdown: '新增 [[new_note]]' },
  ], versionFor, null, createId);
  assert.equal(plan.changes.equipment.body, '已有\n\n新增 [[new_note]]');
  assert.equal(plan.changes.new_note.parent, 'personal');
  assert.deepEqual(plan.results.map(result => result.unresolved_references), [[], []]);
  assert.equal(data.nodes.new_note, undefined);
  assert.throws(() => planMarkdownImports(data, [{ mode: 'create', page_id: '__proto__', parent_id: 'personal', title: '无效', markdown: '' }], versionFor, null, createId), /ID 无效/);
});

test('dry runs and invalid batches never back up or commit; successful batches commit once', async () => {
  const data = workspace();
  let backups = 0;
  let commits = 0;
  let editingId = null;
  const api = createKnowledgeApi({
    blocked: () => false,
    flush: async () => {},
    snapshot: () => data,
    versionFor,
    editingId: () => editingId,
    createId,
    backup: async () => {
      backups += 1;
      return '/backup.sqlite';
    },
    commit: async changes => {
      commits += 1;
      Object.assign(data.nodes, changes);
    },
  });
  const parameters = { mode: 'replace', page_id: 'equipment', expected_version: 3, markdown: '原文' };
  await api('import_markdown', { ...parameters, dry_run: true });
  await assert.rejects(api('import_markdown', { ...parameters, dry_run: 'true' }), /布尔/);
  await assert.rejects(api('import_markdown_batch', { documents: [parameters, { ...parameters, expected_version: 2 }] }), /版本/);
  assert.equal(backups, 0);
  assert.equal(commits, 0);
  const result = await api('import_markdown', parameters);
  assert.equal(result.backup_path, '/backup.sqlite');
  assert.equal(backups, 1);
  assert.equal(commits, 1);
  assert.equal(data.nodes.equipment.body, '原文');
  await api('import_markdown', parameters);
  assert.equal(commits, 1);
  editingId = 'equipment';
  await assert.rejects(api('import_markdown', { ...parameters, markdown: '被拒绝' }), /正在编辑/);
  assert.equal(commits, 1);
});

test('backup failures prevent content changes and do not poison later requests', async () => {
  const data = workspace();
  let fail = true;
  let commits = 0;
  const api = createKnowledgeApi({
    blocked: () => false,
    flush: async () => {},
    snapshot: () => data,
    versionFor,
    editingId: () => null,
    createId,
    backup: async () => {
      if (fail) {
        throw new Error('备份失败');
      }
      return '/backup.sqlite';
    },
    commit: async () => { commits += 1; },
  });
  const parameters = { mode: 'replace', page_id: 'equipment', expected_version: 3, markdown: '新正文' };
  await assert.rejects(api('import_markdown', parameters), /备份失败/);
  assert.equal(commits, 0);
  fail = false;
  await api('import_markdown', parameters);
  assert.equal(commits, 1);
});

test('mixed directory imports resolve new parents in any order and appear in library roots', () => {
  const data = workspace();
  const documents = [
    { mode: 'create', page_id: 'new_algebra_note', parent_id: 'new_algebra', title: '线性空间', markdown: '[[new_computing]]' },
    { mode: 'create', page_type: 'module', page_id: 'new_algebra', parent_id: 'new_mathematics', title: '线性代数' },
    { mode: 'create', page_type: 'module', page_id: 'new_mathematics', title: '数学', markdown: '数学知识目录' },
    { mode: 'create', page_type: 'module', page_id: 'new_computing', parent_id: null, title: '计算机科学' },
  ];
  const plan = planMarkdownImports(data, documents, versionFor, null, createId);
  assert.equal(plan.changes.new_mathematics.parent, null);
  assert.equal(plan.changes.new_mathematics.custom, true);
  assert.equal(plan.changes.new_computing.body, '');
  assert.equal(plan.changes.new_algebra.type, 'module');
  assert.equal(plan.changes.new_algebra_note.type, 'article');
  assert.equal(plan.changes.new_algebra_note.parent, 'new_algebra');
  assert.deepEqual(plan.results[0].unresolved_references, []);
  assert.equal(documents[1].markdown, undefined);
  assert.equal(data.nodes.new_mathematics, undefined);
  const updated = { ...data, nodes: { ...data.nodes, ...plan.changes } };
  const roots = libraryDirectories(updated.nodes).map(page => page.id);
  assert.ok(roots.includes('new_mathematics'));
  assert.ok(roots.includes('new_computing'));
  assert.ok(!roots.includes('new_algebra'));
  assert.match(readKnowledgePage(updated, 'new_algebra_note', versionFor).path, /数学 \/ 线性代数 \/ 线性空间/);
  const topLevel = searchKnowledgePages(updated, { parent_id: null, limit: 100 }, versionFor);
  assert.ok(topLevel.pages.some(page => page.id === 'new_mathematics'));
  assert.ok(!topLevel.pages.some(page => page.id === 'new_algebra'));
});

test('directory import rejects invalid hierarchy and type changes without mutating the library', () => {
  const data = workspace();
  const directory = { mode: 'create', page_type: 'module', page_id: 'new_directory', title: '目录' };
  const plan = documents => planMarkdownImports(data, documents, versionFor, null, createId);
  assert.throws(() => plan([{ ...directory, parent_id: 'missing' }]), /不存在/);
  data.nodes.personal.deleted = true;
  assert.throws(() => plan([{ ...directory, parent_id: 'personal' }]), /回收/);
  assert.throws(() => plan([{ ...directory, parent_id: 'c002371' }]), /公司档案/);
  assert.throws(() => plan([{ ...directory, parent_id: 'new_directory' }]), /循环/);
  assert.throws(() => plan([
    { ...directory, parent_id: 'new_other' },
    { ...directory, page_id: 'new_other', parent_id: 'new_directory' },
  ]), /循环/);
  assert.throws(() => plan([directory, directory]), /重复/);
  assert.throws(() => plan([{ ...directory, page_id: 'macro' }]), /已存在/);
  assert.throws(() => plan([{ ...directory, term: {} }]), /词条/);
  assert.throws(() => plan([{ ...directory, page_type: 'company', markdown: '' }]), /page_type/);
  assert.throws(() => plan([{ ...directory, page_type: 'article', markdown: '' }]), /parent_id/);
  assert.throws(() => plan([{ mode: 'replace', page_id: 'macro', page_type: 'module', expected_version: 3, markdown: '' }]), /仅用于新建/);
  assert.equal(data.nodes.new_directory, undefined);
});

function importRuntime() {
  const data = workspace();
  const backups = [];
  let failCommit = false;
  const api = createKnowledgeApi({
    blocked: () => false,
    flush: async () => {},
    snapshot: () => data,
    versionFor,
    editingId: () => null,
    createId,
    backup: async () => {
      backups.push(structuredClone(data));
      return '/backup.sqlite';
    },
    commit: async changes => {
      if (failCommit) {
        throw new Error('保存失败');
      }
      Object.assign(data.nodes, changes);
    },
  });
  return { data, backups, api, setCommitFailure(value) { failCommit = value; } };
}

test('one manual backup covers directory creation and multiple bounded batches', async () => {
  const { data, backups, api } = importRuntime();
  await api('create_directory', { page_id: 'new_mathematics', title: '数学', dry_run: true });
  assert.equal(data.nodes.new_mathematics, undefined);
  assert.equal(backups.length, 0);
  await assert.rejects(api('create_directory', { title: '数学', backup: 'false' }), /backup.*布尔/);
  const original = structuredClone(data);
  assert.equal((await api('backup_library', {})).backup_path, '/backup.sqlite');
  const created = await api('create_directory', { page_id: 'new_mathematics', title: '数学', backup: false });
  assert.equal(created.backup_path, null);
  const documents = Array.from({ length: 50 }, (_, index) => ({
    mode: 'create',
    page_id: 'new_math_' + index,
    parent_id: 'new_mathematics',
    title: '研究 ' + index,
    markdown: '独立正文 ' + index,
  }));
  await assert.rejects(api('import_markdown_batch', { documents: [...documents, { ...documents[0], page_id: 'new_extra' }], backup: false }), /1–50/);
  assert.equal(data.nodes.new_math_0, undefined);
  const first = await api('import_markdown_batch', { documents, backup: false });
  const second = await api('import_markdown_batch', { documents: [{ ...documents[0], page_id: 'new_extra' }], backup: false });
  assert.equal(first.backup_path, null);
  assert.equal(second.backup_path, null);
  assert.equal(data.nodes.new_extra.parent, 'new_mathematics');
  assert.equal(data.nodes.new_math_49.body, '独立正文 49');
  assert.deepEqual(backups, [original]);
  await api('create_directory', { page_id: 'new_computing', title: '计算机科学' });
  assert.equal(backups.length, 2);
  assert.equal(backups[1].nodes.new_computing, undefined);
});

test('skipping backups keeps batch validation, failed-save recovery and update history', async () => {
  const harness = importRuntime();
  const directory = { page_id: 'new_mathematics', title: '数学', backup: false };
  harness.setCommitFailure(true);
  await assert.rejects(harness.api('create_directory', directory), /保存失败/);
  assert.equal(harness.data.nodes.new_mathematics, undefined);
  harness.setCommitFailure(false);
  await harness.api('create_directory', directory);
  const update = { mode: 'replace', page_id: 'equipment', expected_version: 3, markdown: '新的研究', backup: false };
  const previousBody = harness.data.nodes.equipment.body;
  await assert.rejects(harness.api('import_markdown_batch', { documents: [update, { ...update, page_id: 'missing' }], backup: false }), /不存在/);
  assert.equal(harness.data.nodes.equipment.body, previousBody);
  await assert.rejects(harness.api('import_markdown', { ...update, expected_version: 2 }), /版本/);
  const result = await harness.api('import_markdown', update);
  assert.equal(result.backup_path, null);
  assert.equal(harness.data.nodes.equipment.history[0].body, previousBody);
  assert.equal(harness.data.nodes.equipment.body, '新的研究');
  assert.equal(harness.backups.length, 0);
});

test('MCP 分页在同名、排序值和精确命中并存时保持顺序', () => {
  const data = workspace();
  for (let index = 0; index < 140; index++) {
    const id = 'rank_sample_' + index;
    const title = index === 118 ? '专用测试' : '专用测试 ' + (index % 5);
    data.nodes[id] = { ...data.nodes.equipment, id, title, sortOrder: index % 7 };
  }
  const ordered = Object.values(data.nodes).filter(page => page.title.startsWith('专用测试'))
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .sort((left, right) => Number(right.title === '专用测试') - Number(left.title === '专用测试')
      || left.title.localeCompare(right.title, 'zh-CN'));
  for (const offset of [0, 30, 120]) {
    const result = searchKnowledgePages(data, { query: '专用测试', offset }, versionFor);
    assert.deepEqual(result.pages.map(page => page.id), ordered.slice(offset, offset + 30).map(page => page.id));
    assert.equal(result.total, 140);
  }
});
