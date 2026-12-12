import test from 'node:test';
import assert from 'node:assert/strict';
import { createHealthService } from '../src/health/service.js';
import { createKnowledgeIndex } from '../src/workspace/knowledge-index.js';
import { createKnowledgeApi } from '../src/api/knowledge-api.js';

test('检查接口隔离忽略和待补状态，报告刷新后拒绝过期问题 ID', async () => {
  const nodes = { a: { id: 'a', title: '示例', body: '[[future]]', type: 'article', relations: [], props: {} } };
  const index = createKnowledgeIndex(() => nodes);
  const service = createHealthService({
    pages: index.pages, get: id => nodes[id], resolve: name => index.resolve(name),
    nodes: () => nodes, save: async () => {},
  }, () => {});
  const call = createKnowledgeApi({ health: service.api, blocked: () => false, flush: async () => {} });
  assert.equal((await call('check_page', { page_id: 'a' })).issues[0].rule, 'missing');
  await call('scan_library', {});
  assert.equal((await call('get_scan_status', {})).state, 'complete');
  const item = (await call('list_health_issues', { category: 'links' })).issues[0];
  assert.equal((await call('get_health_issue', item)).detail, 'future');
  await service.update(service.items(), 'plan');
  assert.equal((await call('list_health_issues', { category: 'links' })).total, 0);
  assert.equal((await call('list_health_issues', { state: 'planned' })).total, 1);
  await assert.rejects(call('get_health_issue', item), /已更新/);
  await service.update(service.items(), 'restore');
  await service.update(service.items(), 'ignore');
  nodes.a.body = '[[new]]';
  await call('recheck_issues', {});
  assert.equal((await call('list_health_issues', { category: 'links' })).total, 1);
  await assert.rejects(call('check_page', { page_id: '__proto__' }), /有效/);
});

test('按学科和目录追踪来源，保留跨范围引用，按小节与词条分别确认', async () => {
  const base = { type: 'article', props: {}, relations: [], body: '示例' };
  const props = { term_entry: '1', term_definition: '算法', term_domain: '数学 / 应用' };
  const nodes = {
    root: { ...base, id: 'root', title: '目录', type: 'module' },
    book: { ...base, id: 'book', title: '教材', body: '# A\n内容\n# B\n说明' },
    a: { ...base, id: 'a', parent: 'root', title: '最小二乘分析', props, body: '- 来源：[[book#A]]' },
    b: { ...base, id: 'b', parent: 'root', title: '最小二乘分析法', props, body: '## 原文展开\n[[book]]\n## 相关概念\n[[a]]' },
    c: { ...base, id: 'c', parent: 'root', title: '局部' },
    d: { ...base, id: 'd', title: '外部', body: '[[c]]' },
  };
  const index = createKnowledgeIndex(() => nodes);
  let saved;
  function create() {
    return createHealthService({
      pages: index.pages, get: id => nodes[id], resolve: name => index.resolve(name),
      nodes: () => nodes, preferences: saved, save: async value => { saved = value; },
    }, () => {});
  }
  const service = create();
  await service.start(false, { directory_id: 'root' });
  assert.equal(service.status().total, 4);
  assert.equal(service.status().untracked, 2);
  assert.equal(service.api('list_health_issues', { rule: 'isolated' }).total, 0);
  assert.equal(service.api('list_health_issues', { rule: 'concept', domain: '数学' }).total, 2);
  assert.throws(() => service.api('scan_library', { directory_id: '__proto__' }), /目录/);
  await service.update([], 'track');
  nodes.book.body += '有变动';
  const restored = create();
  await restored.start(false, { domain: '数学', directory_id: 'root' });
  assert.equal(restored.status().total, 2);
  const changes = () => restored.items().filter(item => item.rule === 'sourceChanged');
  assert.deepEqual(changes().map(item => item.id), ['b']);
  await restored.update(changes(), 'confirm');
  assert.equal(changes().length, 0);
  nodes.book.body = '# A\n新内容\n# B\n说明有变动';
  restored.invalidate(['book']);
  await restored.start(true);
  assert.deepEqual(changes().map(item => item.id), ['a', 'b']);
  await restored.update([changes()[0]], 'confirm');
  assert.deepEqual(changes().map(item => item.id), ['b']);
});

