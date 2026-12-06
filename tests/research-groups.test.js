import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { researchGroups, groupForIndustry, industriesInGroup, companyFolderPath } from '../src/workspace/research-groups.js';
import { restoreSession } from '../src/workspace/session.js';

test('document groups cover all 31 existing first-level sectors exactly once', () => {
  const groups = researchGroups.flatMap(group => industriesInGroup(group.id,initial));
  const sectors = Object.values(initial).filter(node => node.type === 'industry' && node.parent === 'industry');
  assert.equal(researchGroups.length,8);
  assert.equal(groups.length,31);
  assert.equal(new Set(groups.map(node => node.id)).size,31);
  assert.deepEqual(groups.map(node => node.id).sort(),sectors.map(node => node.id).sort());
});

test('folder mapping survives renames and keeps permanent IDs and parents', () => {
  const nodes = structuredClone(initial);
  nodes.electronics.title = '电子产业研究';
  assert.equal(groupForIndustry('equipment',nodes).id,'group_technology');
  assert.deepEqual(companyFolderPath('equipment',nodes).map(entry => entry.id),[
    'root','group_technology','electronics','semiconductor','equipment',
  ]);
  assert.equal(nodes.electronics.parent,'industry');
  assert.equal(nodes.c002371.industry,'equipment');
  nodes.custom = {id:'custom',title:'我的行业',type:'industry',parent:'industry'};
  assert.equal(groupForIndustry('custom',nodes),undefined);
  nodes.importedBank = {id:'importedBank',title:'银行',type:'industry',parent:'industry'};
  assert.equal(groupForIndustry('importedBank',nodes).id,'group_finance');
});

test('company session migrates the old default once and restores valid folder state', () => {
  const old = restoreSession({current:'allstocks',openTabs:['allstocks']},initial,1400);
  assert.equal(old.current,'companyLibrary');
  assert.deepEqual(old.openTabs,['companyLibrary']);
  const saved = {
    current:'allstocks',openTabs:['companyLibrary','allstocks'],companyFolder:'equipment',
    companyExpanded:['group_technology','electronics','electronics','missing'],companyFolderScroll:230,
  };
  const session = restoreSession(saved,initial,1400);
  assert.equal(session.current,'allstocks');
  assert.equal(session.companyFolder,'equipment');
  assert.deepEqual(session.companyExpanded,['group_technology','electronics']);
  assert.equal(session.companyFolderScroll,230);
  const deleted = structuredClone(initial);
  deleted.equipment.deleted = true;
  assert.equal(restoreSession(saved,deleted,1400).companyFolder,'root');
});
