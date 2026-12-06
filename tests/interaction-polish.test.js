import test from 'node:test';
import assert from 'node:assert/strict';
import { searchPages } from '../src/workspace/search.js';
import { searchMatchRanges } from '../src/workspace/search-query.js';
import { limitOpenTabs, planTabClose, sortPinnedTabs } from '../src/workspace/tabs.js';
import { restoreSession } from '../src/workspace/session.js';
import { createColorCollections } from '../src/workspace/collections.js';

test('multiword search requires every word across title, body and metadata', () => {
  const pages = [
    { id: 'match', title: '算法复杂度', body: '图搜索的正确性与边界条件', tags: ['参考'], props: {} },
    { id: 'missing', title: '算法复杂度', body: '只讨论空间开销', tags: [], props: {} },
  ];
  const hits = searchPages(pages, '算法   正确性 参考');
  assert.deepEqual(hits.map(hit => hit.node.id), ['match']);
  assert.equal(hits[0].position, 4);
  assert.equal(searchPages(pages, '正确性 算法')[0].node.id, 'match');
  assert.deepEqual(searchPages(pages, '算法 不存在'), []);
  const codePage = { id: 'code', title: '代码', body: '第12段\n\nreturn 12', tags: [], props: {} };
  assert.equal(searchPages([codePage], 'return 12')[0].position, codePage.body.indexOf('return 12'));
  assert.deepEqual(searchMatchRanges('return 12', 'return 12'), [{ from: 0, to: 9 }]);
  assert.deepEqual(searchMatchRanges('a+b a+b算法 算法复杂度', 'a+b 算法 算法复杂度'), [
    { from: 0, to: 3 }, { from: 4, to: 7 }, { from: 7, to: 9 }, { from: 10, to: 15 },
  ]);
});

test('pinned tabs survive limits and close operations and restore on the left', () => {
  const tabs = ['first', 'pinned', 'middle', 'active'];
  assert.deepEqual(limitOpenTabs(tabs, 'active', 1, ['pinned']), ['pinned', 'active']);
  assert.deepEqual(sortPinnedTabs(tabs, ['pinned']), ['pinned', 'first', 'middle', 'active']);
  const plan = planTabClose(tabs, 'pinned', 'middle', 'all', ['pinned']);
  assert.deepEqual(plan.remaining, ['pinned']);
  assert.equal(plan.current, 'pinned');
  assert.deepEqual(planTabClose(tabs, 'active', 'pinned', 'current', ['pinned']).closing, []);
  const nodes = Object.fromEntries(tabs.map(id => [id, { id }]));
  const restored = restoreSession({ current: 'active', openTabs: tabs, pinnedTabs: ['missing', 'pinned', 'pinned'] }, nodes, 1400, 1);
  assert.deepEqual(restored.pinnedTabs, ['pinned']);
  assert.deepEqual(restored.openTabs, ['pinned', 'active']);
});

test('category drag ordering persists atomically without changing assignments', async () => {
  let fail = true;
  const collections = createColorCollections({
    initial: {
      colorCategories: ['red', 'blue', 'green'].map(id => ({ id, name: id, color: '#ff0000' })),
      pageCategories: { note: ['red'] },
    },
    flush: async () => {},
    persist: async () => {
      if (fail) {
        throw new Error('写入失败');
      }
    },
    refresh: () => {},
  });
  await assert.rejects(collections.move('green', 'red', 'before'), /写入失败/);
  assert.deepEqual(collections.snapshot().colorCategories.map(category => category.id), ['red', 'blue', 'green']);
  assert.equal(collections.busy, false);
  fail = false;
  await collections.move('green', 'red', 'before');
  assert.deepEqual(collections.snapshot().colorCategories.map(category => category.id), ['green', 'red', 'blue']);
  assert.deepEqual(collections.snapshot().pageCategories, { note: ['red'] });
});
