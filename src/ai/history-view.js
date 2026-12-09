import { createContextMenu } from '../workspace/context-menu.js';
import { conversationExcerpt, conversationTime, groupConversations } from './conversations.js';

export function createConversationHistory(panel, options) {
  const { escape: escapeHtml, icon, toast } = options;
  let query = '';
  let entries = options.entries();
  let scrollTop = 0;
  let searchTimer = null;
  let requestVersion = 0;
  const menu = createContextMenu(command => {
    const separator = command.indexOf(':');
    const action = command.slice(0, separator);
    const id = command.slice(separator + 1);
    if (action === 'open') {
      void options.open(id, query).catch(error => toast(String(error)));
    } else {
      showManagementDialog(action, id);
    }
  });

  function markup() {
    return `<section class="ai-history-view" aria-label="会话记录">
      <div class="ai-history-heading"><button class="icon-btn" data-ai="return" aria-label="返回当前会话" title="返回当前会话">${icon('left')}</button><h2>会话记录</h2><span class="spacer"></span><span class="ai-history-count"></span></div>
      <div class="ai-history-search">${icon('search')}<input id="aiHistoryQuery" type="search" placeholder="搜索会话、内容或笔记" aria-label="搜索会话记录" value="${escapeHtml(query)}"></div>
      <div class="ai-history-results" id="aiHistoryResults"></div></section>`;
  }

  function noteNames(entry) {
    return entry.noteIds.map(id => options.getNode(id)?.title).filter(Boolean).join(' · ') || entry.contextTitle;
  }

  function renderEntries() {
    const list = panel.querySelector('#aiHistoryResults');
    if (!list) {
      return;
    }
    panel.querySelector('.ai-history-count').textContent = `${entries.length}`;
    list.innerHTML = groupConversations(entries).map(group => `<section class="ai-history-group"><h3>${group.label}</h3>${group.conversations.map(entry => {
      const active = options.currentId() === entry.id;
      const generating = options.generatingId() === entry.id;
      const excerpt = conversationExcerpt(entry.preview);
      const notes = noteNames(entry);
      return `<div class="ai-history-row ${active ? 'active' : ''}" data-conversation-id="${escapeHtml(entry.id)}">
        <button class="ai-history-open" data-ai-history="open" data-id="${escapeHtml(entry.id)}" ${active ? 'aria-current="true"' : ''}>
          <span class="ai-history-row-heading"><span class="ai-history-name">${escapeHtml(entry.title)}</span><time datetime="${escapeHtml(entry.updatedAt)}" title="${escapeHtml(new Date(entry.updatedAt).toLocaleString('zh-CN'))}">${conversationTime(entry.updatedAt)}</time></span>
          <span class="ai-history-excerpt">${generating ? '<span class="ai-history-state">生成中 · </span>' : entry.hasDraft ? '<span class="ai-history-state">草稿 · </span>' : ''}${escapeHtml(excerpt || '暂无消息')}</span>
          ${notes ? `<span class="ai-history-notes" title="${escapeHtml(notes)}">${icon('file')}<span>${escapeHtml(notes)}</span></span>` : ''}
        </button>
        <button class="icon-btn ai-history-more" data-ai-history="menu" data-id="${escapeHtml(entry.id)}" aria-label="管理会话：${escapeHtml(entry.title)}" title="会话操作">${icon('more')}</button></div>`;
    }).join('')}</section>`).join('') || `<div class="ai-history-empty">${query ? '没有匹配的会话' : '暂无会话记录'}</div>`;
    list.scrollTop = scrollTop;
  }

  async function refresh(resetScroll = false) {
    const version = ++requestVersion;
    if (resetScroll) {
      scrollTop = 0;
    }
    try {
      const found = await options.list(query);
      if (version !== requestVersion) {
        return;
      }
      entries = found;
      renderEntries();
    } catch (error) {
      if (version === requestVersion) {
        const list = panel.querySelector('#aiHistoryResults');
        if (list) {
          list.innerHTML = `<div class="ai-history-empty" role="alert">${escapeHtml(String(error))}<button class="btn" data-ai-history="retry">重试</button></div>`;
        }
      }
    }
  }

  function openMenu(row, x, y) {
    const id = row.dataset.conversationId;
    const generating = options.generatingId() === id;
    menu.open([
      { label: '继续对话', action: `open:${id}` },
      { label: '重命名', action: `rename:${id}` },
      { label: '删除会话', action: `delete:${id}`, danger: true, disabled: generating, separatorBefore: true },
    ], x, y, row.querySelector('.ai-history-open'), 'AI 会话操作', { compact: true });
  }

  function showManagementDialog(action, id) {
    const entry = entries.find(entry => entry.id === id) || options.entries().find(entry => entry.id === id) || options.summary(id);
    const renaming = action === 'rename';
    const dialog = document.createElement('dialog');
    dialog.className = 'ai-dialog ai-history-dialog';
    dialog.innerHTML = `<form><header><h2>${renaming ? '重命名会话' : '删除会话'}</h2><button type="button" class="icon-btn" data-dialog-close aria-label="关闭">${icon('x')}</button></header>
      ${renaming ? `<label>会话名称<input class="input" id="aiHistoryName" value="${escapeHtml(entry.title)}" required maxlength="120"></label>` : `<p>删除「${escapeHtml(entry.title)}」及其聊天记录？</p>`}
      <p class="ai-history-error" role="alert"></p><footer><span class="spacer"></span><button type="button" class="btn" data-dialog-close>取消</button><button type="submit" class="btn ${renaming ? 'primary' : 'danger'}">${renaming ? '保存' : '删除'}</button></footer></form>`;
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-dialog-close]')) {
        dialog.close();
      }
    });
    dialog.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = dialog.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        if (renaming) {
          const title = dialog.querySelector('#aiHistoryName').value.trim();
          if (!title) {
            throw new Error('请输入会话名称');
          }
          await options.rename(id, title);
        } else {
          await options.remove(id);
        }
        dialog.close();
        await refresh();
      } catch (error) {
        dialog.querySelector('.ai-history-error').textContent = String(error);
      } finally {
        submit.disabled = false;
      }
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    if (renaming) {
      dialog.querySelector('input').select();
    }
  }

  panel.addEventListener('input', event => {
    if (event.target.id !== 'aiHistoryQuery') {
      return;
    }
    query = event.target.value;
    clearTimeout(searchTimer);
    ++requestVersion;
    searchTimer = setTimeout(() => { void refresh(true); }, 160);
  });
  panel.addEventListener('click', event => {
    const control = event.target.closest('[data-ai-history]');
    if (!control) {
      return;
    }
    event.preventDefault();
    if (control.dataset.aiHistory === 'open') {
      menu.close();
      void options.open(control.dataset.id, query).catch(error => toast(String(error)));
    } else if (control.dataset.aiHistory === 'menu') {
      const bounds = control.getBoundingClientRect();
      openMenu(control.closest('[data-conversation-id]'), bounds.left, bounds.bottom + 3);
    } else if (control.dataset.aiHistory === 'retry') {
      void refresh();
    }
  });
  panel.addEventListener('contextmenu', event => {
    const row = event.target.closest('.ai-history-row');
    if (row) {
      event.preventDefault();
      event.stopPropagation();
      openMenu(row, event.clientX, event.clientY);
    }
  });
  panel.addEventListener('scroll', event => {
    if (event.target.id === 'aiHistoryResults') {
      scrollTop = event.target.scrollTop;
    }
  }, { capture: true, passive: true });

  return {
    markup,
    mounted() {
      if (!query) {
        entries = options.entries();
      }
      renderEntries();
      void refresh();
    },
    refresh,
    rename(id) { showManagementDialog('rename', id); },
    close() {
      menu.close();
      clearTimeout(searchTimer);
      ++requestVersion;
    },
  };
}
