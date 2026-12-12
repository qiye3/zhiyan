import test from 'node:test';
import assert from 'node:assert/strict';
import { createKnowledgeIndex } from '../src/workspace/knowledge-index.js';
import { resolveKnowledgePage } from '../src/workspace/terms.js';
import { createReferenceIndex } from '../src/workspace/search.js';
import { knowledgeReferences } from '../src/editor/markdown.js';

function page(id, title = id, extra = {}) {
  return {
    id,
    title,
    type: 'article',
    parent: null,
    body: '',
    props: {},
    relations: [],
    ...extra,
  };
}

test('indexed names retain ID priority, exact titles and ambiguous term semantics', () => {
  const nodes = {
    direct: page('direct', '永久页面'),
    title: page('title', 'direct'),
    term: page('term', '市盈率', { props: { term_entry: '1', term_aliases: 'PE\nP/E' } }),
    ordinary: page('ordinary', 'PE'),
    ambiguous: page('ambiguous', '其他词条', { props: { term_entry: '1', term_aliases: 'PE' } }),
    deleted: page('deleted', '已删除', { deleted: true }),
  };
  const index = createKnowledgeIndex(() => nodes);
  const queries = ['direct', '永久页面', '市盈率', 'PE', 'pe', 'Ｐ／Ｅ', 'missing', '已删除', ''];
  function compare() {
    for (const reference of queries) {
      assert.equal(index.resolve(reference), resolveKnowledgePage(nodes, reference), reference);
    }
  }
  compare();
  nodes.ordinary.deleted = true;
  index.invalidate(['ordinary']);
  compare();
  nodes.ambiguous.props.term_aliases = '其他';
  index.invalidate(['ambiguous']);
  compare();
  assert.equal(index.resolve('pe'), nodes.term);
  nodes.term.title = 'PE';
  nodes.ordinary.deleted = false;
  index.invalidate(['term', 'ordinary']);
  compare();
});

test('directory cache follows moves, stable ties, replacements, deletion and restore', () => {
  let nodes = {
    first: page('first', '首篇', { parent: 'root' }),
    second: page('second', '次篇', { parent: 'root' }),
    company: page('company', '公司', { parent: 'root', type: 'company' }),
  };
  const index = createKnowledgeIndex(() => nodes);
  const pages = index.pages();
  assert.equal(index.pages(), pages);
  assert.deepEqual(index.children('root').map(node => node.id), ['first', 'second']);
  const version = index.resolutionVersion;
  nodes.second.sortOrder = 0;
  index.invalidate(['second']);
  assert.deepEqual(index.children('root').map(node => node.id), ['second', 'first']);
  assert.equal(index.resolutionVersion, version);
  nodes.first.parent = 'other';
  index.invalidate(['first']);
  assert.deepEqual(index.children('other'), [nodes.first]);
  nodes.first.deleted = true;
  index.invalidate(['first']);
  assert.deepEqual(index.children('other'), []);
  delete nodes.first.deleted;
  delete nodes.second.sortOrder;
  nodes.first = { ...nodes.first, parent: 'root' };
  index.invalidate(['first', 'second']);
  assert.deepEqual(index.children('root'), [nodes.first, nodes.second]);
  assert.equal(index.pages()[0], nodes.first);
  nodes = { restored: page('restored', '恢复的页面') };
  assert.equal(index.resolve('首篇'), null);
  assert.deepEqual(index.pages(), [nodes.restored]);
});

test('invalidations coalesce and read the result of failed-write rollback', () => {
  const original = page('note', '原名', { parent: 'root' });
  const nodes = { note: original };
  const index = createKnowledgeIndex(() => nodes);
  index.pages();
  nodes.note = { ...original, title: '未保存名称', parent: 'other' };
  index.invalidate(['note']);
  assert.equal(index.resolve('未保存名称'), nodes.note);
  index.invalidate();
  nodes.note = original;
  assert.equal(index.resolve('未保存名称'), null);
  assert.equal(index.resolve('原名'), original);
  assert.deepEqual(index.children('root'), [original]);
  nodes.added = page('added');
  index.invalidate(['added']);
  delete nodes.added;
  index.invalidate(['added']);
  assert.deepEqual(index.pages(), [original]);
});

test('reverse references update incrementally without reparsing or resolving unchanged sources', () => {
  const nodes = {
    source: page('source', '来源', { body: '[[目标]] `[[排除]]`' }),
    target: page('target', '目标'),
    manual: page('manual', '手动关联', { relations: ['target'] }),
  };
  const knowledge = createKnowledgeIndex(() => nodes);
  let parses = 0;
  let resolutions = 0;
  const references = createReferenceIndex(body => {
    parses += 1;
    return knowledgeReferences(body);
  }, reference => {
    resolutions += 1;
    return knowledge.resolve(reference)?.id || null;
  }, () => knowledge.resolutionVersion);
  function related(identifier) {
    return references.related(nodes[identifier], knowledge.pages()).map(node => node.id);
  }
  function invalidate(identifiers) {
    knowledge.invalidate(identifiers);
    references.invalidate(identifiers);
  }
  assert.deepEqual(related('target'), ['source', 'manual']);
  const initialParses = parses;
  const initialResolutions = resolutions;
  for (let iteration = 0; iteration < 20; iteration += 1) {
    assert.deepEqual(related('target'), ['source', 'manual']);
  }
  assert.equal(parses, initialParses);
  assert.equal(resolutions, initialResolutions);
  nodes.source.body = '[[手动关联]]';
  invalidate(['source']);
  assert.deepEqual(related('target'), ['manual']);
  assert.deepEqual(related('manual'), ['source', 'target']);
  assert.equal(parses, initialParses + 1);
  assert.equal(resolutions, initialResolutions + 1);
  nodes.manual.relations = [];
  invalidate(['manual']);
  assert.deepEqual(related('target'), []);
  assert.equal(parses, initialParses + 1);
  nodes.manual.title = '改名';
  invalidate(['manual']);
  assert.deepEqual(related('source'), []);
  assert.equal(parses, initialParses + 1);
  nodes.newTarget = page('newTarget', '手动关联');
  invalidate(['newTarget']);
  assert.deepEqual(related('source'), ['newTarget']);
  nodes.newTarget.deleted = true;
  invalidate(['newTarget']);
  assert.deepEqual(related('source'), []);
  delete nodes.newTarget.deleted;
  invalidate(['newTarget']);
  assert.deepEqual(related('source'), ['newTarget']);
  delete nodes.source;
  invalidate(['source']);
  assert.deepEqual(related('newTarget'), []);
});

test('MCP 子页面包含公司，移动、回收和恢复仍保留原次序', () => {
  const nodes = {
    a: page('a', '公司', { parent: 'root', type: 'company' }),
    b: page('b', '文章', { parent: 'root' }),
  };
  const index = createKnowledgeIndex(() => nodes);
  assert.deepEqual(index.children('root'), [nodes.b]);
  assert.deepEqual(index.allChildren('root'), [nodes.a, nodes.b]);
  nodes.a.parent = 'next';
  nodes.b.deleted = true;
  index.invalidate(['a', 'b']);
  assert.deepEqual(index.allChildren('root'), []);
  assert.deepEqual(index.allChildren('next'), [nodes.a]);
  nodes.a.parent = 'root';
  nodes.b.deleted = false;
  index.invalidate(['b', 'a']);
  assert.deepEqual(index.allChildren('root'), [nodes.a, nodes.b]);
});
