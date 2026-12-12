import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionAt, captureContext, buildRequest, retrievePages, planWrite } from '../src/ai/context.js';

const body = '# 研究\n\n引言\n\n## 推导\n\n$$ R = D \\cdot s $$\n\n```python\n# 不是章节\nimport numpy as np\n```\n\n## 结论\n\n后续研究';
const page = { id: 'sample', title: '设备研究', body };

test('选区上下文保留所在小节的公式和代码，忽略代码中的标题', () => {
  const start = body.indexOf('numpy');
  const context = captureContext(page, body, start, start + 5);
  assert.equal(context.sectionTitle, '推导');
  assert.match(context.section, /R = D \\cdot s/);
  assert.match(context.section, /import numpy/);
  assert.doesNotMatch(context.section, /后续研究/);
  assert.equal(sectionAt(body, body.indexOf('后续')).title, '结论');
});

test('库内检索将标题相关结果排在前面，并排除已关联笔记', () => {
  const pages = [page, { id: 'other', title: '其他', body: '设备研究与数学方法' }, { id: 'deleted', title: '设备', body: '设备', deleted: true }];
  assert.equal(retrievePages(pages, '设备研究')[0].id, 'sample');
  assert.deepEqual(retrievePages(pages, '设备研究', ['sample']).map(entry => entry.id), ['other']);
});

test('构建请求附带选区和可跳转来源，关闭库内检索时不发送其他页面', () => {
  const context = captureContext(page, body, 0, 4);
  const conversation = { context, noteIds: [], messages: [], library: false, web: false };
  const request = buildRequest(conversation, [page, { id: 'private', title: '其他', body: '不会发送' }], '解释');
  assert.equal(request.sources[0].id, 'sample');
  assert.equal(request.messages.length, 2);
  assert.match(request.messages[1].content, /联网搜索：未启用/);
  assert.doesNotMatch(request.messages[1].content, /不会发送/);
  assert.equal(request.quote.text, context.selected);
  conversation.messages.push({ role: 'user', content: '解释', quote: request.quote });
  conversation.context = null;
  const continued = buildRequest(conversation, [], '继续');
  assert.match(continued.messages[1].content, /引用 \[\[sample\|设备研究\]\]/);
  assert.ok(continued.messages[1].content.includes(context.selected));
});

test('替换、插入、追加都保护预览基线，新建笔记不依赖旧页面', () => {
  const context = captureContext(page, body, 2, 4);
  assert.equal(planWrite(context, body, '新标题', 'replace').body, body.slice(0, 2) + '新标题' + body.slice(4));
  assert.equal(planWrite(context, body, '补充', 'insert').from, 4);
  assert.equal(planWrite(context, body, '补充', 'append').from, body.length);
  assert.throws(() => planWrite(context, body + '变化', '新内容', 'replace'), /已变化/);
  assert.throws(() => planWrite(captureContext(page, body), body, '新内容', 'replace'), /选择/);
  assert.deepEqual(planWrite(null, null, '新笔记', 'new'), { body: '新笔记' });
});


test('明确要求总结全文时按需扩大当前页范围，并标明资料范围', () => {
  const start = body.indexOf('numpy');
  const context = captureContext(page, body, start, start + 5);
  const conversation = { context, noteIds: [], messages: [], library: false, web: false, fullPage: false };
  const request = buildRequest(conversation, [page], '请总结这篇笔记的全文');
  assert.match(request.messages.at(-1).content, /后续研究/);
  assert.equal(request.sources[0].scope, '全文');
});


test('Codex 可重建完整本地历史，API 保留原有上下文窗口', () => {
  const messages = Array.from({ length: 24 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `消息 ${index}` }));
  const conversation = { context: null, noteIds: [], messages, library: false, web: false };
  const codex = buildRequest(conversation, [], '继续', null);
  const api = buildRequest(conversation, [], '继续');
  assert.equal(codex.messages.length, 26);
  assert.equal(api.messages.length, 18);
  assert.equal(codex.messages[1].content, '消息 0');
});

test('预算内全文与小节从开头发送，末尾光标不丢前文', () => {
  const note = { ...page, body: '# 推导\n开头' + '甲'.repeat(12000) + '结尾' };
  const context = captureContext(note, note.body, 9000);
  for (const fullPage of [true, false]) {
    const request = buildRequest({ context, fullPage, messages: [] }, [note], '分析');
    assert.ok(request.messages.at(-1).content.includes(note.body));
    assert.equal(request.sources[0].truncated, false);
    assert.equal(request.sources[0].from, 0);
    assert.equal(request.sources[0].sectionTitle, '推导');
  }
});

test('超长全文靠近结尾时回填窗口，关联笔记单独标明截取范围', () => {
  const note = { ...page, body: '甲'.repeat(60000) + '\n## 最后\n结束' };
  const context = captureContext(note, note.body, note.body.length);
  const other = { ...note, id: 'other' };
  const request = buildRequest({ context, messages: [], noteIds: ['other'] }, [note, other], '总结全文');
  const [current, attached] = request.sources;
  assert.equal(current.to, note.body.length);
  assert.equal(current.from, current.to - 50000);
  assert.equal(current.scope, '全文片段');
  assert.match(current.detail, /最后.*已截取/);
  assert.equal(attached.to, 10000);
  assert.equal(attached.truncated, true);
  assert.ok(request.messages.at(-1).content.includes(note.body.slice(current.from)));
});

test('自然语言检索保留缩写边界、别名与同等相关度的学科优先级', () => {
  const pages = [
    { id: 'bad', title: 'Christoffel Symbols', body: 'Holstein' },
    { id: 'external', title: 'A', body: '最小二乘', props: { term_entry: '1', term_aliases: 'OLS' } },
    { id: 'local', title: 'Z', body: '最小二乘', props: { term_entry: '1', term_aliases: 'OLS', term_domain: '高维统计' } },
    { id: 'path', title: '统计', body: '统计', props: { term_entry: '1', term_domain: '数学 / 高维统计' } },
  ];
  const options = { root: { title: '数学', id: 'math' }, getModule: id => id };
  const hits = retrievePages(pages, '请解释OLS。', [], 6, options);
  assert.deepEqual(hits.map(hit => hit.id), ['local', 'external']);
  assert.ok(retrievePages(pages, 'ols').some(hit => hit.id === 'bad'));
});

test('正文为空的词条引用简释，检索命中指向原文中的对应小节', () => {
  const term = { id: 'term', title: '普通最小二乘', body: '', props: {
    term_entry: '1', term_aliases: 'OLS', term_definition: '线性模型估计方法',
  } };
  const article = { ...page, body: '# 第一节\n例子\n## 第二节\nOLS回归' };
  const request = buildRequest({ library: true, messages: [] }, [article, term], 'OLS');
  assert.equal(request.sources[0].scope, '词条简释');
  assert.equal(request.sources[1].sectionTitle, '第二节');
  assert.equal(request.sources[1].position, article.body.indexOf('OLS'));
  assert.match(request.messages.at(-1).content, /线性模型估计方法/);
});
