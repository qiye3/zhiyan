import test from 'node:test';
import assert from 'node:assert/strict';
import { createKnowledgeIndex } from '../src/workspace/knowledge-index.js';
import { scanLibrary } from '../src/health/scanner.js';

function page(id, body = '', extra = {}) {
  return { id, title: id, type: 'article', parent: null, relations: [], props: {}, body, ...extra };
}

function scan(pages, signal = new AbortController().signal) {
  const nodes = Object.fromEntries(pages.map(node => [node.id, node]));
  const index = createKnowledgeIndex(() => nodes);
  return scanLibrary({
    pages: index.pages(), get: id => nodes[id], resolve: target => index.resolve(target),
    signal, progress() {},
  });
}

test('解析正文和简释，空目录单列，跳过代码、合法公式和公司', async () => {
  const pages = [
    page('safe', '得到\n\n$$\nx^2\n$$\n\n`[[ghost]] TODO`\n\n~~~\n[[ghost]] $bad\n~~~'),
    page('open', '~~~js\nlet value'),
    page('empty'), page('folder', '', { type: 'module' }), page('company', '', { type: 'company' }),
    page('term', '由此得到\n\n## 来源', { props: { term_entry: '1', term_domain: '数学', term_definition: '$\\badcommand{x}$' } }),
    page('math', '$$\nx'),
    page('inline', '算式 $x+1'),
  ];
  const original = structuredClone(pages);
  const { issues } = await scan(pages);
  assert.deepEqual(issues.map(issue => issue.rule).sort(), [
    'blank', 'codeOpen', 'emptyFolder', 'inlineOpen', 'isolated', 'isolated', 'isolated', 'isolated',
    'mathError', 'mathOpen', 'truncated', 'unsourced',
  ]);
  assert.equal(issues.find(issue => issue.rule === 'mathError').field, '简释');
  assert.deepEqual(pages, original);
});

test('区分回收站、歧义、无效小节和重名小节，保留定位偏移', async () => {
  const body = '正文\n\n[[b#标题~2|有效]] [[b#标题~3]] [[gone]] [[重名]] [[a#正文]] [[missing]]';
  const pages = [
    page('a', body, { relations: ['gone'] }), page('b', '# 标题\n\n# 标题'),
    page('gone', '[[test]]', { deleted: true }),
    page('c', '例', { title: '重名' }), page('d', '例', { title: '重名' }),
  ];
  const result = await scan(pages);
  assert.equal(result.total, 4);
  assert.equal(result.affected, 3);
  assert.deepEqual(result.issues.map(issue => issue.rule).sort(), ['ambiguous','deleted','deleted','isolated','isolated','missing','section','section']);
  const missing = result.issues.find(issue => issue.rule === 'missing');
  assert.equal(missing.line, 3);
  assert.equal(missing.offset, body.indexOf('[[missing]]'));
});

test('词条按规范化别名识别多义词，不改写词条，取消不返回部分结果', async () => {
  const term = { term_entry: '1', term_aliases: 'PE' };
  const pages = [page('市盈率', '', { props: term }), page('私募股权', '', { props: { ...term, term_aliases: 'ＰＥ' } })];
  const result = await scan(pages);
  assert.deepEqual(result.issues.map(issue => issue.rule).sort(), ['alias','alias','definition','definition','domain','domain','unsourced','unsourced']);
  assert.equal(await scan(pages, AbortSignal.abort()), null);
});

test('只提示占位句，忽略有说明的省略和合法反斜杠公式', async () => {
  const result = await scan([page('x', '此处省略了常数。\\(a^2\\)\n\n此处省略\n\n未闭合 \\(x')]);
  assert.deepEqual(result.issues.map(issue => issue.rule).sort(), ['inlineOpen', 'isolated', 'placeholder']);
});

test('按依赖复查目标新建、改名、删除、别名与小节变化，无关页复用上次结果', async () => {
  const nodes = { a: page('a', '[[b#标题]] [[别名]]'), c: page('c', '正文') };
  const index = createKnowledgeIndex(() => nodes);
  let previous;
  async function run() {
    index.invalidate(['b']);
    const report = await scanLibrary({
      pages: index.pages(), get: id => nodes[id], resolve: name => index.resolve(name),
      signal: new AbortController().signal, progress() {}, previous, changed: new Set(['b']),
    });
    if (previous) {
      assert.equal(report.cache.get('c'), previous.get('c'));
    }
    previous = report.cache;
    return report.issues.filter(issue => issue.id === 'a' && issue.category === 'links').map(issue => issue.rule);
  }
  assert.deepEqual(await run(), ['missing', 'missing']);
  nodes.b = page('b', '# 标题', { props: { term_entry: '1', term_aliases: '别名' } });
  assert.deepEqual(await run(), []);
  nodes.b.body = '# 新标题';
  nodes.b.props.term_aliases = '';
  assert.deepEqual(await run(), ['section', 'missing']);
  delete nodes.b;
  assert.deepEqual(await run(), ['missing', 'missing']);
});
