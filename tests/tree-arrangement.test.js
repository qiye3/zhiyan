import test from 'node:test';
import assert from 'node:assert/strict';
import { planTreeMove, sortTreePages, treeDestination } from '../src/workspace/tree-arrangement.js';

function fixture() {
  return {
    personal: { id: 'personal', type: 'module', parent: null },
    macro: { id: 'macro', type: 'module', parent: null },
    first: { id: 'first', type: 'article', parent: 'personal' },
    second: { id: 'second', type: 'article', parent: 'personal' },
    last: { id: 'last', type: 'module', parent: 'personal' },
    child: { id: 'child', type: 'article', parent: 'first' },
    deleted: { id: 'deleted', type: 'article', parent: 'personal', deleted: true },
  };
}

function apply(nodes, plan) {
  for (const update of plan.updates) {
    Object.assign(nodes[update.id], update);
  }
}

function children(nodes, parent) {
  return sortTreePages(Object.values(nodes).filter(page => page.parent === parent && !page.deleted)).map(page => page.id);
}

test('tree plans reorder siblings and persist order through a JSON round trip', () => {
  const nodes = fixture();
  const plan = planTreeMove(nodes, 'last', 'first', 'before');
  assert.equal(nodes.last.parent, 'personal');
  assert.equal(nodes.last.sortOrder, undefined);
  apply(nodes, plan);
  assert.deepEqual(children(JSON.parse(JSON.stringify(nodes)), 'personal'), ['last', 'first', 'second']);
  assert.deepEqual(planTreeMove(nodes, 'last', 'first', 'before').updates, []);
  assert.equal(nodes.deleted.sortOrder, undefined);
});

test('tree reparenting moves a complete branch without changing its descendants', () => {
  const nodes = fixture();
  apply(nodes, planTreeMove(nodes, 'first', 'last', 'inside'));
  assert.equal(nodes.first.parent, 'last');
  assert.equal(nodes.child.parent, 'first');
  apply(nodes, planTreeMove(nodes, 'first', 'second', 'after'));
  assert.equal(nodes.first.parent, 'personal');
  assert.deepEqual(children(nodes, 'personal'), ['second', 'first', 'last']);
});

test('cycles, invalid roots and protected module reparenting are refused', () => {
  const nodes = fixture();
  assert.equal(treeDestination(nodes, 'first', 'child', 'inside'), null);
  assert.equal(treeDestination(nodes, 'first', 'child', 'before'), null);
  assert.equal(treeDestination(nodes, 'first', 'personal', 'before'), null);
  assert.equal(treeDestination(nodes, 'personal', 'last', 'inside'), null);
  assert.equal(treeDestination(nodes, 'deleted', 'first', 'after'), null);
  assert.ok(planTreeMove(nodes, 'personal', 'macro', 'after'));
  assert.ok(planTreeMove(nodes, 'last', 'macro', 'after'));
});
