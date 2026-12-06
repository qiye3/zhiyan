import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadingHistory } from '../src/editor/reading-history.js';
import { createContentNotices } from '../src/workspace/content-notices.js';

test('reading highlight undo and redo follow page bodies and discard stale edits', () => {
  const history = createReadingHistory();
  history.record('note', '正文', '==正文==');
  assert.equal(history.plan('note', '==正文==', 'undo').body, '正文');
  history.commit('note', 'undo');
  assert.equal(history.plan('note', '正文', 'redo').body, '==正文==');
  history.commit('note', 'redo');
  history.record('note', '==正文==', '==正==文');
  assert.equal(history.plan('note', '==正==文', 'undo').body, '==正文==');
  history.commit('note', 'undo');
  history.record('note', '==正文==', '正==文==');
  assert.equal(history.plan('note', '正==文==', 'redo'), null);
  assert.equal(history.plan('other', '正文', 'undo'), null);
  assert.equal(history.plan('note', '外部改写的正文', 'undo'), null);
  assert.equal(history.plan('note', '正==文==', 'undo'), null);
});

test('body notice appears once for first saved content and expires', async () => {
  const pages = {
    note: { id: 'note', body: '', history: [] },
    known: { id: 'known', body: '已有内容', history: [] },
    cleared: { id: 'cleared', body: '', history: [{ body: '过去的正文' }] },
  };
  let updates = 0;
  const notices = createContentNotices(pages, () => { updates += 1; }, 15);
  notices.observe(pages);
  assert.equal(notices.has('known'), false);
  pages.note.body = '首次正文';
  pages.cleared.body = '重新填写';
  notices.observe(pages);
  assert.equal(notices.has('note'), true);
  assert.equal(notices.has('cleared'), false);
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(notices.has('note'), false);
  pages.note.body = '后续修改';
  notices.observe(pages);
  assert.equal(notices.has('note'), false);
  assert.equal(updates, 2);
});


test('long-page highlight undo stores only the changed text and supports repeated undo and redo', () => {
  const history = createReadingHistory();
  const before = '正文'.repeat(50000) + '重点';
  const after = '正文'.repeat(50000) + '==重点==';
  history.record('long', before, after);
  const planned = history.plan('long', after, 'undo');
  assert.equal(planned.body, before);
  assert.ok(planned.entry.removed.length + planned.entry.inserted.length < 20);
  history.commit('long', 'undo');
  assert.equal(history.plan('long', before, 'redo').body, after);
  history.commit('long', 'redo');
  assert.equal(history.plan('long', after, 'undo').body, before);
});
