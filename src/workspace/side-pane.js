import { mountMarkdownEditor } from '../editor/markdown-editor.js';
import { formattingToolbar } from '../editor/toolbar.js';

export function restoreSidePane(saved, nodes) {
  if (!nodes[saved?.id] || nodes[saved.id].deleted) {
    return null;
  }
  return {
    id: saved.id,
    editing: saved.editing === true,
    mode: saved.mode === 'source' ? 'source' : 'live',
    columns: saved.columns === true,
    width: Number.isFinite(saved.width) ? Math.max(25, Math.min(70, saved.width)) : 50,
    scroll: Number.isFinite(saved.scroll) ? Math.max(0, saved.scroll) : 0,
    checkpointCreated: saved.checkpointCreated === true,
  };
}

/** 右栏只管理自己的正文和编辑器；两栏写入共用工作区保存队列。 */
export function createSidePane(elements, options) {
  const { pane, divider, workspace } = elements;
  const { escape: escapeHtml, iconButton, button } = options;
  let location = options.initial;
  let draft = location ? options.getNode(location.id).body : '';
  let editor = null;
  let renderedId = null;
  let renderedBody = null;

  function session() {
    if (!location) {
      return null;
    }
    return { ...location, scroll: pane.scrollTop };
  }

  function readingBody() {
    const node = options.getNode(location.id);
    return `<article class="doc side-document ${location.columns ? 'book-columns' : ''}">${options.markdown(node.body, true)}</article>`;
  }

  function toolbar(node) {
    let tools;
    if (location.editing) {
      tools = formattingToolbar(iconButton, true) + `<div class="seg editor-modes" role="group" aria-label="右栏编辑模式">
          ${['live', 'source'].map(mode => `<button data-action="side:mode:${mode}" aria-pressed="${location.mode === mode}" class="${location.mode === mode ? 'active' : ''}">${mode === 'live' ? '实时' : '源码'}</button>`).join('')}
        </div>${iconButton('save', 'side:save', '保存右栏（⌘S）')}${iconButton('book', 'side:read', '右栏阅读模式')}`;
    } else {
      tools = `${iconButton('columns', 'side:columns', '正文双栏排版', `aria-pressed="${location.columns}"`)}${iconButton('edit', 'side:edit', '编辑右栏')}`;
    }
    return `<header class="side-toolbar" role="toolbar" aria-label="右栏工具">
      <button class="side-title" data-action="side:choose" title="选择右栏文档">${escapeHtml(node.title)}</button>
      <span class="editor-save-status side-save-status" aria-live="polite"></span><span class="spacer"></span>${tools}${iconButton('x', 'side:close', '关闭右栏')}
    </header>`;
  }

  function destroyEditor() {
    editor?.destroy();
    editor = null;
  }

  function render() {
    const node = location && options.getNode(location.id);
    if (!node || node.deleted) {
      destroyEditor();
      location = null;
      pane.replaceChildren();
      pane.hidden = true;
      divider.hidden = true;
      workspace.classList.remove('has-side-pane');
      renderedId = null;
      renderedBody = null;
      draft = '';
      return;
    }
    pane.classList.toggle('is-editing', location.editing);
    pane.hidden = false;
    divider.hidden = false;
    workspace.classList.add('has-side-pane');
    workspace.style.setProperty('--side-pane-width', location.width + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(location.width)));
    if (renderedId === node.id && location.editing && editor) {
      pane.querySelector('.side-title').textContent = node.title;
      return;
    }
    if (renderedId === node.id && !location.editing && renderedBody === node.body) {
      pane.querySelector('.side-title').textContent = node.title;
      return;
    }
    const scroll = renderedId === node.id ? pane.scrollTop : location.scroll;
    destroyEditor();
    pane.innerHTML = toolbar(node) + (location.editing ? '<div class="markdown-editor side-editor"></div>' : readingBody());
    renderedId = node.id;
    renderedBody = node.body;
    if (location.editing) {
      editor = mountMarkdownEditor(pane.querySelector('.side-editor'), {
        markdown: draft,
        mode: location.mode,
        resolveLink: options.resolveLink,
        getFormulaSnippets: options.getFormulaSnippets,
        getLinkNodes: options.getLinkNodes,
        saveImage: options.saveImage,
        onEditorError: options.onEditorError,
        openFlowchart: options.openFlowchart,
        onOpenLink(id, section) {
          options.open(id, section).catch(options.onError);
        },
        onChange(markdown) {
          draft = markdown;
          options.onChange();
        },
      });
    }
    pane.scrollTop = scroll;
  }

  async function open(id) {
    await options.flush();
    await options.hydrate(id);
    const previous = location?.id;
    location = {
      id,
      mode: 'live',
      editing: false,
      columns: false,
      width: location?.width || 50,
      scroll: 0,
      checkpointCreated: false,
    };
    draft = options.getNode(id).body;
    renderedId = null;
    render();
    if (previous && previous !== id) {
      options.release(previous);
    }
    options.onSessionChange();
  }

  async function close() {
    await options.flush();
    const previous = location?.id;
    location = null;
    render();
    if (previous) {
      options.release(previous);
    }
    options.onSessionChange();
  }

  async function action(command) {
    const [kind, argument] = command.split(':');
    if (kind === 'choose') {
      options.choose();
      return;
    }
    if (kind === 'close') {
      await close();
      return;
    }
    if (!location) {
      return;
    }
    if (kind === 'edit') {
      if (!options.canEdit(location.id)) {
        return;
      }
      location.editing = true;
      draft = options.getNode(location.id).body;
      render();
      editor.focus();
    } else if (kind === 'read') {
      await options.flush();
      location.editing = false;
      location.checkpointCreated = false;
      renderedBody = null;
      render();
    } else if (kind === 'save') {
      await options.flush();
      location.checkpointCreated = false;
    } else if (kind === 'mode' && editor) {
      location.mode = argument;
      editor.setMode(argument);
      pane.querySelectorAll('[data-action^="side:mode:"]').forEach(control => {
        const active = control.dataset.action === 'side:mode:' + argument;
        control.classList.toggle('active', active);
        control.setAttribute('aria-pressed', String(active));
      });
    } else if (kind === 'columns') {
      location.columns = !location.columns;
      pane.querySelector('.side-document').classList.toggle('book-columns', location.columns);
      pane.querySelector('[data-action="side:columns"]').setAttribute('aria-pressed', String(location.columns));
    } else if (kind === 'image' && editor) {
      editor.chooseImage();
    } else if (kind === 'flowchart' && editor) {
      await editor.editFlowchart();
    } else if (kind === 'math' && editor) {
      editor.insertMath(argument === 'inline');
    } else if (kind === 'link' && editor) {
      editor.insertLink();
    } else if (kind === 'table' && editor) {
      editor.insertTable();
    } else if (kind === 'undo' && editor) {
      editor.undo();
    } else if (kind === 'redo' && editor) {
      editor.redo();
    } else if (kind === 'heading' && editor) {
      editor.toggleHeading();
    } else if (editor && ['bold', 'italic', 'highlight'].includes(kind)) {
      editor.wrapSelection({ bold: '**', italic: '*', highlight: '==' }[kind]);
    }
    pane.querySelector('.format-menu')?.removeAttribute('open');
    options.onSessionChange();
  }

  function setWidth(width) {
    location.width = Math.max(25, Math.min(70, width));
    workspace.style.setProperty('--side-pane-width', location.width + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(location.width)));
  }

  divider.addEventListener('pointerdown', event => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    divider.setPointerCapture(event.pointerId);
    workspace.classList.add('resizing');
  });
  divider.addEventListener('pointermove', event => {
    if (!divider.hasPointerCapture(event.pointerId)) {
      return;
    }
    const bounds = workspace.getBoundingClientRect();
    setWidth((bounds.right - event.clientX) / bounds.width * 100);
  });
  for (const eventName of ['pointerup', 'pointercancel']) {
    divider.addEventListener(eventName, event => {
      if (!divider.hasPointerCapture(event.pointerId)) {
        return;
      }
      divider.releasePointerCapture(event.pointerId);
      workspace.classList.remove('resizing');
      options.onSessionChange();
    });
  }
  divider.addEventListener('dblclick', () => {
    setWidth(50);
    options.onSessionChange();
  });
  divider.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    event.preventDefault();
    setWidth(location.width + (event.key === 'ArrowLeft' ? 5 : -5));
    options.onSessionChange();
  });
  pane.addEventListener('scroll', () => {
    if (location) {
      options.onSessionChange();
    }
  }, { passive: true });
  pane.addEventListener('click', event => {
    const link = event.target.closest('[data-action^="go:"]');
    if (link) {
      event.preventDefault();
      event.stopPropagation();
      options.open(link.dataset.action.slice(3), link.dataset.knowledgeSection).catch(options.onError);
    }
  });

  return {
    render,
    session,
    open,
    close,
    action,
    getSelection: () => editor?.getSelection(),
    revealPosition: position => editor?.revealPosition(position),
    replaceRange: (from, to, text) => editor?.replaceRange(from, to, text),
    get body() {
      return location?.editing ? draft : options.getNode(location?.id)?.body;
    },
    flushImages: () => editor?.flushImages(),
    async editFlowchart(position) {
      if (!location?.editing) {
        await action('edit');
      }
      await editor?.editFlowchart(position);
    },
    focus: () => editor?.focus(),
    clipboard: command => editor?.clipboard(command),
    get id() {
      return location?.id || null;
    },
    get editingId() {
      return location?.editing ? location.id : null;
    },
    get dirty() {
      return location?.editing && draft !== options.getNode(location.id).body;
    },
    commitDraft() {
      if (!location?.editing || draft === options.getNode(location.id).body) {
        return null;
      }
      const node = options.getNode(location.id);
      if (!location.checkpointCreated) {
        options.snapshot(node, '正文编辑前');
        location.checkpointCreated = true;
      }
      node.body = draft;
      if (node.status === '待研究' && node.body.trim()) {
        node.status = '初步研究';
      }
      return node.id;
    },
  };
}
