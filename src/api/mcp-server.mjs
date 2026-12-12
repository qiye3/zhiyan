import { MAX_ICON_BYTES, imageIconFromBytes } from './icon-image.mjs';
import { createConnection } from 'node:net';
import { readFile, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { join, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const definitions = JSON.parse(await readFile(new URL('./mcp-tools.json', import.meta.url), 'utf8'));
const supportedProtocols = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const defaultSocket = join(homedir(), 'Library/Application Support/local.zhiyan.knowledge/knowledge-api.sock');

async function loadMarkdown(document) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new Error('文档参数必须是对象');
  }
  if (document.file_path === undefined) {
    return document;
  }
  if (typeof document.file_path !== 'string' || !isAbsolute(document.file_path) || document.markdown !== undefined) {
    throw new Error('file_path 必须是绝对路径，且不能与 markdown 同时提供');
  }
  const metadata = await stat(document.file_path);
  if (!metadata.isFile() || metadata.size > 50 * 1024 * 1024) {
    throw new Error('Markdown 文件必须不超过 50 MB');
  }
  const markdown = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(document.file_path));
  const { file_path, ...parameters } = document;
  return { ...parameters, markdown };
}

async function loadIcon(arguments_) {
  if (typeof arguments_.file_path !== 'string' || !isAbsolute(arguments_.file_path) || arguments_.icon !== undefined) {
    throw new Error('file_path 必须是本地图标的绝对路径，不能同时提供 icon');
  }
  const metadata = await stat(arguments_.file_path);
  if (!metadata.isFile() || metadata.size > MAX_ICON_BYTES) {
    throw new Error('图标文件必须不超过 512 KB');
  }
  const icon = imageIconFromBytes(await readFile(arguments_.file_path));
  const { file_path, ...parameters } = arguments_;
  return { ...parameters, icon };
}

export async function prepareArguments(tool, arguments_) {
  if (!arguments_ || typeof arguments_ !== 'object' || Array.isArray(arguments_)) {
    throw new Error('arguments 必须是对象');
  }
  if (tool === 'import_page_icon') {
    return loadIcon(arguments_);
  }
  if (tool === 'import_markdown') {
    return loadMarkdown(arguments_);
  }
  if (tool === 'import_markdown_batch') {
    if (!Array.isArray(arguments_.documents) || !arguments_.documents.length || arguments_.documents.length > 50) {
      throw new Error('documents 必须包含 1–50 篇文档');
    }
    return { ...arguments_, documents: await Promise.all(arguments_.documents.map(loadMarkdown)) };
  }
  return arguments_;
}

export async function callKnowledgeTool(tool, arguments_, socketPath = defaultSocket) {
  if (!definitions.tools.some(definition => definition.name === tool)) {
    throw new Error('未知工具：' + tool);
  }
  const prepared = await prepareArguments(tool, arguments_);
  return new Promise((resolveResult, reject) => {
    const connection = createConnection(socketPath);
    let response = '';
    connection.setEncoding('utf8');
    connection.setTimeout(35000, () => connection.destroy(new Error('接口等待超时，请读取目标页确认结果后再重试')));
    connection.once('connect', () => connection.write(JSON.stringify({ tool, arguments: prepared }) + '\n'));
    connection.on('data', chunk => {
      response += chunk;
      const end = response.indexOf('\n');
      if (end < 0) {
        return;
      }
      connection.end();
      try {
        const result = JSON.parse(response.slice(0, end));
        if (result.error) {
          reject(new Error(result.error));
        } else {
          resolveResult(result.result);
        }
      } catch (error) {
        reject(error);
      }
    });
    connection.once('error', error => reject(new Error('无法连接知研程序接口；请先打开新版知研。' + error.message)));
    connection.once('end', () => {
      if (!response.includes('\n')) {
        reject(new Error('知研程序接口未返回完整响应'));
      }
    });
  });
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export function createProtocolHandler(callTool) {
  let initialized = false;
  return async request => {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return rpcError(request?.id ?? null, -32600, 'Invalid Request');
    }
    if (!Object.hasOwn(request, 'id')) {
      return null;
    }
    const { id, method, params = {} } = request;
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      return rpcError(id, -32602, 'Invalid params');
    }
    if (!['initialize', 'ping', 'tools/list', 'tools/call'].includes(method)) {
      return rpcError(id, -32601, 'Method not found');
    }
    if (method === 'initialize') {
      initialized = true;
      return { jsonrpc: '2.0', id, result: {
        protocolVersion: supportedProtocols.includes(params.protocolVersion) ? params.protocolVersion : supportedProtocols[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: definitions.serverInfo,
        instructions: '先 search_pages/get_page 定位页面；更新已有页必须带 expected_version。create_directory 可建顶层及子目录，批量新建目录使用 page_type: module。导入默认自动备份；跨批只备份一次时先 backup_library，再为各批设置 backup: false。list_icons 查询内置图标，set_page_icon 更换或恢复默认图标，import_page_icon 导入本地图片；reorder_pages 按完整同级列表调整中栏顺序，各项携带 expected_version。回收前用 get_page，恢复前用 list_trash。trash_page 和 restore_page 默认只预览，确认 can_apply 后携带 expected_version 和 dry_run:false 提交。知研需处于打开状态。',
      } };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (!initialized) {
      return rpcError(id, -32002, 'Server not initialized');
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: definitions.tools } };
    }
    if (method !== 'tools/call') {
      return rpcError(id, -32601, 'Method not found');
    }
    try {
      const result = await callTool(params.name, params.arguments ?? {});
      return { jsonrpc: '2.0', id, result: {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
        isError: false,
      } };
    } catch (error) {
      return { jsonrpc: '2.0', id, result: {
        content: [{ type: 'text', text: error.message }], isError: true,
      } };
    }
  };
}

async function main() {
  const arguments_ = process.argv.slice(2);
  const socketIndex = arguments_.indexOf('--socket');
  const socketPath = socketIndex < 0 ? defaultSocket : arguments_[socketIndex + 1];
  if (arguments_.includes('--call')) {
    const tool = arguments_[arguments_.indexOf('--call') + 1];
    const fileIndex = arguments_.indexOf('--arguments-file');
    const parameters = fileIndex < 0 ? {} : JSON.parse(await readFile(arguments_[fileIndex + 1], 'utf8'));
    const result = await callKnowledgeTool(tool, parameters, socketPath);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return;
  }
  const handle = createProtocolHandler((tool, parameters) => callKnowledgeTool(tool, parameters, socketPath));
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    let response;
    try {
      response = await handle(JSON.parse(line));
    } catch (error) {
      response = rpcError(null, -32700, 'Parse error: ' + error.message);
    }
    if (response) {
      process.stdout.write(JSON.stringify(response) + '\n');
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
