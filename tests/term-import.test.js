import test from 'node:test';
import assert from 'node:assert/strict';
import { planMarkdownImports } from '../src/api/knowledge-api.js';
import { initial } from '../src/seed.js';

function workspace() {
  return { format: 'zhiyan-prototype-v1', nodes: structuredClone(initial), fav: [], customAttrs: [], dark: false };
}

test('a batch creates root terms with metadata and mutual references atomically', () => {
  const plan = planMarkdownImports(workspace(), [
    { mode: 'create', page_id: 'term_alpha', title: '阿尔法', markdown: '[[term_beta]]', term: { aliases: ['Alpha'], definition: '超额部分', domain: '量化研究', related_ids: ['term_beta', 'method_6'] } },
    { mode: 'create', page_id: 'term_beta', title: '贝塔', markdown: '', term: { aliases: ['Beta'] } },
  ], () => 1, null, () => 'unused');
  assert.equal(plan.changes.term_alpha.parent, null);
  assert.equal(plan.changes.term_alpha.props.term_aliases, 'Alpha');
  assert.equal(plan.changes.term_alpha.props.term_definition, '超额部分');
  assert.deepEqual(plan.changes.term_alpha.relations, ['term_beta', 'method_6']);
  assert.deepEqual(plan.results[0].unresolved_references, []);
});

test('metadata updates retain omitted fields and original relationships and history', () => {
  const data = workspace();
  data.nodes.risk_section.props = { term_entry: '1', term_definition: '已有简释', term_domain: '风险管理' };
  data.nodes.risk_section.relations = ['equipment'];
  const document = { mode: 'replace', page_id: 'risk_section', expected_version: 1, markdown: data.nodes.risk_section.body, term: { aliases: ['Risk'], related_ids: ['method_6'] } };
  const plan = planMarkdownImports(data, [document], () => 1, null, () => 'unused');
  const updated = plan.changes.risk_section;
  assert.equal(updated.props.term_definition, '已有简释');
  assert.equal(updated.props.term_domain, '风险管理');
  assert.equal(updated.props.term_aliases, 'Risk');
  assert.deepEqual(updated.relations, ['equipment', 'method_6']);
  assert.equal(updated.history[0].props.term_definition, '已有简释');
  assert.equal(data.nodes.risk_section.props.term_aliases, undefined);
});

test('invalid metadata, company conversions and bad references reject the complete batch', () => {
  for (const term of [null, { aliases: 'PE' }, { definition: 1 }, { related_ids: [42] }]) {
    assert.throws(() => planMarkdownImports(workspace(), [{ mode: 'create', title: '词条', markdown: '', term }], () => 1, null, () => 'new_term'), /term|词条/);
  }
  assert.throws(() => planMarkdownImports(workspace(), [{ mode: 'replace', page_id: 'c002371', expected_version: 1, markdown: '', term: {} }], () => 1, null, () => 'unused'), /不能直接设为词条/);
  assert.throws(() => planMarkdownImports(workspace(), [{ mode: 'create', page_id: 'new_term', title: '词条', markdown: '', term: { related_ids: ['missing'] } }], () => 1, null, () => 'unused'), /关联|关系/);
});
