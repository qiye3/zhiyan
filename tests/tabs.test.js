import test from 'node:test';
import assert from 'node:assert/strict';
import { planTabClose, tabsToClose, normalizeTabLimit, limitOpenTabs } from '../src/workspace/tabs.js';
import { restoreSession } from '../src/workspace/session.js';

const tabs = ['first', 'active', 'anchor', 'last'];

test('closing left/right/other tabs uses the clicked tab as its boundary', () => {
  assert.deepEqual(tabsToClose(tabs, 'anchor', 'left'), ['first', 'active']);
  assert.deepEqual(tabsToClose(tabs, 'anchor', 'right'), ['last']);
  assert.deepEqual(tabsToClose(tabs, 'anchor', 'others'), ['first', 'active', 'last']);
  assert.deepEqual(tabsToClose(tabs, 'first', 'left'), []);
  assert.deepEqual(tabsToClose(tabs, 'last', 'right'), []);
  assert.deepEqual(tabsToClose(tabs, 'missing', 'others'), []);
});

test('closing a background tab preserves the editor and closing current selects a surviving neighbour', () => {
  assert.deepEqual(planTabClose(tabs, 'active', 'anchor', 'right'), {
    closing: ['last'], remaining: ['first', 'active', 'anchor'], current: 'active',
  });
  assert.equal(planTabClose(tabs, 'active', 'anchor', 'left').current, 'anchor');
  assert.equal(planTabClose(tabs, 'active', 'active', 'current').current, 'anchor');
});

test('closing all tabs persists an empty tab strip instead of creating a replacement tab', () => {
  const plan = planTabClose(tabs, 'active', 'anchor', 'all');
  assert.deepEqual(plan.remaining, []);
  assert.equal(plan.current, 'home');
  const session = restoreSession({ current:'home', openTabs:[] }, {}, 1400);
  assert.deepEqual(session.openTabs, []);
});


test('tab limit closes the earliest opened pages and retains the current page', () => {
  assert.deepEqual(limitOpenTabs(tabs,'last',3),['active','anchor','last']);
  assert.deepEqual(limitOpenTabs(tabs,'first',2),['first','last']);
  assert.deepEqual(limitOpenTabs(tabs,'anchor',1),['anchor']);
  assert.deepEqual(tabs,['first','active','anchor','last']);
  assert.equal(normalizeTabLimit(undefined),3);
  assert.equal(normalizeTabLimit(5),5);
  assert.equal(normalizeTabLimit(0),3);
  const nodes = Object.fromEntries(tabs.map(id => [id,{id}]));
  const session = restoreSession({current:'first',openTabs:tabs},nodes,1400,2);
  assert.deepEqual(session.openTabs,['first','last']);
});
