import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { shortcutPages, restoreShortcuts, moveShortcut } from '../src/workspace/shortcuts.js';
import { restoreSession } from '../src/workspace/session.js';

test('initial shortcuts contain the knowledge system without fixed navigation entries', () => {
  const shortcuts = restoreShortcuts(undefined,initial);
  assert.deepEqual(shortcuts,['macro','market','industry','chain','theme','method','cases','personal','sources']);
  assert.deepEqual(restoreShortcuts([],initial),[]);
  assert.equal(shortcutPages(initial).some(page => ['favorites','recent'].includes(page.id)),false);
  assert.deepEqual(restoreShortcuts(['favorites','recent','equipment'],initial),['equipment']);
});

test('pins retain identity across renaming and recycling and ignore unknown targets', () => {
  const nodes = structuredClone(initial);
  nodes.equipment.title = '设备研究';
  nodes.equipment.deleted = true;
  const shortcuts = restoreShortcuts(['equipment','equipment','missing','recent'],nodes);
  assert.deepEqual(shortcuts,['equipment']);
  assert.equal(shortcutPages(nodes).some(page => page.id === 'equipment'),false);
  nodes.equipment.deleted = false;
  assert.equal(shortcutPages(nodes).find(page => page.id === 'equipment').title,'设备研究');
});

test('retired comparison sessions return to companies while saved research survives', () => {
  const session = restoreSession({current:'compare',openTabs:['compare','equipment'],sub:'comparison'},initial,1400);
  assert.equal(session.current,'companyLibrary');
  assert.equal(session.sub,'overview');
  assert.deepEqual(session.openTabs,['equipment','companyLibrary']);
});

test('shortcut moves use before/after positions and keep hidden pinned pages', () => {
  const ids = ['macro','hidden','market','industry'];
  assert.deepEqual(moveShortcut(ids,'industry','macro',false),['industry','macro','hidden','market']);
  assert.deepEqual(moveShortcut(ids,'macro','industry',true),['hidden','market','industry','macro']);
  assert.equal(moveShortcut(ids,'macro','hidden',false),ids);
  assert.equal(moveShortcut(ids,'market','market',true),ids);
  assert.equal(moveShortcut(ids,'missing','macro',false),ids);
  assert.deepEqual(ids,['macro','hidden','market','industry']);
});
