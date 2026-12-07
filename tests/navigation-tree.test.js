import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { withinTree, restoreTreeRoots, termNavigationSection, restoreTermSections } from '../src/workspace/navigation-tree.js';
import { restoreSession } from '../src/workspace/session.js';

test('a scoped tree includes its root and descendants without sibling categories', () => {
  assert.equal(withinTree('equipment','equipment',initial),true);
  assert.equal(withinTree('products_section','equipment',initial),true);
  assert.equal(withinTree('materials','equipment',initial),false);
  assert.equal(withinTree('macro_0','equipment',initial),false);
  assert.equal(withinTree('equipment','semiconductor',initial),true);
});

test('restored roots belong to their tabs and exclude missing or recycled roots', () => {
  const nodes = structuredClone(initial);
  nodes.macro.deleted = true;
  const roots = restoreTreeRoots({equipment:'semiconductor',macro_0:'macro',library:'industry',market:'missing'},nodes,
    ['equipment','macro_0','library','market']);
  assert.deepEqual(roots,{equipment:'semiconductor',macro_0:null,library:null,market:null});
  assert.deepEqual(restoreTreeRoots(null,nodes,['equipment']),{equipment:null});
});

test('session recovery retains roots only for the tabs surviving the configured limit', () => {
  const session = restoreSession({
    current:'equipment',openTabs:['macro','market','equipment'],
    treeRoots:{macro:'macro',market:'market',equipment:'equipment'},
  },initial,1400,2);
  assert.deepEqual(session.treeRoots,{market:'market',equipment:'equipment'});
});

test('term metadata does not override the directory used to open a page', () => {
  const nested = { parent: 'algorithms', props: { term_entry: '1' } };
  const standalone = { parent: null, props: { term_entry: '1' } };
  assert.equal(termNavigationSection(nested), 'library');
  assert.equal(termNavigationSection(nested, 'dictionary'), 'dictionary');
  assert.equal(termNavigationSection(standalone), 'dictionary');
  assert.equal(termNavigationSection(standalone, 'library'), 'library');
  assert.equal(termNavigationSection({ parent: 'algorithms', props: {} }, 'dictionary'), null);
  const nodes = { nested, standalone, ordinary: { parent: 'algorithms', props: {} } };
  assert.deepEqual(restoreTermSections({ nested: 'dictionary', standalone: 'invalid' }, nodes, ['nested', 'standalone', 'ordinary']), {
    nested: 'dictionary', standalone: 'dictionary',
  });
});
