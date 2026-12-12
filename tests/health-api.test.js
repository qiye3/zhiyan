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
  assert.equal((await call('list_health_issues', {})).total, 0);
  assert.equal((await call('list_health_issues', { state: 'planned' })).total, 1);
  await assert.rejects(call('get_health_issue', item), /已更新/);
  await service.update(service.items(), 'restore');
  await service.update(service.items(), 'ignore');
  nodes.a.body = '[[new]]';
  await call('recheck_issues', {});
  assert.equal((await call('list_health_issues', {})).total, 1);
  await assert.rejects(call('check_page', { page_id: '__proto__' }), /有效/);
});
