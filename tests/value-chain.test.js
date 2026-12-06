import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { valueChainFor, validateValueChain } from '../src/workspace/value-chain.js';
import { validateSnapshot } from '../src/storage/validation.js';

test('restored semiconductor and equipment stages link existing fields and companies', () => {
  const semiconductor = valueChainFor(initial.semiconductor,initial);
  assert.deepEqual(semiconductor[0].links,['equipment','materials']);
  assert.deepEqual(semiconductor[1].links,['ic_design','wafer']);
  const equipment = valueChainFor(initial.equipment,initial);
  assert.ok(equipment[1].links.includes('c002371'));
  assert.deepEqual(equipment[2].links,['wafer','packaging']);
  assert.deepEqual(valueChainFor(initial.banking,initial),[]);
});

test('page-owned chains override defaults, including deliberately empty structures', () => {
  const nodes = structuredClone(initial);
  nodes.equipment.valueChain = [{title:'自有环节',description:'说明',links:['wafer']}];
  const stages = valueChainFor(nodes.equipment,nodes);
  stages[0].links.push('packaging');
  assert.deepEqual(nodes.equipment.valueChain[0].links,['wafer']);
  nodes.equipment.valueChain = [];
  assert.deepEqual(valueChainFor(nodes.equipment,nodes),[]);
});

test('workspace imports reject malformed or broken chain links', () => {
  const workspace = {format:'zhiyan-prototype-v1',nodes:structuredClone(initial),fav:[],customAttrs:[],dark:false};
  workspace.nodes.equipment.valueChain = [{title:'下游',description:'',links:['wafer']}];
  assert.equal(validateSnapshot(workspace),workspace);
  for (const links of [['missing'],['wafer','wafer'],[12]]) {
    workspace.nodes.equipment.valueChain[0].links = links;
    assert.throws(() => validateSnapshot(workspace),/产业链关联/);
  }
  assert.throws(() => validateValueChain([{title:' ',description:'',links:[]}],initial),/产业链环节/);
  assert.throws(() => validateValueChain(null,initial),/产业链结构/);
  workspace.nodes.equipment.valueChain = [];
  workspace.nodes.equipment.history.push({
    at:'2026-11-28T00:00:00Z', reason:'修改产业链', title:'设备', body:'', status:'待研究', props:{},
    valueChain:[{title:'旧结构',description:'',links:['missing']}],
  });
  assert.throws(() => validateSnapshot(workspace),/产业链关联/);
});
