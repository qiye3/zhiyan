import { externalUrl } from '../editor/markdown.js';
import { buildRequest } from './context.js';
import { openWritePreview } from './write-preview.js';

export const DEFAULT_AI_CONFIG = {
  active: 'codex',
  width: 368,
  profiles: {
    codex: { name: 'Codex · 本机账号', model: '', path: '' },
    deepseek: { name: 'DeepSeek', endpoint: 'https://api.deepseek.com', model: 'deepseek-flash' },
    openai: { name: 'OpenAI', endpoint: 'https://api.openai.com/v1', model: '' },
    compatible: { name: '兼容 API', endpoint: '', model: '' },
  },
};

export async function createAiWorkspace(host) {
  const { store, escape: escapeHtml, icon, markdown, toast } = host;
  const panel = document.getElementById('aiPanel');
  const app = document.getElementById('app');
  const initial = store.aiLoad ? await store.aiLoad() : { config: null, conversations: [] };
  let config = initial.config || structuredClone(DEFAULT_AI_CONFIG);
  let index = initial.conversations;
  let conversation = null;
  let open = false;
  let busy = null;
  let historyVisible = false;
  let saving = Promise.resolve();
  const unsavedConversations = new Map();
  let streamFrame = null;
  let lastPartialSave = 0;
  let draftTimer = null;
  let pickerIndex = 0;
  let clickedContext = null;
  const cache = new Map();
  const draftInputs = new Map();
  let settingsDialog = null;

  function button(action, glyph, title) {
    return `<button class="icon-btn" data-ai="${action}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`;
  }

  function newConversation(context = null) {
    rememberInput();
    if (conversation?.draft) {
      void enqueueSave(conversation).catch(() => {});
    }
    conversation = {
      id: host.createId(), title: '新会话', updatedAt: new Date().toISOString(),
      messages: [], context, noteIds: [], library: false, web: false, fullPage: false,
    };
    cache.set(conversation.id, conversation);
    historyVisible = false;
    render();
  }

  function enqueueSave(target) {
    target.updatedAt = new Date().toISOString();
    const snapshot = structuredClone(target);
    unsavedConversations.set(target.id, snapshot);
    cache.set(target.id, target);
    index = [{ id: target.id, title: target.title, updatedAt: target.updatedAt }, ...index.filter(entry => entry.id !== target.id)];
    // 会话单独排队，不让长对话参与正文每次自动保存。
    saving = saving.catch(() => {}).then(async () => {
      if (store.aiSaveConversation) {
        await store.aiSaveConversation(snapshot);
      }
      if (unsavedConversations.get(target.id) === snapshot) {
        unsavedConversations.delete(target.id);
      }
    });
    saving.catch(error => {
      toast('AI 会话未保存：' + String(error));
    });
    return saving;
  }

  function rememberInput() {
    const input = panel.querySelector('#aiPrompt');
    if (input && conversation) {
      draftInputs.set(input.dataset.conversationId, input.value);
      const target = cache.get(input.dataset.conversationId);
      if (target) {
        target.draft = input.value;
      }
    }
  }

  function render() {
    rememberInput();
    if (!conversation) {
      return;
    }
    const profile = config.profiles[config.active];
    panel.innerHTML = `<div class="ai-resizer" role="separator" tabindex="0" aria-label="调整 AI 面板宽度" aria-orientation="vertical"></div>
      <header class="ai-header"><span class="ai-mark">${icon('network')}</span><strong>知研 AI</strong><span class="spacer"></span>${button('new','plus','新会话')}${button('history','clock','会话记录')}${button('settings','settings','连接设置')}${button('close','x','关闭 AI 面板')}</header>
      <div class="ai-model-row"><select id="aiProvider" aria-label="AI 连接">${Object.entries(config.profiles).map(([id, entry]) => `<option value="${id}" ${id === config.active ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select><span class="ai-model-name" title="${escapeHtml(profile.model || '使用本机默认模型')}">${escapeHtml(profile.model || (config.active === 'codex' ? '本机默认模型' : '设置模型'))}</span></div>
      <div class="ai-history" ${historyVisible ? '' : 'hidden'}><div class="ai-history-title">会话记录</div>${index.map(entry => `<div class="ai-history-row ${entry.id === conversation.id ? 'active' : ''}"><button data-ai="load" data-id="${escapeHtml(entry.id)}">${escapeHtml(entry.title)}</button><button data-ai="delete" data-id="${escapeHtml(entry.id)}" aria-label="删除会话">${icon('trash')}</button></div>`).join('') || '<p class="muted">暂无会话</p>'}</div>
      <div class="ai-conversation-title"><button data-ai="rename" title="重命名会话">${escapeHtml(conversation.title)}</button></div>
      <div class="ai-messages" role="log" aria-label="AI 对话"></div>
      <div class="ai-context"><div class="ai-context-chips"></div><div class="ai-context-controls"><button data-ai="attach">＋ 关联笔记</button><button data-ai="current">使用当前页${conversation.context ? ' / 选区' : ''}</button></div><label class="ai-full-page"><input id="aiFullPage" type="checkbox" ${conversation.fullPage ? 'checked' : ''}>附带当前页全文</label></div>
      <form class="ai-composer"><textarea id="aiPrompt" data-conversation-id="${escapeHtml(conversation.id)}" rows="3" placeholder="提问，或输入 @ 关联笔记…" aria-label="向 AI 提问"></textarea><div class="ai-note-picker" hidden></div><div class="ai-compose-tools"><label title="检索资料库与词典中的相关片段"><input id="aiLibrary" type="checkbox" ${conversation.library ? 'checked' : ''}>知识库</label><label title="Codex / DeepSeek / OpenAI 支持联网搜索"><input id="aiWeb" type="checkbox" ${conversation.web ? 'checked' : ''} ${['codex','deepseek','openai'].includes(config.active) ? '' : 'disabled'}>联网</label><span class="spacer"></span>${busy ? '<button type="button" class="ai-send ai-stop" data-ai="stop" aria-label="停止生成">■</button>' : `<button class="ai-send" type="submit" title="发送（⌘ / Ctrl + Enter）" aria-label="发送"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>`}</div></form>`;
    panel.querySelector('#aiPrompt').value = draftInputs.get(conversation.id) ?? conversation.draft ?? '';
    renderContext();
    renderMessages(true);
  }

  function renderContext() {
    const chips = panel.querySelector('.ai-context-chips');
    if (!chips) {
      return;
    }
    const context = conversation.context;
    chips.innerHTML = (context ? `<span class="ai-context-chip" title="${escapeHtml(context.selected || context.sectionTitle || context.title)}"><span>${context.selected ? '选区 · ' : ''}${escapeHtml(context.title)}</span><button data-ai="detach-context" aria-label="移除当前页上下文">×</button></span>` : '')
      + conversation.noteIds.map(id => `<span class="ai-context-chip"><span>${escapeHtml(host.getNode(id)?.title || '已删除笔记')}</span><button data-ai="detach" data-id="${escapeHtml(id)}" aria-label="移除关联笔记">×</button></span>`).join('');
    panel.querySelector('.ai-full-page').hidden = !context;
  }

  function renderMessages(forceBottom = false) {
    const container = panel.querySelector('.ai-messages');
    if (!container || !conversation) {
      return;
    }
    const follow = forceBottom || container.scrollHeight - container.scrollTop - container.clientHeight < 80;
    const scroll = container.scrollTop;
    container.innerHTML = conversation.messages.map(message => {
      const pending = message.status === 'streaming';
      const sources = message.sources || [];
      return `<article class="ai-message ai-${message.role}" data-message-id="${escapeHtml(message.id)}"><div class="ai-message-label">${message.role === 'user' ? '你' : '知研 AI'}${pending ? '<span class="ai-generating">生成中…</span>' : ''}</div><div class="doc ai-message-body ${pending ? 'ai-streaming' : ''}">${pending || message.role === 'user' ? escapeHtml(message.content || '正在连接…') : markdown(message.content)}</div>${message.error ? `<div class="ai-error" role="alert">${escapeHtml(message.error)}</div>` : ''}
      ${sources.length ? `<details class="ai-sources"><summary>来源 · ${sources.length}</summary>${sources.map((source, sourceIndex) => `<button data-ai="source" data-message="${escapeHtml(message.id)}" data-index="${sourceIndex}"><small>${source.kind === 'web' ? '网页' : '库内'}</small><span>${escapeHtml(source.title || source.url)}${source.scope ? ` · ${escapeHtml(source.scope)}` : ''}</span>${icon('right')}</button>`).join('')}</details>` : ''}
      ${message.role === 'assistant' && message.content && !pending ? `<div class="ai-answer-actions"><button data-ai="copy" data-id="${escapeHtml(message.id)}">复制</button><button data-ai="preview" data-id="${escapeHtml(message.id)}">预览并写入</button></div>` : ''}</article>`;
    }).join('') || `<div class="ai-welcome"><span class="ai-welcome-icon">${icon('network')}</span><h3>一起读懂，再向前一步</h3><p>选中文字后右键「问 AI」<br>或按 ⌘ / Ctrl + J</p><div class="ai-starters"><button data-ai="starter" data-prompt="解释这一节的核心概念，并举一个例子">解释这一节</button><button data-ai="starter" data-prompt="梳理这篇笔记的逻辑，指出值得继续研究的问题">梳理研究思路</button><button data-ai="starter" data-prompt="检查所选内容的表述和推导，给出改进版本">帮我改写</button></div></div>`;
    container.scrollTop = follow ? container.scrollHeight : scroll;
  }

  async function send(prompt) {
    if (busy || !prompt.trim()) {
      return;
    }
    if (!store.aiGenerate) {
      toast('请在桌面应用中使用 AI 连接');
      return;
    }
    const request = buildRequest(conversation, host.pages(), prompt.trim());
    const target = conversation;
    if (!target.messages.length) {
      target.title = prompt.trim().replace(/\s+/g, ' ').slice(0, 36);
    }
    const answer = { id: host.createId(), role: 'assistant', content: '', status: 'streaming', sources: request.sources };
    target.messages.push({ id: host.createId(), role: 'user', content: prompt.trim(), status: 'complete' }, answer);
    clearTimeout(draftTimer);
    target.draft = '';
    draftInputs.set(target.id, '');
    panel.querySelector('#aiPrompt').value = '';
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    const job = { id: host.createId(), target, answer, profile: config.active, web: target.web, cancelled: false, started: false, done, finish };
    busy = job;
    render();
    try {
      await enqueueSave(target);
      await store.aiSaveConfig(config, job.profile, null);
      if (job.cancelled) {
        return;
      }
      job.started = true;
      const result = await store.aiGenerate({ requestId: job.id, profile: job.profile, messages: request.messages, web: job.web });
      answer.content = result.text;
      answer.sources.push(...result.sources);
      for (const match of answer.content.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
        const url = externalUrl(match[2]);
        if (url && !answer.sources.some(source => source.url === url)) {
          answer.sources.push({ kind: 'web', url, title: match[1] });
        }
      }
      answer.status = 'complete';
    } catch (error) {
      answer.status = job.cancelled ? 'stopped' : 'error';
      answer.error = job.cancelled ? '已停止生成' : String(error);
    } finally {
      if (job.cancelled) {
        answer.status = 'stopped';
        answer.error = '已停止生成';
      }
      busy = null;
      await enqueueSave(target).catch(() => {});
      if (conversation.id === target.id) {
        render();
      }
      job.finish();
    }
  }

  await store.onAiStream?.(event => {
    if (!busy || event.requestId !== busy.id || busy.cancelled) {
      return;
    }
    busy.answer.content += event.delta;
    if (!streamFrame) {
      streamFrame = setTimeout(() => {
        streamFrame = null;
        if (busy?.target.id === conversation.id) {
          renderMessages();
        }
      }, 100);
    }
    if (Date.now() - lastPartialSave > 2000) {
      lastPartialSave = Date.now();
      void enqueueSave(busy.target).catch(() => {});
    }
  });

  function show() {
    open = true;
    panel.hidden = false;
    app.classList.add('ai-open');
    app.style.setProperty('--ai-width', `${config.width}px`);
    if (!conversation) {
      newConversation(host.capture());
    }
    document.querySelector('[data-action="toggleAi"]')?.setAttribute('aria-pressed', 'true');
  }

  function hide() {
    open = false;
    panel.hidden = true;
    app.classList.remove('ai-open');
    document.querySelector('[data-action="toggleAi"]')?.setAttribute('aria-pressed', 'false');
  }

  async function stop() {
    if (busy) {
      busy.cancelled = true;
      if (busy.started) {
        await store.aiCancel(busy.id);
      }
    }
  }

  async function loadConversation(id) {
    rememberInput();
    conversation = cache.get(id) || await store.aiReadConversation(id);
    cache.set(id, conversation);
    for (const message of conversation.messages) {
      if (message.status === 'streaming' && busy?.target.id !== id) {
        message.status = 'stopped';
        message.error = '上次生成被中断';
      }
    }
    historyVisible = false;
    render();
  }

  function notePicker(query = '') {
    const picker = panel.querySelector('.ai-note-picker');
    const candidates = host.pages().filter(page => !page.deleted && page.title.toLowerCase().includes(query.toLowerCase()) && !conversation.noteIds.includes(page.id) && page.id !== conversation.context?.id).slice(0, 9);
    picker.hidden = false;
    pickerIndex = 0;
    picker.innerHTML = `<input class="input" id="aiNoteQuery" placeholder="搜索笔记或词条" value="${escapeHtml(query)}" aria-label="搜索关联笔记">${candidates.map(page => `<button data-ai="attach-note" data-id="${escapeHtml(page.id)}">${icon('file')}<span>${escapeHtml(page.title)}</span></button>`).join('') || '<p class="muted">没有匹配的笔记</p>'}`;
  }

  async function handle(action, control) {
    const captured = clickedContext;
    clickedContext = null;
    switch (action) {
      case 'close':
        hide();
        break;
      case 'new':
        newConversation(captured || host.capture());
        break;
      case 'history':
        historyVisible = !historyVisible;
        render();
        break;
      case 'load':
        await loadConversation(control.dataset.id);
        break;
      case 'settings':
        openSettings();
        break;
      case 'stop':
        await stop();
        break;
      case 'rename': {
        const title = panel.querySelector('.ai-conversation-title');
        title.innerHTML = `<input class="input" id="aiRename" aria-label="会话名称" value="${escapeHtml(conversation.title)}">`;
        title.querySelector('input').focus();
        break;
      }
      case 'delete': {
        const row = control.closest('.ai-history-row');
        row.innerHTML = `<span>删除这段会话？</span><button data-ai="confirm-delete" data-id="${escapeHtml(control.dataset.id)}">删除</button><button data-ai="history">取消</button>`;
        break;
      }
      case 'confirm-delete': {
        if (busy?.target.id === control.dataset.id) {
          toast('请先停止此会话的生成');
          break;
        }
        await saving.catch(() => {});
        await store.aiDeleteConversation?.(control.dataset.id);
        index = index.filter(entry => entry.id !== control.dataset.id);
        cache.delete(control.dataset.id);
        if (conversation.id === control.dataset.id) {
          newConversation();
        } else {
          render();
        }
        break;
      }
      case 'current':
        conversation.context = captured || host.capture();
        render();
        break;
      case 'detach-context':
        conversation.context = null;
        renderContext();
        break;
      case 'detach':
        conversation.noteIds = conversation.noteIds.filter(id => id !== control.dataset.id);
        renderContext();
        break;
      case 'attach':
        notePicker();
        panel.querySelector('#aiNoteQuery').focus();
        break;
      case 'attach-note': {
        if (conversation.noteIds.length >= 4) {
          toast('每段会话最多关联 4 篇补充笔记');
          break;
        }
        conversation.noteIds.push(control.dataset.id);
        const input = panel.querySelector('#aiPrompt');
        input.value = input.value.replace(/@[^@\n]*$/, '');
        draftInputs.set(conversation.id, input.value);
        panel.querySelector('.ai-note-picker').hidden = true;
        renderContext();
        input.focus();
        break;
      }
      case 'starter':
        panel.querySelector('#aiPrompt').value = control.dataset.prompt;
        panel.querySelector('#aiPrompt').focus();
        break;
      case 'copy':
        await navigator.clipboard.writeText(conversation.messages.find(message => message.id === control.dataset.id).content);
        toast('已复制回答');
        break;
      case 'preview': {
        const message = conversation.messages.find(message => message.id === control.dataset.id);
        const context = captured?.selected ? captured : conversation.context || host.capture();
        openWritePreview({ ...host, content: message.content, context });
        break;
      }
      case 'source': {
        const message = conversation.messages.find(message => message.id === control.dataset.message);
        const source = message.sources[Number(control.dataset.index)];
        if (source.kind === 'web') {
          await store.openExternal(source.url);
        } else {
          await host.openPage(source.id, source.query);
        }
        break;
      }
    }
    if (conversation.messages.length && ['current','detach-context','detach','attach-note'].includes(action)) {
      await enqueueSave(conversation);
    }
  }

  panel.addEventListener('click', event => {
    const control = event.target.closest('[data-ai]');
    if (control) {
      event.preventDefault();
      void handle(control.dataset.ai, control).catch(error => toast(String(error)));
    }
  });
  panel.addEventListener('submit', event => {
    event.preventDefault();
    void send(panel.querySelector('#aiPrompt').value);
  });
  panel.addEventListener('input', event => {
    if (event.target.id === 'aiPrompt') {
      draftInputs.set(conversation.id, event.target.value);
      conversation.draft = event.target.value;
      clearTimeout(draftTimer);
      const target = conversation;
      draftTimer = setTimeout(() => {
        if (target.draft || target.messages.length) {
          void enqueueSave(target).catch(() => {});
        }
      }, 650);
      const match = event.target.value.match(/@([^@\n]*)$/);
      if (match) {
        notePicker(match[1]);
      } else {
        panel.querySelector('.ai-note-picker').hidden = true;
      }
    }
    if (event.target.id === 'aiNoteQuery') {
      const position = event.target.selectionStart;
      notePicker(event.target.value);
      const input = panel.querySelector('#aiNoteQuery');
      input.focus();
      input.setSelectionRange(position, position);
    }
  });
  panel.addEventListener('change', event => {
    const keys = { aiLibrary: 'library', aiWeb: 'web', aiFullPage: 'fullPage' };
    if (keys[event.target.id]) {
      conversation[keys[event.target.id]] = event.target.checked;
      if (conversation.messages.length) {
        void enqueueSave(conversation).catch(() => {});
      }
    }
    if (event.target.id === 'aiProvider') {
      config.active = event.target.value;
      if (!['codex','deepseek','openai'].includes(config.active)) {
        conversation.web = false;
      }
      render();
      void store.aiSaveConfig?.(config, config.active, null).catch(error => toast(String(error)));
    }
  });
  panel.addEventListener('keydown', event => {
    if (event.isComposing) {
      return;
    }
    const picker = panel.querySelector('.ai-note-picker');
    const choices = picker && !picker.hidden ? [...picker.querySelectorAll('[data-ai="attach-note"]')] : [];
    if (choices.length && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key) && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') {
        choices[pickerIndex].click();
      } else {
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        pickerIndex = (pickerIndex + direction + choices.length) % choices.length;
        choices.forEach((choice, index) => choice.classList.toggle('is-active', index === pickerIndex));
        choices[pickerIndex].scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (event.target.id === 'aiRename' && event.key === 'Enter') {
      conversation.title = event.target.value.trim() || '新会话';
      void enqueueSave(conversation).catch(() => {});
      render();
    } else if (event.target.id === 'aiPrompt' && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send(event.target.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      panel.querySelector('.ai-note-picker').hidden = true;
      event.stopPropagation();
    }
  });

  panel.addEventListener('pointerdown', event => {
    if (event.target.closest('[data-ai="current"], [data-ai="preview"], [data-ai="new"]')) {
      clickedContext = host.capture();
    }
    if (!event.target.closest('.ai-resizer')) {
      return;
    }
    event.preventDefault();
    const start = event.clientX;
    const width = panel.getBoundingClientRect().width;
    const resize = move => {
      config.width = Math.max(300, Math.min(680, innerWidth * .65, width + start - move.clientX));
      app.style.setProperty('--ai-width', `${config.width}px`);
    };
    const end = () => {
      document.removeEventListener('pointermove', resize);
      document.removeEventListener('pointerup', end);
      void store.aiSaveConfig?.(config, config.active, null).catch(error => toast(String(error)));
    };
    document.addEventListener('pointermove', resize);
    document.addEventListener('pointerup', end, { once: true });
  });
  panel.addEventListener('keydown', event => {
    if (event.target.classList.contains('ai-resizer') && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault();
      config.width = Math.max(300, Math.min(680, config.width + (event.key === 'ArrowLeft' ? 20 : -20)));
      app.style.setProperty('--ai-width', `${config.width}px`);
    }
  });

  function openSettings() {
    settingsDialog?.remove();
    settingsDialog = document.createElement('dialog');
    settingsDialog.className = 'ai-dialog ai-settings';
    const draft = structuredClone(config);
    let selected = draft.active;
    function renderSettings() {
      const profile = draft.profiles[selected];
      settingsDialog.innerHTML = `<form><header><h2>AI 连接</h2><button type="button" class="icon-btn" data-settings="close" aria-label="关闭">${icon('x')}</button></header><label>服务<select id="aiSettingsProvider">${Object.entries(draft.profiles).map(([id, entry]) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></label>
      ${selected === 'codex' ? `<p class="ai-settings-hint">使用本机 Codex 已登录的账号。首次使用请先在终端运行 <code>codex login</code>。</p><label>Codex 可执行文件<input class="input" id="aiPath" placeholder="默认：~/.local/bin/codex" value="${escapeHtml(profile.path)}"></label>` : `<label>API 基础地址<input class="input" id="aiEndpoint" placeholder="https://…/v1" value="${escapeHtml(profile.endpoint)}" required></label><label>API 密钥<input class="input" id="aiSecret" type="password" autocomplete="new-password" placeholder="留空保留已保存的密钥"></label><p class="ai-settings-hint">密钥保存在本机 macOS 钥匙串中。</p>`}
      <label>模型名称<input class="input" id="aiModel" placeholder="${selected === 'codex' ? '留空使用 Codex 默认模型' : '填写服务支持的模型 ID'}" value="${escapeHtml(profile.model)}" ${selected === 'codex' ? '' : 'required'}></label><p class="ai-settings-hint">${selected === 'openai' ? '使用 Responses API，可启用联网搜索。' : selected === 'codex' ? '可启用联网搜索；回答生成期间可随时停止。' : selected === 'deepseek' ? '使用官方 Chat Completions API，支持联网搜索和网页引用。' : '使用 Chat Completions API；联网研究可切换至其他连接。'}</p><div class="ai-settings-status" role="status"></div><footer><button type="button" class="btn" data-settings="test">测试连接</button>${selected === 'codex' ? '' : '<button type="button" class="btn danger" data-settings="clear">删除密钥</button>'}<span class="spacer"></span><button type="submit" class="btn primary">保存</button></footer></form>`;
    }
    function readFields() {
      const profile = draft.profiles[selected];
      profile.model = settingsDialog.querySelector('#aiModel').value.trim();
      if (selected === 'codex') {
        profile.path = settingsDialog.querySelector('#aiPath').value.trim();
      } else {
        profile.endpoint = settingsDialog.querySelector('#aiEndpoint').value.trim();
      }
      draft.active = selected;
    }
    async function save(test = false, clear = false) {
      if (!store.aiSaveConfig) {
        throw new Error('请在桌面应用中配置连接');
      }
      readFields();
      const secret = clear ? '' : settingsDialog.querySelector('#aiSecret')?.value || null;
      await store.aiSaveConfig(draft, selected, secret);
      config = structuredClone(draft);
      if (!['codex','deepseek','openai'].includes(selected)) {
        conversation.web = false;
      }
      render();
      if (test) {
        const result = await store.aiGenerate({ requestId: host.createId(), profile: selected, messages: [{ role: 'user', content: '仅回复：连接成功' }], web: false });
        settingsDialog.querySelector('.ai-settings-status').textContent = result.text;
      } else {
        settingsDialog.close();
      }
    }
    settingsDialog.addEventListener('change', event => {
      if (event.target.id === 'aiSettingsProvider') {
        readFields();
        selected = event.target.value;
        renderSettings();
      }
    });
    settingsDialog.addEventListener('submit', event => {
      event.preventDefault();
      void performSave();
    });
    async function performSave(test = false, clear = false) {
      const controls = [...settingsDialog.querySelectorAll('button')];
      controls.forEach(control => control.disabled = true);
      const status = settingsDialog.querySelector('.ai-settings-status');
      status.textContent = test ? '正在测试…' : '正在保存…';
      try {
        await save(test, clear);
      } catch (error) {
        status.textContent = String(error);
      } finally {
        controls.forEach(control => control.disabled = false);
      }
    }
    settingsDialog.addEventListener('click', event => {
      const action = event.target.closest('[data-settings]')?.dataset.settings;
      if (action === 'close') {
        settingsDialog.close();
      } else if (action === 'test' || action === 'clear') {
        void performSave(action === 'test', action === 'clear');
      }
    });
    settingsDialog.addEventListener('keydown', event => event.stopPropagation());
    settingsDialog.addEventListener('close', () => settingsDialog.remove());
    document.body.append(settingsDialog);
    renderSettings();
    settingsDialog.showModal();
  }

  return {
    toggle() {
      if (open) {
        hide();
      } else {
        show();
      }
    },
    get opened() { return open; },
    ask(context) {
      show();
      conversation.context = context;
      render();
      panel.querySelector('#aiPrompt').focus();
      if (conversation.messages.length) {
        void enqueueSave(conversation).catch(() => {});
      }
    },
    async flush(stopGenerating = false) {
      if (stopGenerating && busy) {
        const job = busy;
        await stop();
        await job.done;
      }
      clearTimeout(draftTimer);
      rememberInput();
      if (conversation?.draft) {
        await enqueueSave(conversation);
      }
      for (const [id, snapshot] of unsavedConversations) {
        await enqueueSave(cache.get(id) || snapshot);
      }
      await saving;
    },
    async reload() {
      const loaded = store.aiLoad ? await store.aiLoad() : { config: null, conversations: [] };
      config = loaded.config || structuredClone(DEFAULT_AI_CONFIG);
      index = loaded.conversations;
      cache.clear();
      draftInputs.clear();
      conversation = null;
      if (open) {
        newConversation();
      }
    },
  };
}
