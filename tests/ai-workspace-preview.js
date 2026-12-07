// 仅用于隔离界面测试；发行入口不导入此模拟服务。
import { browserStore } from '../src/storage/browser.js';
import { shell } from '../src/legacy/shell.js';
import { mountWorkspace } from '../src/legacy/workspace.js';

let onStream;
const conversations = new Map();
const cancelled = new Set();
let config = null;
window.aiTest = { requests: [], fail: false, slow: false };

Object.assign(browserStore, {
  async guardClose(callback) {
    window.aiTest.close = callback;
  },
  async aiLoad() {
    return { config, conversations: [...conversations.values()].map(({ id, title, updatedAt }) => ({ id, title, updatedAt })) };
  },
  async aiReadConversation(id) {
    return structuredClone(conversations.get(id));
  },
  async aiSaveConversation(conversation) {
    if (window.aiTest.failSave) {
      throw new Error('隔离测试：会话写入失败');
    }
    conversations.set(conversation.id, structuredClone(conversation));
    window.aiTest.conversations = [...conversations.values()];
  },
  async aiDeleteConversation(id) {
    conversations.delete(id);
  },
  async aiSaveConfig(value) {
    config = structuredClone(value);
    window.aiTest.config = config;
  },
  async onAiStream(callback) {
    onStream = callback;
  },
  async aiCancel(id) {
    cancelled.add(id);
  },
  async aiGenerate(request) {
    window.aiTest.requests.push(structuredClone(request));
    if (window.aiTest.fail) {
      throw new Error('隔离测试：服务连接失败');
    }
    const text = '## 修改建议\n\n这是隔离测试回答，公式 $x^2$。\n\n```python\nimport numpy as np\n```\n\n[网页资料](https://example.com/research)';
    for (let offset = 0; offset < text.length; offset += 12) {
      await new Promise(resolve => setTimeout(resolve, window.aiTest.slow ? 180 : 25));
      if (cancelled.has(request.requestId)) {
        throw new Error('生成已停止');
      }
      onStream({ requestId: request.requestId, delta: text.slice(offset, offset + 12) });
    }
    return { text, sources: [] };
  },
});

browserStore.load().then(data => {
  document.getElementById('root').innerHTML = shell;
  return mountWorkspace(browserStore, data);
});
