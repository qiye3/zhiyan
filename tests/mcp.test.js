import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { createProtocolHandler, callKnowledgeTool, prepareArguments } from '../src/api/mcp-server.mjs';
import { createKnowledgeApi } from '../src/api/knowledge-api.js';
import { initial } from '../src/seed.js';

test('MCP negotiates initialize, lists tools, keeps notifications silent and returns tool errors', async () => {
  const calls = [];
  const handle = createProtocolHandler(async (tool, arguments_) => {
    calls.push({ tool, arguments_ });
    if (tool === 'get_page') {
      return { id: arguments_.page_id, version: 1, markdown: '正文' };
    }
    throw new Error('版本已变化');
  });
  assert.equal((await handle({ jsonrpc: '2.0', id: 0, method: 'server/discover' })).error.code, -32601);
  assert.equal((await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).error.code, -32002);
  const initialized = await handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-11-25' } });
  assert.equal(initialized.result.protocolVersion, '2025-11-25');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const listed = (await handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools;
  assert.ok(listed.some(tool => tool.name === 'create_directory'));
  for (const name of ['list_icons', 'set_page_icon', 'import_page_icon', 'reorder_pages', 'list_trash', 'trash_page', 'restore_page']) {
    assert.ok(listed.some(tool => tool.name === name));
  }
  assert.equal(listed.find(tool => tool.name === 'import_markdown_batch').inputSchema.properties.backup.default, true);
  assert.deepEqual(listed.find(tool => tool.name === 'search_pages').inputSchema.properties.parent_id.type, ['string', 'null']);
  const result = await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_page', arguments: { page_id: 'equipment' } } });
  assert.equal(result.result.structuredContent.id, 'equipment');
  assert.equal(result.result.isError, false);
  const failed = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'import_markdown' } });
  assert.equal(failed.result.isError, true);
  assert.match(failed.result.content[0].text, /版本/);
  assert.equal(calls.length, 2);
  assert.equal((await handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: null })).error.code, -32602);
});

test('local file import preserves UTF-8 and CRLF, validates files before reaching the application', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zhiyan-mcp-'));
  try {
    const file = join(directory, '研究.md');
    const markdown = '## 研究\r\n\r\n==重点== [[equipment]]';
    await writeFile(file, markdown);
    assert.deepEqual(await prepareArguments('import_markdown', { mode: 'create', file_path: file }), { mode: 'create', markdown });
    await assert.rejects(prepareArguments('import_markdown', { file_path: file, markdown: '重复输入' }), /不能/);
    await assert.rejects(prepareArguments('import_markdown', { file_path: 'relative.md' }), /绝对/);
    await writeFile(file, Buffer.from([0xff, 0xfe]));
    await assert.rejects(prepareArguments('import_markdown', { file_path: file }), /encoded|encoding/i);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('MCP socket transport passes tool arguments and distinguishes application failures', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zhiyan-socket-'));
  const socket = join(directory, 'api.sock');
  const server = createServer(connection => {
    let input = '';
    connection.setEncoding('utf8');
    connection.on('data', chunk => {
      input += chunk;
      if (!input.includes('\n')) {
        return;
      }
      const request = JSON.parse(input.trim());
      const response = request.arguments.page_id === 'missing' ? { error: '页面不存在' } : { result: { id: request.arguments.page_id, version: 7 } };
      connection.end(JSON.stringify(response) + '\n');
    });
  });
  try {
    await new Promise(resolve => server.listen(socket, resolve));
    assert.deepEqual(await callKnowledgeTool('get_page', { page_id: 'equipment' }, socket), { id: 'equipment', version: 7 });
    await assert.rejects(callKnowledgeTool('get_page', { page_id: 'missing' }, socket), /不存在/);
    await assert.rejects(callKnowledgeTool('unknown', {}, socket), /未知/);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true });
  }
});

