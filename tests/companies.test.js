import test from 'node:test';
import assert from 'node:assert/strict';
import { industryCounts, matchingCompanies } from '../src/workspace/companies.js';
import { restoreSession } from '../src/workspace/session.js';

const nodes = {
  industry: { id:'industry', type:'module', title:'行业' },
  electronics: { id:'electronics', type:'industry', parent:'industry', title:'电子' },
  equipment: { id:'equipment', type:'industry', parent:'electronics', title:'设备' },
  bank: { id:'bank', type:'industry', parent:'industry', title:'银行' },
  company: { id:'company', type:'company', title:'样本设备', code:'000001', industry:'equipment', status:'待研究', props:{products:'刻蚀'} },
  researched: { id:'researched', type:'company', title:'样本银行', code:'600001', industry:'bank', status:'初步研究', props:{} },
  removed: { id:'removed', type:'company', title:'已回收公司', industry:'equipment', deleted:true },
};

test('industry navigation counts descendants and excludes recycled companies', () => {
  const counts = industryCounts(nodes);
  assert.equal(counts.get('electronics'),1);
  assert.equal(counts.get('equipment'),1);
  assert.equal(counts.get('bank'),1);
});

test('company scope, literal search and research status agree on visible results', () => {
  const filter = { industry:'electronics', q:'000001', status:'all' };
  assert.deepEqual(matchingCompanies(nodes,'all',filter).map(node => node.id),['company']);
  assert.equal(matchingCompanies(nodes,'bank',filter).length,0);
  assert.equal(matchingCompanies(nodes,'all',{...filter,q:'%',industry:'all'}).length,0);
  assert.deepEqual(matchingCompanies(nodes,'all',{industry:'all',q:'',status:'初步研究'}).map(node => node.id),['researched']);
});

test('home is independent of document tabs and company browsing restores its scope', () => {
  const session = restoreSession({
    current:'company', homeVisible:true, openTabs:['home','company'],
    companyView:{ industry:'equipment', q:'000001', status:'待研究', page:2, scroll:300 },
  },nodes,1400);
  assert.equal(session.homeVisible,true);
  assert.deepEqual(session.openTabs,['company']);
  assert.deepEqual(session.companyView,{industry:'equipment',q:'000001',status:'待研究',page:2,scroll:300});
  assert.equal(restoreSession({companyView:{industry:'missing'}},nodes,1400).companyView.industry,'all');
});
