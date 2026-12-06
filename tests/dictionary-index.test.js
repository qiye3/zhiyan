import test from 'node:test';
import assert from 'node:assert/strict';
import { dictionaryGroups } from '../src/workspace/dictionary-index.js';
import { termProperties } from '../src/workspace/terms.js';

function term(id, title, aliases = '') {
  return { id, title, props: termProperties({ aliases }) };
}

test('dictionary orders Chinese by phrase pinyin and indexes Latin, digits and symbols', () => {
  const pages = [
    term('heavy', '重量'),
    term('bank', '重庆银行'),
    term('finance', '财务费用'),
    term('capital', '净资产收益率', 'ROE'),
    term('digit', '10年期国债'),
    term('symbol', 'β系数'),
    term('english', 'Alpha'),
    term('fullwidth', '２倍杠杆'),
  ];
  const groups = dictionaryGroups(pages);
  assert.deepEqual(groups.map(group => group.letter), ['A', 'C', 'J', 'R', 'Z', '0–9', '#']);
  assert.deepEqual(groups.find(group => group.letter === 'C').entries.map(entry => entry.page.id), ['finance', 'bank']);
  assert.deepEqual(groups.find(group => group.letter === '0–9').entries.map(entry => entry.page.id), ['fullwidth', 'digit']);
});

test('aliases share their page, deduplicate within a letter and retain ambiguous meanings', () => {
  const deposition = term('ald', '原子层沉积', 'ALD, Atomic Layer Deposition, ald');
  const groups = dictionaryGroups([
    deposition,
    term('multiple', '市盈率', 'PE, P/E'),
    term('private', '私募股权', 'PE'),
    term('rank', 'Rank IC', 'Rank Information Coefficient'),
  ]);
  const aliases = groups.find(group => group.letter === 'A').entries;
  assert.equal(aliases.length, 1);
  assert.equal(aliases[0].page, deposition);
  assert.equal(aliases[0].label, 'ALD');
  assert.equal(aliases[0].isAlias, true);
  assert.equal(groups.find(group => group.letter === 'Y').entries[0].isAlias, false);
  assert.equal(groups.find(group => group.letter === 'P').entries.length, 2);
  assert.equal(groups.find(group => group.letter === 'R').entries.length, 1);
});

test('renaming and editing aliases invalidates cached index entries', () => {
  const page = term('term', '原子层沉积', 'ALD');
  dictionaryGroups([page]);
  page.title = '化学气相沉积';
  page.props.term_aliases = 'CVD';
  const groups = dictionaryGroups([page]);
  assert.deepEqual(groups.map(group => group.letter), ['C', 'H']);
  assert.equal(groups[1].entries[0].label, '化学气相沉积');
});
