// 仅供隔离验收，使用浏览器内存中的样本页面。
import { browserStore } from '../src/storage/browser.js';
import { mountWorkspace } from '../src/legacy/workspace.js';
import { shell } from '../src/legacy/shell.js';

browserStore.nodeVersion = () => 1;
browserStore.onKnowledgeRequest = handler => {
  window.reviewTest = handler;
};
document.getElementById('root').innerHTML = shell;
browserStore.load().then(data => mountWorkspace(browserStore, data));
