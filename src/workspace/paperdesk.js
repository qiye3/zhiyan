// 只在打开相关练习时查询。离开本页或切换窗口后丢弃旧结果。
export function mountExercises(root, id, store, escape, toast) {
  let sequence = 0;
  const content = root.querySelector('[data-exercises]');
  const reload = root.querySelector('[data-refresh]');
  async function refresh() {
    const request = ++sequence;
    content.textContent = '正在读取关联题目…';
    try {
      const result = await store.paperdeskQuestions(id);
      if (!root.isConnected || request !== sequence) return;
      if (result.error) {
        content.textContent = result.error;
        return;
      }
      if (!result.questions.length) {
        content.textContent = '暂无关联练习。在 PaperDesk 题库中打开题目，点击「关联知研」并搜索本页。';
        return;
      }
      content.innerHTML = '<div class="panel">' + result.questions.map(question =>
        '<button class="list-row exercise-link" data-question="' + escape(question.id) + '">' +
        '<span class="tag">' + escape(question.type) + '</span><span class="spacer">' +
        escape(question.title) + '</span><small>' + escape(question.folder) + '</small> ↗</button>').join('') + '</div>';
    } catch (error) {
      if (root.isConnected && request === sequence) {
        content.innerHTML = escape(String(error)) + ' <button class="btn small" data-launch>打开 PaperDesk</button>';
      }
    }
  }
  reload.onclick = refresh;
  content.onclick = event => {
    const button = event.target.closest('[data-question],[data-launch]');
    if (button) store.openPaperdesk(button.dataset.question ?? null).catch(error => toast(String(error)));
  };
  function clear() {
    sequence += 1;
    content.textContent = '';
  }
  window.addEventListener('blur', clear);
  window.addEventListener('focus', refresh);
  void refresh();
  return () => {
    window.removeEventListener('blur', clear);
    window.removeEventListener('focus', refresh);
    sequence += 1;
  };
}
