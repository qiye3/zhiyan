import { browserStore } from './storage/browser.js';
import { shell } from './legacy/shell.js';
import { mountWorkspace } from './legacy/workspace.js';

browserStore.load().then(data => {
  document.getElementById('root').innerHTML = shell;
  return mountWorkspace(browserStore, data);
}).catch(error => {
  document.getElementById('root').textContent = '无法打开预览：' + error;
});
