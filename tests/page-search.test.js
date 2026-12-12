import assert from 'node:assert/strict';
import test from 'node:test';
import { createDictionaryModel } from '../src/workspace/dictionary-model.js';
import { createPageSearch, searchPages } from '../src/workspace/search.js';
import { searchMatchRanges } from '../src/workspace/search-query.js';

function page(id, title, body = '', props = {}) {
  return { id, title, body, props, tags: [] };
}

test('大写缩写匹配、定位和高亮使用相同的英文边界', () => {
  const text = 'Symbols Holstein 采用ols回归';
  const pages = [page('math', 'Symbols', text), page('other', 'Holstein')];
  const matches = searchPages(pages, 'OLS');
  assert.equal(matches.length, 1);
  const start = text.indexOf('ols回归');
  assert.equal(matches[0].position, start);
  assert.deepEqual(searchMatchRanges(text, 'OLS'), [{ from: start, to: start + 3 }]);
  assert.equal(searchPages(pages, 'ols').length, 2);
});

test('精确名称优先，当前模块包含独立词条，字段筛选保留多词匹配', () => {
  const pages = [
    page('other', '不变因子'),
    page('exact', '因子'),
    page('local', '研究', '因子检验'),
    page('term', '量化因子', '检验', { term_entry: '1', term_domain: '数学；量化研究 / 多因子', term_aliases: 'Alpha' }),
  ];
  const index = createPageSearch();
  const scope = { root: { id: 'quant', title: '量化研究' }, getModule: id => id === 'local' ? 'quant' : 'math' };
  const ids = (query, options) => index.search(pages, query, { ...scope, ...options }).map(hit => hit.node.id);
  assert.deepEqual(ids('因子'), ['exact', 'term', 'local', 'other']);
  assert.deepEqual(ids('因子', { localOnly: true }), ['term', 'local']);
  assert.deepEqual(ids('alpha', { field: 'title' }), ['term']);
  assert.deepEqual(ids('因子 检验', { field: 'body' }), ['local']);
  assert.deepEqual(ids('因子 检验', { field: 'terms' }), ['term']);
});

test('编辑后按页更新，整库恢复和替换同 ID 页面不沿用旧结果', () => {
  const nodes = { note: page('note', '旧标题') };
  const index = createPageSearch(() => nodes);
  const hits = text => index.search(Object.values(nodes), text).length;
  assert.equal(hits('旧标题'), 1);
  nodes.note.title = '新标题';
  index.invalidate(['note']);
  assert.equal(hits('旧标题'), 0);
  assert.equal(hits('新标题'), 1);
  nodes.note = page('note', '替换');
  assert.equal(hits('替换'), 1);
  nodes.note.body = '恢复内容';
  index.invalidate();
  assert.equal(hits('恢复内容'), 1);
});

test('全局搜索与词典共享裸分支的唯一归属，分支重名后不再猜测', () => {
  const nodes = {
    term: page('term', '最小二乘', '', { term_entry: '1', term_domain: '高维统计' }),
    first: page('first', '偏差', '', { term_entry: '1', term_domain: '数学 / 高维统计' }),
  };
  const model = createDictionaryModel(() => nodes);
  const search = createPageSearch(() => nodes, model.domains);
  const options = { root: { id: 'math', title: '数学' }, getModule: id => id, localOnly: true };
  const hits = () => search.search(Object.values(nodes), '最小二乘', options);
  assert.equal(hits().length, 1);
  nodes.second = page('second', '估计', '', { term_entry: '1', term_domain: '金融 / 高维统计' });
  model.invalidate(['second']);
  search.invalidate(['second']);
  assert.equal(hits().length, 0);
});

test('前缀分页与全部搜索保持相同的排名、摘要、同名顺序和总数', () => {
  const pages = Array.from({ length: 700 }, (_, index) =>
    page(String(index), index % 4 ? '研究 ' + (index % 29) : '研究', '研究笔记 ' + index));
  const search = createPageSearch();
  const options = { root: { id: 'local' }, getModule: id => Number(id) % 3 ? 'local' : 'other' };
  const all = search.search(pages, '研究', options);
  for (const limit of [1, 30, 60, 512, 540]) {
    const result = search.first(pages, '研究', options, limit);
    assert.equal(result.total, all.length);
    assert.deepEqual(result.rows, all.slice(0, limit));
  }
});
