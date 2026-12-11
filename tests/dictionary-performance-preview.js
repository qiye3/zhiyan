// 只用于人工大库性能测试；跳过浏览器整库 JSON 保存，模拟原生应用的轻量会话写入。
import { browserStore } from '../src/storage/browser.js';
import { shell } from '../src/legacy/shell.js';
import { mountWorkspace } from '../src/legacy/workspace.js';

window.dictionaryPerformance = { state: null };
browserStore.save = async data => {
  window.dictionaryPerformance.state = data;
};
browserStore.load().then(data => {
  document.getElementById('root').innerHTML = shell;
  return mountWorkspace(browserStore, data);
});
