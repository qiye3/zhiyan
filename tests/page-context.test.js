import test from 'node:test';
import assert from 'node:assert/strict';
import { pageContextItems } from '../src/workspace/page-context.js';

test('page actions capture the invoking pane, page and current reading state', () => {
  const items = pageContextItems({ id: 'page123', pane: 'side', editing: true, favorite: true, columns: true, focused: true });
  assert.ok(items.every(item => item.action.endsWith(':side:page123')));
  assert.ok(items.find(item => item.label === '取消收藏').checked);
  assert.ok(items.find(item => item.label === '双栏阅读').checked);
  assert.ok(items.some(item => item.label === '切换阅读模式'));
  assert.ok(items.some(item => item.label === '退出全屏阅读'));
  const reading = pageContextItems({ id: 'other', pane: 'main' });
  assert.ok(reading.some(item => item.label === '切换编辑模式'));
  assert.ok(reading.some(item => item.action === 'pageAction:locate:main:other'));
});
