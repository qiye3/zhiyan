import { generationProgress } from './progress.js';
import { externalUrl } from '../editor/markdown.js';
import { buildRequest } from './context.js';
import { openWritePreview } from './write-preview.js';
import { createModelSelector } from './model-selector.js';
import { conversationModel, effortLabels } from './models.js';
import { createConversationHistory } from './history-view.js';
import { captureConversationView, conversationSummary, matchesConversation, matchingMessage, restoreConversationView } from './conversations.js';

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
  let configSaving = Promise.resolve();
  let viewTimer = null;
  let viewCaptureTimer = null;
  let conversationRequest = 0;
  const pendingViews = new Map();
  const deletedConversations = new Set();
  const unsavedConversations = new Map();
  let streamFrame = null;
  let lastPartialSave = 0;
  let draftTimer = null;
  let pickerIndex = 0;
  let clickedContext = null;
  const cache = new Map();
  const draftInputs = new Map();
  let settingsDialog = null;
  const history = createConversationHistory(panel, {
    escape: escapeHtml, icon, toast,
    entries: () => index,
    summary: id => conversationSummary(cache.get(id)),
    getNode: host.getNode,
    currentId: () => conversation?.id,
    generatingId: () => busy?.target.id,
    list: listConversations,
    open: (id, query) => loadConversation(id, { query }),
    rename: renameConversation,
    remove: deleteConversation,
  });

  const modelSelector = createModelSelector(panel, {
    escape: escapeHtml, icon, toast,
    config: () => config,
    conversation: () => conversation,
    available: () => !!store.aiListModels,
    async list(profile) {
      await configSaving;
      return store.aiListModels(profile);
    },
    change: changeModel,
    async addModel(model) {
      const selection = conversationModel(conversation, config);
      const profile = config.profiles[selection.provider];
      profile.models = [...new Set([...(profile.models || []), model])];
      await changeModel({ ...selection, model, effort: 'default' });
    },
    settings: openSettings,
  });

  async function changeModel(selection) {
    conversation.ai = { ...selection };
    config.active = selection.provider;
    const profile = config.profiles[selection.provider];
    profile.model = selection.model;
    profile.effort = selection.effort;
    if (!['codex','deepseek','openai'].includes(selection.provider)) {
      conversation.web = false;
    }
    const web = panel.querySelector('#aiWeb');
    if (web) {
      web.disabled = selection.provider === 'compatible';
      web.checked = conversation.web;
    }
    modelSelector.render();
    if (conversation.messages.length || conversation.draft || index.some(entry => entry.id === conversation.id)) {
      await enqueueSave(conversation, false);
    }
    await persistConfig();
  }

  function persistConfig(profile = config.active, secret = null) {
    const snapshot = structuredClone(config);
    configSaving = configSaving.catch(() => {}).then(() => store.aiSaveConfig?.(snapshot, profile, secret));
    return configSaving;
  }

  function rememberLastConversation(id) {
    config.lastConversationId = id;
    void persistConfig().catch(error => toast('会话状态未保存：' + String(error)));
  }

  async function listConversations(query) {
    await saving.catch(() => {});
    const found = store.aiListConversations ? await store.aiListConversations(query) : index;
    const results = new Map(found.filter(entry => !deletedConversations.has(entry.id)).map(entry => [entry.id, entry]));
    for (const target of cache.values()) {
      if (deletedConversations.has(target.id) || (!target.messages.length && !target.draft?.trim() && !index.some(entry => entry.id === target.id))) {
        continue;
      }
      const titles = [target.context?.title, ...conversationSummary(target).noteIds.map(id => host.getNode(id)?.title)].filter(Boolean);
      if (matchesConversation(target, query, titles)) {
        results.set(target.id, conversationSummary(target));
      } else {
        results.delete(target.id);
      }
    }
    if (!query.trim()) {
      index = [...results.values()];
    }
    return [...results.values()];
  }

  function rememberView() {
    const container = panel.querySelector('.ai-messages');
    if (!container?.dataset.rendered) {
      return;
    }
    if (deletedConversations.has(container.dataset.conversationId)) {
      return;
    }
    const target = cache.get(container.dataset.conversationId);
    target.view = captureConversationView(container);
    if (index.some(entry => entry.id === target.id)) {
      pendingViews.set(target.id, structuredClone(target.view));
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => { void saveViews().catch(() => {}); }, 300);
    }
  }

  async function saveViews() {
    clearTimeout(viewTimer);
    for (const [id, view] of [...pendingViews]) {
      if (deletedConversations.has(id)) {
        pendingViews.delete(id);
        continue;
      }
      saving = saving.catch(() => {}).then(() => store.aiSaveView?.(id, view));
      try {
        await saving;
        if (pendingViews.get(id) === view) {
          pendingViews.delete(id);
        }
      } catch (error) {
        toast('会话阅读位置未保存：' + String(error));
        throw error;
      }
    }
  }

  async function renameConversation(id, title) {
    const target = cache.get(id) || await store.aiReadConversation(id);
    target.title = title;
    target.customTitle = true;
    await enqueueSave(target, false);
    if (!historyVisible && conversation?.id === id) {
      render();
    }
  }

  async function deleteConversation(id) {
    if (busy?.target.id === id) {
      throw new Error('请先停止此会话的生成');
    }
    if (conversation?.id === id) {
      clearTimeout(draftTimer);
    }
    deletedConversations.add(id);
    await saving.catch(() => {});
    try {
      await store.aiDeleteConversation?.(id);
    } catch (error) {
      deletedConversations.delete(id);
      throw error;
    }
    index = index.filter(entry => entry.id !== id);
    cache.delete(id);
    draftInputs.delete(id);
    pendingViews.delete(id);
    unsavedConversations.delete(id);
    if (conversation?.id === id) {
      const keepHistory = historyVisible;
      conversation = null;
      if (index.length) {
        await loadConversation(index[0].id, { keepHistory });
      } else {
        newConversation();
        historyVisible = keepHistory;
        render();
      }
    }
  }

  function button(action, glyph, title) {
    return `<button class="icon-btn" data-ai="${action}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`;
  }

  function newConversation(context = null) {
    ++conversationRequest;
    rememberInput();
    rememberView();
    history.close();
    if (conversation?.draft) {
      void enqueueSave(conversation, false).catch(() => {});
    }
    conversation = {
      id: host.createId(), title: '新会话', updatedAt: new Date().toISOString(),
      messages: [], context, noteIds: [], library: false, web: false, fullPage: false,
      ai: { provider: config.active, model: config.profiles[config.active].model, effort: config.profiles[config.active].effort || 'default' },
    };
    cache.set(conversation.id, conversation);
    historyVisible = false;
    rememberLastConversation(conversation.id);
    render();
  }

  function enqueueSave(target, touchActivity = true) {
    if (deletedConversations.has(target.id)) {
      return Promise.resolve();
    }
    if (touchActivity) {
      target.updatedAt = new Date().toISOString();
    }
    const snapshot = structuredClone(target);
    unsavedConversations.set(target.id, snapshot);
    cache.set(target.id, target);
    index = [conversationSummary(target), ...index.filter(entry => entry.id !== target.id)];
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

  function composerSubmit() {
    const generatingHere = busy?.target.id === conversation.id;
    return generatingHere ? '<button type="button" class="ai-send ai-stop" data-ai="stop" aria-label="停止生成">■</button>' : `<button class="ai-send" type="submit" title="${busy ? '另一段会话正在生成' : '发送（⌘ / Ctrl + Enter）'}" aria-label="发送" ${busy ? 'disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>`;
  }

  function panelHeader() {
    return `<div class="ai-resizer" role="separator" tabindex="0" aria-label="调整 AI 面板宽度" aria-orientation="vertical"></div>
      <header class="ai-header"><span class="ai-mark">${icon('sparkles')}</span><h2 class="ai-conversation-title ai-main-title">${conversation && !historyVisible ? `<button data-ai="rename" title="${escapeHtml(conversation.title)}">${escapeHtml(conversation.title)}</button>` : '知研 AI'}</h2>${button('new','plus','新会话')}<button class="icon-btn" data-ai="history" title="会话记录" aria-label="会话记录" aria-pressed="${historyVisible}">${icon('clock')}</button>${button('settings','settings','连接设置')}${button('close','x','关闭 AI 面板')}</header>`;
  }

  function render() {
    rememberInput();
    rememberView();
    if (historyVisible) {
      panel.innerHTML = panelHeader() + history.markup();
      history.mounted();
      return;
    }
    if (!conversation) {
      panel.innerHTML = panelHeader() + '<div class="ai-history-empty" role="status">正在打开会话…</div>';
      return;
    }
    const selection = conversationModel(conversation, config);
    panel.innerHTML = `${panelHeader()}
      <div class="ai-messages-wrap"><div class="ai-messages" role="log" aria-label="AI 对话" data-conversation-id="${escapeHtml(conversation.id)}"></div><button class="ai-latest" data-ai="latest" hidden>${icon('down')}回到最新</button></div>
      <div class="ai-context"><div class="ai-context-chips"></div><div class="ai-context-controls"><button data-ai="attach">＋ 关联笔记</button><button data-ai="current">使用当前页${conversation.context ? ' / 选区' : ''}</button></div><label class="ai-full-page"><input id="aiFullPage" type="checkbox" ${conversation.fullPage ? 'checked' : ''}>附带当前页全文</label></div>
      <form class="ai-composer"><textarea id="aiPrompt" data-conversation-id="${escapeHtml(conversation.id)}" rows="3" placeholder="提问，或输入 @ 关联笔记…" aria-label="向 AI 提问"></textarea><div class="ai-note-picker" hidden></div><div class="ai-compose-tools"><label title="检索资料库与词典中的相关片段"><input id="aiLibrary" type="checkbox" ${conversation.library ? 'checked' : ''}>知识库</label><label title="Codex / DeepSeek / OpenAI 支持联网搜索"><input id="aiWeb" type="checkbox" ${conversation.web ? 'checked' : ''} ${['codex','deepseek','openai'].includes(selection.provider) ? '' : 'disabled'}>联网</label><span class="spacer"></span>${composerSubmit()}</div></form><div class="ai-model-controls" aria-label="模型与思考强度"></div>`;
    panel.querySelector('#aiPrompt').value = draftInputs.get(conversation.id) ?? conversation.draft ?? '';
    renderContext();
    renderMessages();
    modelSelector.render();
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

  function quoteMarkup(message) {
    const quote = message.quote;
    if (!quote) {
      return '';
    }
    return `<details class="ai-quote"><summary><span class="ai-quote-title">引用 · ${escapeHtml(quote.title)}</span><span class="ai-quote-excerpt">${escapeHtml(quote.text)}</span></summary><div class="doc ai-quote-body">${markdown(quote.text)}</div><button class="ai-quote-source" data-ai="quote-source" data-message="${escapeHtml(message.id)}">${escapeHtml(quote.scope)}${quote.sectionTitle ? ` · ${escapeHtml(quote.sectionTitle)}` : ''} ${icon('right')}</button></details>`;
  }

  function messageMarkup(message) {
    const pending = message.status === 'streaming';
    const sources = message.sources || [];
    const modelTitle = message.ai ? `${message.ai.model || '默认模型'} · ${effortLabels[message.ai.effort] || message.ai.effort}` : '';
    return `<article class="ai-message ai-${message.role}" data-message-id="${escapeHtml(message.id)}"><div class="ai-message-label" title="${escapeHtml(modelTitle)}">${message.role === 'user' ? '你' : '知研 AI'}${pending ? `<span class="ai-generating" role="status">${generationProgress(message)}</span>` : ''}</div>${quoteMarkup(message)}<div class="doc ai-message-body ${pending ? 'ai-streaming' : ''}">${pending || message.role === 'user' ? escapeHtml(message.content) : markdown(message.content)}</div>${message.error ? `<div class="ai-error" role="alert">${escapeHtml(message.error)}</div>` : ''}
    ${sources.length ? `<details class="ai-sources"><summary>来源 · ${sources.length}</summary>${sources.map((source, sourceIndex) => `<button data-ai="source" data-message="${escapeHtml(message.id)}" data-index="${sourceIndex}"><small>${source.kind === 'web' ? '网页' : '库内'}</small><span>${escapeHtml(source.title || source.url)}${source.scope ? ` · ${escapeHtml(source.scope)}` : ''}${source.detail ? `<em>${escapeHtml(source.detail)}</em>` : ''}</span>${icon('right')}</button>`).join('')}</details>` : ''}
    ${message.role === 'assistant' && message.content && !pending ? `<div class="ai-answer-actions"><button data-ai="copy" data-id="${escapeHtml(message.id)}">复制</button><button data-ai="preview" data-id="${escapeHtml(message.id)}">预览并写入</button></div>` : ''}</article>`;
  }

  function renderMessages(forceBottom = false) {
    const container = panel.querySelector('.ai-messages');
    if (!container || !conversation) {
      return;
    }
    let view = container.dataset.rendered ? captureConversationView(container) : conversation.view;
    if (forceBottom) {
      view = { ...view, following: true };
    }
    container.innerHTML = conversation.messages.map(messageMarkup).join('') || `<div class="ai-welcome"><span class="ai-welcome-icon">${icon('sparkles')}</span><h3>一起读懂，再向前一步</h3><p>选中文字后右键「问 AI」<br>或按 ⌘ / Ctrl + J</p><div class="ai-starters"><button data-ai="starter" data-prompt="解释这一节的核心概念，并举一个例子">解释这一节</button><button data-ai="starter" data-prompt="梳理这篇笔记的逻辑，指出值得继续研究的问题">梳理研究思路</button><button data-ai="starter" data-prompt="检查所选内容的表述和推导，给出改进版本">帮我改写</button></div></div>`;
    container.dataset.rendered = 'true';
    restoreConversationView(container, view);
    updateLatestButton();
  }

  function updateLatestButton() {
    const container = panel.querySelector('.ai-messages');
    const control = panel.querySelector('.ai-latest');
    if (container && control) {
      control.hidden = container.scrollHeight - container.scrollTop - container.clientHeight < 45;
    }
  }

  function updateStreamingMessage() {
    const container = panel.querySelector('.ai-messages');
    if (!busy || container?.dataset.conversationId !== busy.target.id) {
      return;
    }
    const follow = container.scrollHeight - container.scrollTop - container.clientHeight < 45;
    const message = container.querySelector(`[data-message-id="${CSS.escape(busy.answer.id)}"] .ai-message-body`);
    if (message.textContent !== busy.answer.content) {
      message.textContent = busy.answer.content;
    }
    const progress = message.closest('.ai-message').querySelector('.ai-generating');
    progress.textContent = generationProgress(busy.answer);
    if (follow) {
      container.scrollTop = container.scrollHeight;
    }
    updateLatestButton();
  }

  function finishVisibleAnswer(id, answer) {
    const container = panel.querySelector('.ai-messages');
    if (!container) {
      return;
    }
    const view = captureConversationView(container);
    if (container.dataset.conversationId === id) {
      const message = container.querySelector(`[data-message-id="${CSS.escape(answer.id)}"]`);
      message.outerHTML = messageMarkup(answer);
      restoreConversationView(container, view);
    }
    panel.querySelector('.ai-compose-tools > button:last-child').outerHTML = composerSubmit();
    updateLatestButton();
    rememberView();
  }

  async function send(prompt) {
    if (busy || !prompt.trim()) {
      return;
    }
    if (!store.aiGenerate) {
      toast('请在桌面应用中使用 AI 连接');
      return;
    }
    const selection = conversationModel(conversation, config);
    const historyLimit = selection.provider === 'codex' ? null : 16;
    const request = buildRequest(conversation, host.pages(), prompt.trim(), historyLimit,
      conversation.library ? host.searchOptions(conversation.context?.id) : undefined);
    const previous = conversation.messages.at(-1);
    const parentMessageId = previous?.role === 'assistant' && previous.status === 'complete' ? previous.id : null;
    const target = conversation;
    if (!target.messages.length && !target.customTitle) {
      target.title = prompt.trim().replace(/\s+/g, ' ').slice(0, 36);
    }
    const answer = { id: host.createId(), role: 'assistant', content: '', status: 'streaming', startedAt: Date.now(), phase: 'connecting', sources: request.sources, ai: { ...selection } };
    target.messages.push({ id: host.createId(), role: 'user', content: prompt.trim(), status: 'complete', quote: request.quote }, answer);
    clearTimeout(draftTimer);
    target.draft = '';
    draftInputs.set(target.id, '');
    panel.querySelector('#aiPrompt').value = '';
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    const job = { id: host.createId(), target, answer, profile: selection.provider, model: selection.model, effort: selection.effort, web: target.web, cancelled: false, started: false, done, finish };
    busy = job;
    const progressTimer = setInterval(updateStreamingMessage, 1000);
    render();
    renderMessages(true);
    try {
      await enqueueSave(target);
      await persistConfig(job.profile);
      if (job.cancelled) {
        return;
      }
      job.started = true;
      const result = await store.aiGenerate({
        requestId: job.id,
        conversationId: target.id,
        parentMessageId,
        responseId: answer.id,
        profile: job.profile,
        model: job.model,
        effort: job.effort === 'default' ? null : job.effort,
        messages: request.messages,
        web: job.web,
      });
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
      clearInterval(progressTimer);
      if (job.cancelled) {
        answer.status = 'stopped';
        answer.error = '已停止生成';
      }
      busy = null;
      await enqueueSave(target).catch(() => {});
      if (historyVisible) {
        await history.refresh();
      } else {
        finishVisibleAnswer(target.id, answer);
      }
      job.finish();
    }
  }

  await store.onAiStream?.(event => {
    if (!busy || event.requestId !== busy.id || busy.cancelled) {
      return;
    }
    if (typeof event.text === 'string') {
      busy.answer.content = event.text;
    } else if (event.delta) {
      busy.answer.content += event.delta;
    }
    if (event.delta || event.text) {
      busy.answer.phase = 'generating';
    }
    if (event.phase) {
      busy.answer.phase = event.phase;
    }
    if (!streamFrame) {
      streamFrame = setTimeout(() => {
        streamFrame = null;
        updateStreamingMessage();
      }, 100);
    }
    if (Date.now() - lastPartialSave > 2000) {
      lastPartialSave = Date.now();
      void enqueueSave(busy.target).catch(() => {});
    }
  });

  async function show() {
    open = true;
    panel.hidden = false;
    app.classList.add('ai-open');
    app.style.setProperty('--ai-width', `${config.width}px`);
    if (!conversation) {
      render();
      const last = index.find(entry => entry.id === config.lastConversationId) || index[0];
      if (last) {
        await loadConversation(last.id);
      } else {
        newConversation(host.capture());
      }
    }
    document.querySelector('[data-action="toggleAi"]')?.setAttribute('aria-pressed', 'true');
  }

  function hide() {
    rememberInput();
    rememberView();
    history.close();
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

  async function loadConversation(id, options = {}) {
    const version = ++conversationRequest;
    rememberInput();
    rememberView();
    const target = cache.get(id) || await store.aiReadConversation(id);
    if (version !== conversationRequest || deletedConversations.has(id)) {
      return;
    }
    rememberInput();
    rememberView();
    const migratedModel = !target.ai;
    target.ai = conversationModel(target, config);
    conversation = target;
    cache.set(id, target);
    if (migratedModel) {
      void enqueueSave(target, false).catch(() => {});
    }
    for (const message of target.messages) {
      if (message.status === 'streaming' && busy?.target.id !== id) {
        message.status = 'stopped';
        message.error = '上次生成被中断';
      }
    }
    historyVisible = options.keepHistory === true;
    history.close();
    rememberLastConversation(id);
    render();
    const match = options.query && matchingMessage(target, options.query);
    if (match && !historyVisible) {
      const message = panel.querySelector(`[data-message-id="${CSS.escape(match)}"]`);
      message.querySelector('.ai-quote')?.setAttribute('open', '');
      message.scrollIntoView({ block: 'start' });
      message.classList.add('ai-history-match');
      setTimeout(() => message.classList.remove('ai-history-match'), 1600);
      rememberView();
      updateLatestButton();
    }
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
        history.close();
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
      case 'rename':
        history.rename(conversation.id);
        break;
      case 'return':
        historyVisible = false;
        history.close();
        await show();
        render();
        break;
      case 'latest':
        panel.querySelector('.ai-messages').scrollTop = panel.querySelector('.ai-messages').scrollHeight;
        rememberView();
        updateLatestButton();
        break;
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
      case 'quote-source': {
        const quote = conversation.messages.find(message => message.id === control.dataset.message).quote;
        await host.openPage(quote.pageId, quote.text.slice(0, 70));
        break;
      }
      case 'source': {
        const message = conversation.messages.find(message => message.id === control.dataset.message);
        const source = message.sources[Number(control.dataset.index)];
        if (source.kind === 'web') {
          await store.openExternal(source.url);
        } else {
          await host.openPage(source.id, source.query, source.position);
        }
        break;
      }
    }
    if (conversation.messages.length && ['current','detach-context','detach','attach-note'].includes(action)) {
      await enqueueSave(conversation, false);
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
        void enqueueSave(conversation, false).catch(() => {});
      }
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
      const picker = panel.querySelector('.ai-note-picker');
      if (picker && !picker.hidden) {
        picker.hidden = true;
      } else if (historyVisible) {
        historyVisible = false;
        history.close();
        render();
      }
      event.stopPropagation();
    }
  });

  panel.addEventListener('scroll', event => {
    if (event.target.classList.contains('ai-messages')) {
      clearTimeout(viewCaptureTimer);
      viewCaptureTimer = setTimeout(rememberView, 150);
      updateLatestButton();
    }
  }, { capture: true, passive: true });
  panel.addEventListener('toggle', event => {
    if (event.target.matches('.ai-sources, .ai-quote')) {
      rememberView();
    }
  }, true);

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
      void persistConfig().catch(error => toast(String(error)));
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
    let selected = conversation ? conversationModel(conversation, config).provider : draft.active;
    function renderSettings() {
      const profile = draft.profiles[selected];
      settingsDialog.innerHTML = `<form><header><h2>AI 连接</h2><button type="button" class="icon-btn" data-settings="close" aria-label="关闭">${icon('x')}</button></header><label>服务<select id="aiSettingsProvider">${Object.entries(draft.profiles).map(([id, entry]) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`).join('')}</select></label>
      ${selected === 'codex' ? `<p class="ai-settings-hint">使用本机 Codex 已登录的账号。首次使用请先在终端运行 <code>codex login</code>。</p><label>Codex 可执行文件<input class="input" id="aiPath" placeholder="默认：~/.local/bin/codex" value="${escapeHtml(profile.path)}"></label>` : `<label>API 基础地址<input class="input" id="aiEndpoint" placeholder="https://…/v1" value="${escapeHtml(profile.endpoint)}" required></label><label>API 密钥<input class="input" id="aiSecret" type="password" autocomplete="new-password" placeholder="留空保留已保存的密钥"></label><p class="ai-settings-hint">密钥保存在本机 macOS 钥匙串中。</p>`}
      <label>模型名称<input class="input" id="aiModel" placeholder="${selected === 'codex' ? '留空使用 Codex 默认模型' : '填写服务支持的模型 ID'}" value="${escapeHtml(profile.model)}" ${selected === 'codex' ? '' : 'required'}></label>${selected === 'compatible' ? `<label class="ai-standard-reasoning"><input id="aiStandardReasoning" type="checkbox" ${profile.reasoning ? 'checked' : ''}>服务支持标准思考强度参数</label>` : ''}<p class="ai-settings-hint">${selected === 'openai' ? '使用 Responses API，可启用联网搜索。' : selected === 'codex' ? '可启用联网搜索；回答生成期间可随时停止。' : selected === 'deepseek' ? '使用官方 Chat Completions API，支持联网搜索和网页引用。' : '使用 Chat Completions API；联网研究可切换至其他连接。'}</p><div class="ai-settings-status" role="status"></div><footer><button type="button" class="btn" data-settings="test">测试连接</button>${selected === 'codex' ? '' : '<button type="button" class="btn danger" data-settings="clear">删除密钥</button>'}<span class="spacer"></span><button type="submit" class="btn primary">保存</button></footer></form>`;
    }
    function readFields() {
      const profile = draft.profiles[selected];
      profile.model = settingsDialog.querySelector('#aiModel').value.trim();
      if (selected === 'codex') {
        profile.path = settingsDialog.querySelector('#aiPath').value.trim();
      } else {
        profile.endpoint = settingsDialog.querySelector('#aiEndpoint').value.trim();
      }
      if (selected === 'compatible') {
        profile.reasoning = settingsDialog.querySelector('#aiStandardReasoning').checked;
      }
      draft.active = selected;
    }
    async function save(test = false, clear = false) {
      if (!store.aiSaveConfig) {
        throw new Error('请在桌面应用中配置连接');
      }
      readFields();
      const secret = clear ? '' : settingsDialog.querySelector('#aiSecret')?.value || null;
      config = { ...config, active: selected, profiles: structuredClone(draft.profiles) };
      await persistConfig(selected, secret);
      if (conversation) {
        conversation.ai = { provider: selected, model: config.profiles[selected].model, effort: config.profiles[selected].effort || 'default' };
        if (conversation.messages.length || conversation.draft) {
          await enqueueSave(conversation, false);
        }
      }
      void modelSelector.refresh(selected, true);
      if (conversation && !['codex','deepseek','openai'].includes(selected)) {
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
        void show().catch(error => toast(String(error)));
      }
    },
    get opened() { return open; },
    ask(context) {
      void (async () => {
        await show();
        historyVisible = false;
        history.close();
        conversation.context = context;
        render();
        panel.querySelector('#aiPrompt').focus();
        if (conversation.messages.length) {
          await enqueueSave(conversation, false);
        }
      })().catch(error => toast(String(error)));
    },
    async flush(stopGenerating = false) {
      if (stopGenerating && busy) {
        const job = busy;
        await stop();
        await job.done;
      }
      clearTimeout(draftTimer);
      clearTimeout(viewCaptureTimer);
      rememberInput();
      rememberView();
      if (conversation?.draft) {
        await enqueueSave(conversation, false);
      }
      for (const [id, snapshot] of unsavedConversations) {
        await enqueueSave(cache.get(id) || snapshot);
      }
      await saveViews();
      await saving;
      await configSaving;
    },
    async reload() {
      const loaded = store.aiLoad ? await store.aiLoad() : { config: null, conversations: [] };
      config = loaded.config || structuredClone(DEFAULT_AI_CONFIG);
      index = loaded.conversations;
      panel.innerHTML = '';
      cache.clear();
      draftInputs.clear();
      pendingViews.clear();
      deletedConversations.clear();
      conversation = null;
      if (open) {
        historyVisible = false;
        await show();
      }
    },
  };
}
