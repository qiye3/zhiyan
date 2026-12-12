import test from 'node:test';
import assert from 'node:assert/strict';
import { createDictionaryModel } from '../src/workspace/dictionary-model.js';
import { createDictionaryDomains } from '../src/workspace/dictionary-domains.js';
import { searchTerms } from '../src/workspace/terms.js';

function term(id, title, domain = '', aliases = '') {
  return {
    id,
    title,
    body: '正文里的概念解释',
    props: { term_entry: '1', term_domain: domain, term_aliases: aliases, term_definition: '简短定义' },
  };
}

test('dictionary cache preserves search ranking and reuses order and groups on repeated opens', () => {
  const nodes = {
    first: term('first', '市盈率', '金融', 'PE'),
    second: term('second', '市盈率增长比', '金融', 'PEG'),
    third: term('third', '市场风险', '金融'),
  };
  const model = createDictionaryModel(() => nodes);
  for (const query of ['', 'PE', '市盈', '概念', '不存在']) {
    assert.deepEqual(model.search(query), searchTerms(Object.values(nodes), query));
  }
  const pages = model.search('');
  const groups = model.groups(pages);
  model.invalidate([]);
  assert.equal(model.search(''), pages);
  assert.equal(model.groups(model.search('')), groups);
  nodes.first.body = '修改后的正文';
  model.invalidate(['first']);
  assert.equal(model.groups(model.search('')), groups);
  assert.deepEqual(model.search('修改后的'), [nodes.first]);
  assert.deepEqual(model.search('概念'), [nodes.third, nodes.second]);
  nodes.second.props.term_definition = '新的简释';
  model.invalidate(['second']);
  assert.deepEqual(model.search('新的简释'), [nodes.second]);
});

test('dictionary metadata, replaced pages, deleted terms and failed-write rollback invalidate the right caches', () => {
  let nodes = { original: term('original', '原子层沉积', '半导体', 'ALD') };
  const model = createDictionaryModel(() => nodes);
  model.groups(model.search(''));
  nodes.original.title = '化学气相沉积';
  nodes.original.props.term_aliases = 'CVD';
  model.invalidate(['original']);
  assert.deepEqual(model.groups(model.search('')).map(group => group.letter), ['C', 'H']);
  const previous = nodes.original;
  nodes.original = { ...previous, body: '新对象正文' };
  model.invalidate(['original']);
  assert.equal(model.search('')[0], nodes.original);
  assert.equal(model.groups(model.search(''))[0].entries[0].page, nodes.original);
  model.invalidate();
  nodes.original = previous;
  assert.equal(model.search('')[0], previous);
  nodes.original.deleted = true;
  model.invalidate(['original']);
  assert.deepEqual(model.search(''), []);
  delete nodes.original.deleted;
  model.invalidate(['original']);
  assert.deepEqual(model.search(''), [previous]);
  nodes.original.props.term_entry = '0';
  model.invalidate(['original']);
  assert.deepEqual(model.search(''), []);
  nodes = { restored: term('restored', '恢复后的词条', '新领域') };
  assert.deepEqual(model.search(''), [nodes.restored]);
  assert.deepEqual(model.domains().choices('').map(choice => choice.value), ['新领域']);
});

test('domains split combined values, include descendants and merge only unambiguous leaf names', () => {
  const values = ['数学 / 信息论；数学 / 概率论', '信息论', '概率论；物理学 / 统计物理', '数学、物理学'];
  const domains = createDictionaryDomains(values);
  assert.deepEqual(domains.choices('').map(choice => choice.value), ['数学', '物理学']);
  assert.equal(domains.contains(values[0], '数学 / 概率论'), true);
  assert.equal(domains.contains(values[2], '数学'), true);
  assert.equal(domains.contains(values[2], '物理学'), true);
  assert.equal(domains.contains(values[1], '数学 / 信息论'), true);
  assert.equal(domains.has('数学 / 不存在'), false);
  const ambiguous = createDictionaryDomains(['数学 / 信息论', '计算机 / 信息论', '信息论']);
  assert.equal(ambiguous.contains('信息论', '数学'), false);
  assert.equal(ambiguous.contains('信息论', '信息论'), true);
});

test('domain selection includes every matching field, and reuses results until metadata changes', () => {
  const nodes = {
    cross: term('cross', '跨领域概念', '数学 / 信息论；物理学 / 统计物理'),
    bare: term('bare', '概率', '概率论'),
    math: term('math', '概率论基础', '数学 / 概率论'),
  };
  const model = createDictionaryModel(() => nodes);
  const selected = model.search('', '数学');
  assert.equal(selected.length, 3);
  assert.equal(model.search('', '数学'), selected);
  assert.deepEqual(model.search('', '物理学'), [nodes.cross]);
  nodes.cross.props.term_domain = '计算机 / 机器学习';
  model.invalidate(['cross']);
  assert.deepEqual(model.search('', '物理学'), []);
  assert.deepEqual(model.search('', '计算机'), [nodes.cross]);
});

test('大小写切换不复用错误匹配，缩写可与简释中的关键词组合', () => {
  const nodes = { valid: term('valid', '普通最小二乘', '统计', 'OLS'), noise: term('noise', 'Holstein') };
  const model = createDictionaryModel(() => nodes);
  assert.equal(model.search('ols').length, 2);
  assert.deepEqual(model.search('OLS'), [nodes.valid]);
  assert.deepEqual(model.search('OLS 定义'), [nodes.valid]);
});
