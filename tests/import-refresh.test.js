import test from 'node:test';
import assert from 'node:assert/strict';
import { createContentNotices } from '../src/workspace/content-notices.js';
import { createDeferredRefresh } from '../src/workspace/deferred-refresh.js';

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

test('a batch of new pages expires with one directory refresh and session saves add no notices', async () => {
  let refreshes = 0;
  const notices = createContentNotices({}, () => { refreshes += 1; }, 10);
  const pages = Object.fromEntries(Array.from({ length: 50 }, (_, index) => {
    const id = 'term_' + index;
    return [id, { id, body: '正文', history: [] }];
  }));
  notices.observe(pages, []);
  assert.equal(refreshes, 0);
  notices.observe(pages, Object.keys(pages));
  assert.equal(refreshes, 1);
  assert.equal(notices.has('term_0'), true);
  await wait(30);
  assert.equal(refreshes, 2);
  assert.equal(notices.has('term_0'), false);
});

test('import refreshes are coalesced, delayed while scrolling and cancelled by navigation', async () => {
  let refreshes = 0;
  const view = createDeferredRefresh(() => { refreshes += 1; }, 20);
  view.request();
  view.request();
  await wait(10);
  view.onScroll();
  await wait(10);
  assert.equal(refreshes, 0);
  await wait(30);
  assert.equal(refreshes, 1);
  view.request();
  view.cancel();
  await wait(30);
  assert.equal(refreshes, 1);
});
