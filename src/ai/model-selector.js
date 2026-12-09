import { conversationModel, effortLabels, modelChoices, supportedEfforts } from './models.js';

export function createModelSelector(panel, options) {
  const { escape: escapeHtml, icon, toast } = options;
  const catalogs = new Map();
  let requestVersion = 0;

  function stateFor(provider) {
    return catalogs.get(provider) || { models: [], loading: false, loaded: false, error: '' };
  }

  function render() {
    const container = panel.querySelector('.ai-model-controls');
    const conversation = options.conversation();
    if (!container || !conversation) {
      return;
    }
    const config = options.config();
    const selection = conversationModel(conversation, config);
    const profile = config.profiles[selection.provider];
    const state = stateFor(selection.provider);
    const choices = modelChoices(selection.provider, profile, state.models);
    if (selection.model && !choices.some(model => model.id === selection.model)) {
      choices.push({ id: selection.model, name: selection.model, efforts: [] });
    }
    const metadata = selection.model ? choices.find(model => model.id === selection.model) : choices.find(model => model.isDefault);
    const efforts = supportedEfforts(selection.provider, selection.model || metadata?.id || '', metadata, profile);
    // 目录尚在读取时保留已保存的选择，避免打开会话就丢失强度。
    if ((!state.loaded || state.error) && selection.effort !== 'default' && !efforts.includes(selection.effort)) {
      efforts.push(selection.effort);
    }
    if (state.loaded && !state.error && selection.effort !== 'default' && !efforts.includes(selection.effort)) {
      void options.change({ ...selection, effort: 'default' }).then(render).catch(error => toast(String(error)));
      return;
    }
    const defaultLabel = metadata?.isDefault ? `默认 · ${metadata.name}` : '本机默认模型';
    container.innerHTML = `<select id="aiProvider" aria-label="AI 服务" title="AI 服务">${Object.entries(config.profiles).map(([id, entry]) => `<option value="${id}" ${id === selection.provider ? 'selected' : ''}>${escapeHtml(id === 'codex' ? 'Codex' : entry.name)}</option>`).join('')}</select>
      <select id="aiModelSelection" aria-label="模型" title="${escapeHtml(state.error || selection.model || defaultLabel)}">
        ${selection.provider === 'codex' ? `<option value="" ${!selection.model ? 'selected' : ''}>${escapeHtml(defaultLabel)}</option>` : !selection.model ? '<option value="" selected disabled>选择模型</option>' : ''}
        ${choices.map(model => `<option value="${escapeHtml(model.id)}" ${selection.model === model.id ? 'selected' : ''}>${escapeHtml(model.name)}</option>`).join('')}
        <optgroup label="模型管理"><option value="__custom__">添加模型…</option><option value="__refresh__" ${state.loading ? 'disabled' : ''}>${state.loading ? '正在获取模型…' : state.error ? '重试获取模型列表' : '刷新模型列表'}</option><option value="__settings__">连接设置…</option></optgroup>
      </select>
      <label class="ai-effort-control" title="${efforts.length ? '思考强度' : '使用模型默认强度'}">${icon('bulb')}<select id="aiReasoningEffort" aria-label="思考强度" ${efforts.length ? '' : 'disabled'}><option value="default" ${selection.effort === 'default' ? 'selected' : ''}>默认</option>${efforts.map(effort => `<option value="${escapeHtml(effort)}" ${selection.effort === effort ? 'selected' : ''}>${escapeHtml(effortLabels[effort] || effort)}</option>`).join('')}</select></label>`;
    if (!state.loaded && !state.loading && options.available()) {
      void refresh(selection.provider);
    }
  }

  async function refresh(provider, force = false) {
    const previous = stateFor(provider);
    if ((previous.loading && !force) || (previous.loaded && !force)) {
      return;
    }
    const version = ++requestVersion;
    const state = { ...previous, loading: true, loaded: false, version, error: '' };
    catalogs.set(provider, state);
    render();
    try {
      const models = await options.list(provider);
      if (stateFor(provider).version !== version) {
        return;
      }
      state.models = models;
      state.error = '';
    } catch (error) {
      state.error = String(error);
    } finally {
      if (stateFor(provider).version === version) {
        state.loading = false;
        state.loaded = true;
        render();
      }
    }
  }

  function addModelDialog() {
    const dialog = document.createElement('dialog');
    dialog.className = 'ai-dialog ai-model-dialog';
    dialog.innerHTML = `<form><header><h2>添加模型</h2><button type="button" class="icon-btn" data-model-close aria-label="关闭">${icon('x')}</button></header><label>模型 ID<input class="input" id="aiCustomModel" placeholder="填写服务提供的模型名称" required autocomplete="off"></label><p class="ai-model-dialog-error" role="alert"></p><footer><span class="spacer"></span><button type="button" class="btn" data-model-close>取消</button><button type="submit" class="btn primary">使用模型</button></footer></form>`;
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-model-close]')) {
        dialog.close();
      }
    });
    dialog.addEventListener('submit', async event => {
      event.preventDefault();
      const model = dialog.querySelector('#aiCustomModel').value.trim();
      if (!model) {
        return;
      }
      const control = dialog.querySelector('[type="submit"]');
      control.disabled = true;
      try {
        await options.addModel(model);
        dialog.close();
        render();
      } catch (error) {
        dialog.querySelector('.ai-model-dialog-error').textContent = String(error);
      } finally {
        control.disabled = false;
      }
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  panel.addEventListener('change', event => {
    if (!['aiProvider', 'aiModelSelection', 'aiReasoningEffort'].includes(event.target.id)) {
      return;
    }
    const selection = conversationModel(options.conversation(), options.config());
    const value = event.target.value;
    if (event.target.id === 'aiProvider') {
      const profile = options.config().profiles[value];
      void options.change({ provider: value, model: profile.model, effort: profile.effort || 'default' }).then(render).catch(error => toast(String(error)));
    } else if (event.target.id === 'aiModelSelection') {
      if (value === '__refresh__') {
        render();
        void refresh(selection.provider, true);
      } else if (value === '__custom__') {
        render();
        addModelDialog();
      } else if (value === '__settings__') {
        render();
        options.settings();
      } else {
        void options.change({ ...selection, model: value, effort: 'default' }).then(render).catch(error => toast(String(error)));
      }
    } else if (event.target.id === 'aiReasoningEffort') {
      void options.change({ ...selection, effort: value }).catch(error => toast(String(error)));
    }
  });

  return { render, refresh };
}
