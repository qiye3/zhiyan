import { validateSnapshot } from './validation.js';

const KEY = 'zhiyan-workspace-development-v1';

export const browserStore = {
  native: false,
  async load() {
    const raw = localStorage.getItem(KEY);
    return raw ? validateSnapshot(JSON.parse(raw)) : null;
  },
  async save(data) {
    validateSnapshot(data);
    localStorage.setItem(KEY, JSON.stringify(data));
  },
  async restore(data) {
    validateSnapshot(data);
    const previous = await this.load();
    if (!previous) {
      throw new Error('知识库尚未初始化');
    }
    await this.exportFile('before-restore.json', JSON.stringify(previous, null, 2), 'application/json');
    await this.save(data);
    return { backupPath: '浏览器下载目录 / before-restore.json' };
  },
  async saveImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  },
  async openExternal(url) {
    window.open(url, '_blank', 'noopener,noreferrer');
  },
  async exportFile(file, text, mime) {
    const anchor = document.createElement('a');
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    anchor.href = url;
    anchor.download = file;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  },
};
