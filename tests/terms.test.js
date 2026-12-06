import test from 'node:test';
import assert from 'node:assert/strict';
import { termProperties, termAliases, exactTerms, searchTerms, resolveKnowledgePage } from '../src/workspace/terms.js';
import { searchPages } from '../src/workspace/search.js';
import { validateSnapshot } from '../src/storage/validation.js';
import { readKnowledgePage, searchKnowledgePages, planMarkdownImports } from '../src/api/knowledge-api.js';
import { initial } from '../src/seed.js';

function term(id, title, aliases, domain = '') {
  return {
    id, title, type: 'article', parent: null, body: '', status: '待研究',
    tags: [], relations: [], history: [], props: termProperties({ aliases, domain }),
  };
}

test('terms reuse page properties, normalize aliases and remain valid in old snapshot format', () => {
  const equipment = term('wfe', '晶圆制造设备', 'WFE，wfe;Wafer Fab Equipment');
  assert.deepEqual(termAliases(equipment), ['WFE', 'Wafer Fab Equipment']);
  const workspace = {
    format: 'zhiyan-prototype-v1', nodes: { ...structuredClone(initial), wfe: equipment },
    fav: [], customAttrs: [], dark: false,
  };
  validateSnapshot(workspace);
  assert.deepEqual(exactTerms([equipment], 'ＷＦＥ'), [equipment]);
  assert.deepEqual(searchTerms([equipment], 'wafer fab'), [equipment]);
  assert.equal(searchPages([equipment], 'wfe')[0].rank, 0);
});

test('lookup exposes ambiguous abbreviations and deleted meanings are excluded', () => {
  const multiple = term('multiple', '市盈率', 'PE', '金融');
  const privateEquity = term('private', '私募股权', 'PE', '金融');
  const nodes = { multiple, privateEquity };
  assert.equal(exactTerms(Object.values(nodes), 'PE').length, 2);
  assert.equal(resolveKnowledgePage(nodes, 'PE'), null);
  assert.equal(resolveKnowledgePage(nodes, 'multiple'), multiple);
  assert.deepEqual(searchTerms(Object.values(nodes), 'PE', '行业技术'), []);
  privateEquity.deleted = true;
  assert.equal(resolveKnowledgePage(nodes, 'pe'), multiple);
});


test('program search finds term aliases and imports retain term fields and resolve references', () => {
  const equipment = term('wfe', '晶圆制造设备', 'WFE', '行业技术');
  const workspace = {
    format: 'zhiyan-prototype-v1', nodes: { ...structuredClone(initial), wfe: equipment },
    fav: [], customAttrs: [], dark: false,
  };
  assert.equal(searchKnowledgePages(workspace, { query: 'WFE' }, () => 1).pages[0].type, 'term');
  assert.deepEqual(readKnowledgePage(workspace, 'wfe', () => 1).term.aliases, ['WFE']);
  const plan = planMarkdownImports(workspace, [{ mode: 'replace', page_id: 'risk_section', expected_version: 1, markdown: '[[WFE]]' }], () => 1, null, () => 'unused');
  assert.deepEqual(plan.results[0].unresolved_references, []);
});
