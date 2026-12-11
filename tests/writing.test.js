import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, knowledgeReferences, externalUrl } from '../src/editor/markdown.js';
import { restoreSession } from '../src/workspace/session.js';
import { createAutosave } from '../src/workspace/autosave.js';

test('reading preserves heading levels and renders common Markdown safely', () => {
  const source = '#### 四级\n\n[资料](https://example.com)\n\n- [x] 已完成\n\n| 甲 | 乙 |\n| -- | -- |\n| 1 | **2** |\n\n<script>window.bad=true</script>\n\n[危险](javascript:alert(1))';
  const html = renderMarkdown(source);
  assert.match(html, /<h4>四级<\/h4>/);
  assert.match(html, /href="https:\/\/example.com\/"/);
  assert.match(html, /type="checkbox" disabled[^>]*checked/);
  assert.match(html, /<thead><tr><th>甲<\/th>/);
  assert.match(html, /<strong>2<\/strong>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /href="javascript:|<script>/);
  assert.equal(externalUrl('file:///etc/passwd'), null);
});

test('knowledge links exclude literal code and preserve link labels', () => {
  const source = '正文 [[company]]\n\n`[[literal]]`\n\n```\n[[block]]\n```';
  assert.deepEqual(knowledgeReferences(source), ['company']);
  const html = renderMarkdown(source, reference => reference === 'company' ? { id: reference, title: '公司' } : null);
  assert.match(html, /data-action="go:company">公司<\/button>/);
  assert.match(html, /<code>\[\[literal\]\]<\/code>/);
  assert.match(html, /<pre[^>]*><code>\[\[block\]\]/);
});

test('knowledge links with a custom title resolve by ID and escape display labels', () => {
  const reference = 'cs_programming_data_representation';
  const source = `[[${reference}|数据类型与数据表示]] [[missing|待补充]]`;
  const resolve = value => value === reference ? { id: value, title: '原标题' } : null;
  const html = renderMarkdown(source, resolve);
  assert.match(html, /data-action="go:cs_programming_data_representation">数据类型与数据表示<\/button>/);
  assert.match(html, /class="missing-link">待补充<\/span>/);
  assert.deepEqual(knowledgeReferences(source), [reference, 'missing']);
  assert.doesNotMatch(renderMarkdown(`[[${reference}|<script>]]`, resolve), /<script>/);
});

test('session restores the current editor and ignores deleted or missing pages', () => {
  const nodes = { note: { body: '已落盘草稿' }, removed: { deleted: true } };
  const session = restoreSession({
    current: 'note', openTabs: ['note', 'note', 'removed'],
    recent: ['removed', 'missing', 'note'], editing: { id: 'note', mode: 'source' },
    treeHidden: true, scroll: 120,
  }, nodes, 1400);
  assert.deepEqual(session.openTabs, ['note']);
  assert.deepEqual(session.recent, ['note']);
  assert.equal(session.edit.draft, '已落盘草稿');
  assert.equal(session.edit.mode, 'source');
  assert.equal(session.treeHidden, true);
  assert.equal(session.scroll, 120);
  assert.equal(restoreSession({ current: 'removed' }, nodes, 1400).current, 'home');
});

test('autosave coalesces typing, flushes navigation and surfaces failed writes', async () => {
  let commits = 0;
  let fail = false;
  const errors = [];
  const autosave = createAutosave(async () => {
    if (fail) throw new Error('写入失败');
    commits += 1;
  }, error => errors.push(error.message), 5);
  autosave.schedule();
  autosave.schedule();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(commits, 1);
  autosave.schedule();
  await autosave.flush();
  assert.equal(commits, 2);
  fail = true;
  autosave.schedule();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(errors, ['写入失败']);
  fail = false;
  await autosave.flush();
  assert.equal(commits, 3);
});

import { searchPages, createReferenceIndex } from '../src/workspace/search.js';

test('search prioritizes exact stock codes and provides body match locations', () => {
  const nodes = [
    { id: 'article', title: '笔记', code: '', body: '观点：现金流改善', tags: [], props: {} },
    { id: 'company', title: '样本公司', code: '000001', body: '', tags: [], props: {} },
  ];
  assert.equal(searchPages(nodes, '000001')[0].node.id, 'company');
  const hit = searchPages(nodes, '现金流')[0];
  assert.equal(hit.position, 3);
  assert.match(hit.excerpt, /现金流改善/);
});

test('references reflect changed targets without reparsing unchanged source text', () => {
  const source = { id: 'source', body: '[[目标]]', relations: [] };
  let targetId = null;
  const index = createReferenceIndex(knowledgeReferences, () => targetId);
  assert.equal(index.outgoing(source).size, 0);
  targetId = 'target';
  const target = { id: targetId, body: '', relations: [] };
  assert.deepEqual(index.related(target, [source, target]).map(node => node.id), ['source']);
});

test('navigation flush includes edits made while a prior write is in flight', async () => {
  let draft = '第一笔';
  let committed = '';
  let writes = 0;
  const autosave = createAutosave(async () => {
    const snapshot = draft;
    await new Promise(resolve => setTimeout(resolve, 10));
    committed = snapshot;
    writes += 1;
    if (writes === 1) draft = '写入期间的新输入';
  }, error => { throw error; }, 5, () => draft !== committed);
  await autosave.flush();
  assert.equal(committed, '写入期间的新输入');
  assert.equal(writes, 2);
});
