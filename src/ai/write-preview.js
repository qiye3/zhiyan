import { planWrite } from './context.js';

export function openWritePreview(host) {
  const { escape: escapeHtml, context, content, icon, markdown } = host;
  const dialog = document.createElement('dialog');
  dialog.className = 'ai-dialog ai-write-preview';
  const target = context ? host.getNode(context.id) : null;
  const selected = context && context.from !== context.to;
  const directories = host.pages().filter(page => !page.deleted && page.type === 'module');
  dialog.innerHTML = `<form><header><h2>预览修改</h2><button class="icon-btn" type="button" data-preview="close" aria-label="关闭">${icon('x')}</button></header><div class="ai-write-options"><label>操作<select id="aiWriteOperation"><option value="replace" ${selected ? 'selected' : 'disabled'}>替换选区</option><option value="insert" ${!selected && target ? 'selected' : ''} ${target ? '' : 'disabled'}>在光标 / 选区后插入</option><option value="append" ${target ? '' : 'disabled'}>追加到文末</option><option value="new" ${target ? '' : 'selected'}>新建笔记</option></select></label><span class="ai-write-target">${escapeHtml(target?.title || '新建笔记')}</span></div><div class="ai-new-fields" hidden><label>笔记标题<input class="input" id="aiNewTitle" value="${escapeHtml(target ? target.title + ' · AI 整理' : 'AI 研究笔记')}"></label><label>保存目录<select id="aiNewParent">${directories.map(page => `<option value="${escapeHtml(page.id)}" ${page.id === 'personal' ? 'selected' : ''}>${escapeHtml(page.title)}</option>`).join('')}</select></label></div><div class="ai-diff"><section><div class="ai-diff-label">原文</div><pre class="ai-before"></pre></section><section><div class="ai-diff-label">修改内容 · 可编辑</div><textarea id="aiWriteContent" spellcheck="false" aria-label="编辑 AI 修改内容"></textarea></section></div><details class="ai-write-render"><summary>查看排版效果</summary><div class="doc"></div></details><p class="ai-write-error" role="alert"></p><footer><span class="muted">应用后可按 ⌘ / Ctrl + Z 撤销</span><span class="spacer"></span><button type="button" class="btn" data-preview="close">取消</button><button type="submit" class="btn primary">应用修改</button></footer></form>`;
  const operation = dialog.querySelector('#aiWriteOperation');
  const input = dialog.querySelector('#aiWriteContent');
  if (host.reason) {
    dialog.classList.add('health-preview');
    dialog.querySelector('footer .muted').textContent = '应用后留在检查中心，可从页面历史恢复';
    operation.disabled = true;
    operation.closest('label').hidden = true;
    const line = context.body.slice(0, context.from).split('\n').length;
    dialog.querySelector('.ai-write-target').textContent = target.title + ' · 正文第 ' + line + ' 行';
    input.setAttribute('aria-label', '编辑建议内容');
    const reason = document.createElement('p');
    reason.className = 'health-reason';
    reason.textContent = host.reason;
    dialog.querySelector('.ai-write-options').after(reason);
    dialog.querySelector('h2').textContent = '预览修改建议';
  }
  input.value = content;
  function refresh() {
    const creating = operation.value === 'new';
    dialog.querySelector('.ai-new-fields').hidden = !creating;
    dialog.querySelector('footer .muted').hidden = creating;
    let before = '';
    if (!creating && context) {
      before = operation.value === 'replace' ? context.selected : operation.value === 'append' ? context.body.slice(-1000) : context.body.slice(Math.max(0, context.to - 500), context.to);
    }
    dialog.querySelector('.ai-before').textContent = before || (creating ? '新建一篇笔记' : '在此处插入内容');
  }
  operation.addEventListener('change', refresh);
  dialog.querySelector('details').addEventListener('toggle', event => {
    if (event.target.open) {
      event.target.querySelector('.doc').innerHTML = markdown(input.value);
    }
  });
  input.addEventListener('input', () => {
    if (dialog.querySelector('details').open) {
      dialog.querySelector('details .doc').innerHTML = markdown(input.value);
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-preview="close"]')) {
      dialog.close();
    }
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = dialog.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const current = context ? host.bodyFor(context.id) : null;
      const plan = planWrite(context, current, input.value, operation.value);
      await host.applyWrite({
        context, operation: operation.value, plan,
        title: dialog.querySelector('#aiNewTitle').value.trim(),
        parent: dialog.querySelector('#aiNewParent').value,
      });
      dialog.close();
      host.toast(host.reason ? '已应用检查建议' : '已应用 AI 修改');
    } catch (error) {
      dialog.querySelector('.ai-write-error').textContent = String(error);
    } finally {
      submit.disabled = false;
    }
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  refresh();
  dialog.showModal();
}
