// 仅用于隔离界面测试；发行入口不导入此模拟服务。
import { browserStore } from '../src/storage/browser.js';
import { shell } from '../src/legacy/shell.js';
import { mountWorkspace } from '../src/legacy/workspace.js';
import { conversationSummary, matchesConversation } from '../src/ai/conversations.js';

let onStream;
const AI_TEST_KEY = 'zhiyan-ai-isolated-test';
const stored = JSON.parse(localStorage.getItem(AI_TEST_KEY) || '{"conversations":[],"config":null}');
const conversations = new Map(stored.conversations.map(conversation => [conversation.id, conversation]));
const cancelled = new Set();
let config = stored.config;
window.aiTest = { requests: [], fail: false, slow: false, readDelays: {}, searchDelays: {}, searches: [], conversations: [...conversations.values()] };

function persistAiTest() {
  localStorage.setItem(AI_TEST_KEY, JSON.stringify({ config, conversations: [...conversations.values()] }));
  window.aiTest.conversations = [...conversations.values()];
}

Object.assign(browserStore, {
  async guardClose(callback) {
    window.aiTest.close = callback;
  },
  async aiLoad() {
    return { config, conversations: [...conversations.values()].map(conversationSummary).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)) };
  },
  async aiListModels(profile) {
    if (profile === 'codex') {
      return [
        { id: 'catalog-main', name: 'Catalog Main', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'medium', isDefault: true },
        { id: 'catalog-fast', name: 'Catalog Fast', efforts: ['low', 'high'], defaultEffort: 'low', isDefault: false },
      ];
    }
    if (profile === 'deepseek') {
      return [{ id: 'deepseek-flash', name: 'deepseek-flash', efforts: [] }, { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro', efforts: [] }];
    }
    return [{ id: 'plain-chat', name: 'plain-chat', efforts: [] }];
  },
  async aiListConversations(query) {
    window.aiTest.searches.push(query);
    if (window.aiTest.searchDelays[query]) {
      await new Promise(resolve => setTimeout(resolve, window.aiTest.searchDelays[query]));
    }
    const workspace = await browserStore.load();
    return [...conversations.values()].filter(conversation => {
      const ids = conversationSummary(conversation).noteIds;
      const titles = [conversation.context?.title, ...ids.map(id => workspace?.nodes[id]?.title)].filter(Boolean);
      return matchesConversation(conversation, query, titles);
    }).map(conversationSummary);
  },
  async aiReadConversation(id) {
    if (window.aiTest.readDelays[id]) {
      await new Promise(resolve => setTimeout(resolve, window.aiTest.readDelays[id]));
    }
    if (!conversations.has(id)) {
      throw new Error('会话已不存在');
    }
    return structuredClone(conversations.get(id));
  },
  async aiSaveView(id, view) {
    if (window.aiTest.failSave) {
      throw new Error('隔离测试：会话写入失败');
    }
    if (conversations.has(id)) {
      conversations.get(id).view = structuredClone(view);
      persistAiTest();
    }
  },
  async aiSaveConversation(conversation) {
    if (window.aiTest.failSave) {
      throw new Error('隔离测试：会话写入失败');
    }
    conversations.set(conversation.id, structuredClone(conversation));
    persistAiTest();
  },
  async aiDeleteConversation(id) {
    conversations.delete(id);
    persistAiTest();
  },
  async aiSaveConfig(value) {
    config = structuredClone(value);
    window.aiTest.config = config;
    persistAiTest();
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
    for (const phase of ['thinking', 'searching']) {
      onStream({ requestId: request.requestId, phase });
      if (window.aiTest.phaseDelay) {
        await new Promise(resolve => setTimeout(resolve, window.aiTest.phaseDelay));
      }
      if (cancelled.has(request.requestId)) {
        throw new Error('生成已停止');
      }
    }
    for (let offset = 0; offset < text.length; offset += 12) {
      await new Promise(resolve => setTimeout(resolve, window.aiTest.slow ? 180 : 25));
      if (cancelled.has(request.requestId)) {
        throw new Error('生成已停止');
      }
      onStream({ requestId: request.requestId, delta: text.slice(offset, offset + 12) });
    }
    onStream({ requestId: request.requestId, text, phase: 'generating' });
    return { text, sources: [] };
  },
});

browserStore.load().then(data => {
  document.getElementById('root').innerHTML = shell;
  return mountWorkspace(browserStore, data);
});