test('stdio launch emits only newline JSON-RPC responses', async () => {
  const child = spawn(process.execPath, ['src/api/mcp-server.mjs'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdin.end([
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    '{invalid',
  ].join('\n') + '\n');
  assert.equal(await new Promise(resolve => child.once('exit', resolve)), 0);
  assert.equal(stderr, '');
  const messages = stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(messages.length, 3);
  assert.equal(messages[0].result.protocolVersion, '2025-06-18');
  assert.ok(messages[1].result.tools.some(tool => tool.name === 'create_directory'));
  assert.equal(messages[2].error.code, -32700);
});

test('MCP imports local files and new directory trees using one backup across requests', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zy-mcp-'));
  const socket = join(directory, 'api.sock');
  const data = { format: 'zhiyan-prototype-v1', nodes: structuredClone(initial), fav: [], customAttrs: [], dark: true };
  const backups = [];
  const api = createKnowledgeApi({
    blocked: () => false,
    flush: async () => {},
    snapshot: () => data,
    versionFor: identifier => data.nodes[identifier] ? 1 : 0,
    editingId: () => null,
    createId: () => 'new_generated',
    backup: async () => {
      backups.push(structuredClone(data));
      return '/one-backup.sqlite';
    },
    commit: async changes => {
      Object.assign(data.nodes, changes);
    },
  });
  const server = createServer(connection => {
    let input = '';
    connection.setEncoding('utf8');
    connection.on('data', async chunk => {
      input += chunk;
      if (!input.includes('\n')) {
        return;
      }
      const request = JSON.parse(input.trim());
      let response;
      try {
        response = { result: await api(request.tool, request.arguments) };
      } catch (error) {
        response = { error: error.message };
      }
      connection.end(JSON.stringify(response) + '\n');
    });
  });
  try {
    await new Promise(resolve => server.listen(socket, resolve));
    await callKnowledgeTool('backup_library', {}, socket);
    const created = await callKnowledgeTool('create_directory', { page_id: 'mcp_math', title: '数学', backup: false }, socket);
    assert.equal(created.pages[0].type, 'module');
    const file = join(directory, '线性空间.md');
    await writeFile(file, '# 线性空间\n\n参见 [[mcp_computing]]。');
    const parameters = {
      documents: [
        { mode: 'create', page_id: 'linear_space', parent_id: 'mcp_algebra', title: '线性空间', file_path: file },
        { mode: 'create', page_type: 'module', page_id: 'mcp_algebra', parent_id: 'mcp_math', title: '线性代数' },
        { mode: 'create', page_type: 'module', page_id: 'mcp_computing', title: '计算机科学' },
      ],
      backup: false,
    };
    const preview = await callKnowledgeTool('import_markdown_batch', { ...parameters, dry_run: true }, socket);
    assert.equal(preview.pages[0].path, '数学 / 线性代数 / 线性空间');
    assert.equal(data.nodes.linear_space, undefined);
    const imported = await callKnowledgeTool('import_markdown_batch', parameters, socket);
    assert.equal(imported.backup_path, null);
    assert.deepEqual(imported.pages[0].unresolved_references, []);
    const read = await callKnowledgeTool('get_page', { page_id: 'linear_space' }, socket);
    assert.equal(read.markdown, '# 线性空间\n\n参见 [[mcp_computing]]。');
    assert.equal(read.version, 1);
    const iconFile = join(directory, 'icon.svg');
    await writeFile(iconFile, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>');
    await callKnowledgeTool('import_page_icon', { page_id: 'mcp_math', expected_version: 1, file_path: iconFile, backup: false }, socket);
    const iconRead = await callKnowledgeTool('get_page', { page_id: 'mcp_math' }, socket);
    assert.match(iconRead.icon.data_url, /^data:image\/svg\+xml;base64,/);
    await callKnowledgeTool('create_directory', { page_id: 'mcp_geometry', parent_id: 'mcp_math', title: '几何', backup: false }, socket);
    const beforeOrder = await callKnowledgeTool('get_page', { page_id: 'mcp_math' }, socket);
    const pages = beforeOrder.children.reverse().map(page => ({ page_id: page.id, expected_version: page.version }));
    await callKnowledgeTool('reorder_pages', { parent_id: 'mcp_math', pages, backup: false }, socket);
    const afterOrder = await callKnowledgeTool('get_page', { page_id: 'mcp_math' }, socket);
    assert.deepEqual(afterOrder.children.map(page => page.id), ['mcp_geometry', 'mcp_algebra']);
    await callKnowledgeTool('set_page_icon', { page_id: 'mcp_math', expected_version: 1, icon: null, backup: false }, socket);
    assert.equal((await callKnowledgeTool('get_page', { page_id: 'mcp_math' }, socket)).icon, null);
    const roots = await callKnowledgeTool('search_pages' , { parent_id: null, query: '计算机科学' }, socket);
    assert.equal(roots.pages[0].type, 'module');
    assert.equal(backups.length, 1);
    assert.equal(backups[0].nodes.mcp_math, undefined);
    const trash = { page_id: 'mcp_geometry', expected_version: 1, backup: false };
    assert.ok((await callKnowledgeTool('trash_page', trash, socket)).dry_run);
    await callKnowledgeTool('trash_page', { ...trash, dry_run: false }, socket);
    const listing = await callKnowledgeTool('list_trash', { query: 'mcp_geometry' }, socket);
    assert.equal(listing.pages[0].id, trash.page_id);
    await callKnowledgeTool('restore_page', { ...trash, dry_run: false }, socket);
    assert.equal((await callKnowledgeTool('get_page', { page_id: trash.page_id }, socket)).title, '几何');
    await assert.rejects(callKnowledgeTool('create_directory', { page_id: 'mcp_math', title: '数学', backup: false }, socket), /已存在/);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true });
  }
});


test('icon file preparation validates local paths, signatures and file limits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zy-icon-'));
  try {
    const file = join(directory, 'icon.svg');
    await writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const prepared = await prepareArguments('import_page_icon', { page_id: 'personal', file_path: file, expected_version: 1 });
    assert.match(prepared.icon.data_url, /^data:image\/svg\+xml;base64,/);
    assert.equal(prepared.file_path, undefined);
    await assert.rejects(prepareArguments('import_page_icon', { file_path: 'relative.svg' }), /绝对路径/);
    await assert.rejects(prepareArguments('import_page_icon', { file_path: file, icon: {} }), /不能同时/);
    await writeFile(file, '<html>不是图标</html>');
    await assert.rejects(prepareArguments('import_page_icon', { file_path: file }), /仅支持/);
    await writeFile(file, Buffer.alloc(512 * 1024 + 1));
    await assert.rejects(prepareArguments('import_page_icon', { file_path: file }), /512 KB/);
  } finally {
    await rm(directory, { recursive: true });
  }
});