test('确认多义词只覆盖同一组成员', async () => {
  const nodes = {};
  const index = createKnowledgeIndex(() => nodes);
  const service = createHealthService({
    pages: index.pages, get: id => nodes[id], resolve: name => index.resolve(name),
    nodes: () => nodes, save: async () => {},
  }, () => {});
  function add(id) {
    nodes[id] = { id, title: id, type: 'article', body: '', relations: [], props: { term_entry: '1', term_aliases: 'PE' } };
    index.invalidate([id]);
  }
  add('市盈率');
  add('私募股权');
  await service.start();
  await service.update([service.items().find(item => item.rule === 'alias')], 'polysemy');
  assert.equal(service.api('list_health_issues', { rule: 'alias', state: 'ignored' }).total, 2);
  add('聚乙烯');
  await service.start();
  assert.equal(service.api('list_health_issues', { rule: 'alias' }).total, 3);
});

test('MCP 修改建议仅进入会话队列，拒绝歧义、过期页面与编辑中的正文', async () => {
  const page = { id: 'a', title: '样本', body: '原文片段，原文结尾' };
  const nodes = { a: page };
  let version = 3;
  let editing = false;
  const service = createHealthService({
    get: id => nodes[id], nodes: () => nodes, versionFor: () => version, editing: () => editing,
  }, () => {});
  const call = createKnowledgeApi({ health: service.api, blocked: () => false, flush: async () => {} });
  const proposal = { page_id: 'a', expected_version: 3, original: '原文片段', replacement: '建议片段', reason: '纠正定义' };
  const submit = overrides => call('propose_health_edit', { ...proposal, ...overrides });
  await assert.rejects(submit({ original: '原文' }), /恰好出现一次/);
  await assert.rejects(submit({ expected_version: 2 }), /版本已变化/);
  await assert.rejects(submit({ page_id: '__proto__' }), /不存在/);
  editing = true;
  await assert.rejects(submit(), /正在编辑/);
  editing = false;
  const result = await submit();
  assert.equal(result.state, 'pending');
  assert.equal(page.body, '原文片段，原文结尾');
  const queue = service.reviews;
  assert.equal(queue.verify(result.proposal_id).context.selected, '原文片段');
  version += 1;
  assert.throws(() => queue.verify(result.proposal_id), /版本已变化/);
  version -= 1;
  page.body += '新增内容';
  assert.throws(() => queue.verify(result.proposal_id), /正文已变化/);
  service.restore({});
  assert.equal(queue.entries().length, 0);
});

test('来源只忽略同文词条链接，兼容旧指纹及带链接的历史小节', async () => {
  const base = { type: 'article', props: {}, relations: [] };
  const props = { term_entry: '1', term_domain: '物理', term_definition: '定义' };
  const original = '# A\n量子门 $x$ `量子门`\n# B\n其他';
  const nodes = {
    book: { ...base, id: 'book', title: '教材', body: original },
    gate: { ...base, id: 'gate', title: '量子门', props, body: '来源：[[book#A]]' },
    term: { ...base, id: 'term', title: '门', props, body: '来源：[[book]]' },
  };
  const index = createKnowledgeIndex(() => nodes);
  let saved;
  const history = [];
  function create() {
    return createHealthService({
      pages: index.pages, get: id => nodes[id], resolve: name => index.resolve(name),
      nodes: () => nodes, preferences: saved, save: async value => { saved = structuredClone(value); },
      sourceHistory: async () => history,
    }, () => {});
  }
  let service = create();
  await service.start();
  await service.update([], 'track');
  for (const group of saved.sources) {
    delete group.snapshot.textFingerprint;
  }
  service = create();
  async function changes(body) {
    nodes.book.body = body;
    await service.start();
    return service.items().filter(item => item.rule === 'sourceChanged');
  }
  const linked = original.replace('量子门', '[[gate|量子门]]');
  assert.equal((await changes(linked)).length, 0);
  assert.equal((await changes(original.replace('量子门', '[[gate]]'))).length, 0);
  for (const body of [linked.replace('量子门', '量子态'), linked.replace('$x$', '$y$'),
    linked.replace('`量子门`', '`[[gate]]`'), original.replace('量子门', '[[book|量子门]]')]) {
    assert.equal((await changes(body)).length, 2);
  }
  const revised = linked.replace('$x$', '$z$');
  await service.update(await changes(revised), 'confirm');
  const plain = revised.replace('[[gate|量子门]]', '量子门');
  assert.equal((await changes(plain)).length, 0);
  for (const group of saved.sources) {
    delete group.snapshot.textFingerprint;
  }
  service = create();
  assert.equal((await changes(plain)).length, 2);
  history.push({ body: revised });
  assert.equal((await changes(plain)).length, 0);
  const single = await service.api('check_page', { page_id: 'gate' });
  assert.ok(!single.issues.some(issue => issue.rule === 'sourceChanged'));
  nodes.book.body += '新增';
  service.invalidate(['book']);
  await service.start(true);
  assert.deepEqual(service.items().filter(item => item.rule === 'sourceChanged').map(item => item.id), ['term']);
  assert.equal((await changes(original)).length, 2);
});
