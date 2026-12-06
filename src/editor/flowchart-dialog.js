import { initialFlowchart, renderFlowchart, validateFlowchart } from './flowchart.js';
import { arrangeNodes, graphBounds, nodeSize, portPoint, snapConnection } from './flowchart-geometry.js';
import { flowchartPropertiesMarkup, syncFlowchartProperties, propertyInputValue } from './flowchart-properties.js';

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

export function openFlowchartDialog({ modal, root, iconButton, button, graph, onSave, close }) {
  let draft = structuredClone(graph || initialFlowchart());
  let selectedNodes = new Set(draft.nodes.slice(0, 1).map(node => node.id));
  let selectedEdge = null;
  let gesture = null;
  let propertySession = null;
  let sequence = 0;
  let spacePressed = false;
  let panMode = false;
  const view = { x: 0, y: 0, scale: 1 };
  const undo = [];
  const redo = [];

  const toolbar = `<div class="flow-toolbar"><div class="flow-tool-group">${button('步骤', 'flow:add:process', 'plus')}${button('判断', 'flow:add:decision', 'plus')}${button('开始 / 结束', 'flow:add:terminal', 'plus')}</div><div class="flow-tool-group">${iconButton('undo', 'flow:undo', '撤销')}${iconButton('redo', 'flow:redo', '重做')}${iconButton('trash', 'flow:delete', '删除选中项')}</div><span class="spacer"></span><div class="flow-tool-group"><button class="icon-btn flow-pan-toggle" data-action="flow:pan" title="平移画布（空格 + 拖动）" aria-label="平移画布" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v5c0 5-3 7-6 7h-2c-2 0-3-1-4-3l-4-6a1.5 1.5 0 0 1 2-2z"/></svg></button><button class="icon-btn" data-action="flow:zoomOut" aria-label="缩小画布" title="缩小">−</button><button class="plain flow-zoom-value" data-action="flow:actual" title="原始大小">100%</button><button class="icon-btn" data-action="flow:zoomIn" aria-label="放大画布" title="放大">+</button><button class="btn" data-action="flow:fit">适应画布</button></div></div>`;
  modal('编辑流程图', `${toolbar}<div class="flow-layout"><div class="flow-canvas" tabindex="0" aria-label="流程图画布"></div><aside class="flow-properties">${flowchartPropertiesMarkup()}</aside></div><div class="flow-canvas-footer"><span>拖动连接点连线 · Shift 多选 · 空白处框选</span><span>空格拖动画布 · 滚轮平移 · ⌘/Ctrl + 滚轮缩放</span></div>`, button('取消', 'flow:cancel') + button(graph ? '保存图形' : '插入文档', 'flow:save', 'check', 'btn primary'), '.flow-canvas');
  const dialog = root.querySelector('.modal');
  dialog.classList.add('flowchart-modal');
  const canvas = dialog.querySelector('.flow-canvas');
  const properties = dialog.querySelector('.flow-properties');

  function selectedItems() {
    return draft.nodes.filter(node => selectedNodes.has(node.id));
  }

  function remember(baseline = draft) {
    undo.push(structuredClone(baseline));
    // 一次弹窗只保留最近的操作，避免长时间编辑累积整个图形快照。
    if (undo.length > 100) {
      undo.shift();
    }
    redo.length = 0;
  }

  function clearSelection() {
    selectedNodes = new Set();
    selectedEdge = null;
    propertySession = null;
  }

  function renderCanvas() {
    const viewport = { x: view.x, y: view.y, width: canvas.clientWidth / view.scale, height: canvas.clientHeight / view.scale };
    canvas.innerHTML = renderFlowchart(draft, true, {
      viewport, selectedNodes, selectedEdge,
      connection: gesture?.kind === 'connect' ? gesture : null,
      marquee: gesture?.kind === 'marquee' ? gesture.bounds : null,
    });
    canvas.classList.toggle('is-panning', panMode || spacePressed || gesture?.kind === 'pan');
    canvas.style.setProperty('--flow-grid-size', `${20 * view.scale}px`);
    canvas.style.backgroundPosition = `${-view.x * view.scale}px ${-view.y * view.scale}px`;
  }

  function render() {
    renderCanvas();
    syncFlowchartProperties(properties, selectedItems(), draft.edges.find(edge => edge.id === selectedEdge));
    dialog.querySelector('[data-action="flow:undo"]').disabled = !undo.length;
    dialog.querySelector('[data-action="flow:redo"]').disabled = !redo.length;
    dialog.querySelector('[data-action="flow:delete"]').disabled = !selectedNodes.size && !selectedEdge;
    dialog.querySelector('[data-action="flow:pan"]').setAttribute('aria-pressed', String(panMode));
    dialog.querySelector('.flow-zoom-value').textContent = `${Math.round(view.scale * 100)}%`;
  }

  function fitCanvas() {
    const bounds = graphBounds(draft, 64);
    view.scale = clamp(Math.min(canvas.clientWidth / bounds.width, canvas.clientHeight / bounds.height), .2, 1.25);
    view.x = bounds.x + bounds.width / 2 - canvas.clientWidth / view.scale / 2;
    view.y = bounds.y + bounds.height / 2 - canvas.clientHeight / view.scale / 2;
  }

  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: view.x + (event.clientX - bounds.left) / view.scale, y: view.y + (event.clientY - bounds.top) / view.scale };
  }

  function zoom(scale, anchor = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }) {
    const next = clamp(scale, .2, 3);
    view.x += anchor.x / view.scale - anchor.x / next;
    view.y += anchor.y / view.scale - anchor.y / next;
    view.scale = next;
    render();
  }

  function newId(prefix) {
    let identifier;
    do {
      identifier = prefix + '_' + ++sequence;
    } while ([...draft.nodes, ...draft.edges].some(item => item.id === identifier));
    return identifier;
  }

  function beginGesture(event) {
    const nodeElement = event.target.closest('[data-flow-node]');
    const edgeElement = event.target.closest('[data-flow-edge]');
    const port = event.target.closest('[data-flow-port]');
    const nodeId = nodeElement?.dataset.flowNode;
    const origin = point(event);
    const baseline = structuredClone(draft);
    const common = { pointerId: event.pointerId, origin, baseline };
    propertySession = null;
    if (event.button === 1 || spacePressed || panMode) {
      gesture = { ...common, kind: 'pan', clientX: event.clientX, clientY: event.clientY, viewX: view.x, viewY: view.y };
    } else if (port) {
      const node = draft.nodes.find(item => item.id === nodeId);
      gesture = { ...common, kind: 'connect', from: nodeId, fromPort: port.dataset.flowPort, start: portPoint(node, port.dataset.flowPort), location: origin, target: null };
    } else if (nodeId) {
      selectedEdge = null;
      if (event.shiftKey && selectedNodes.has(nodeId)) {
        selectedNodes.delete(nodeId);
      } else {
        if (!selectedNodes.has(nodeId)) {
          selectedNodes = event.shiftKey ? new Set([...selectedNodes, nodeId]) : new Set([nodeId]);
        }
        const resizing = Boolean(event.target.closest('[data-flow-resize]'));
        gesture = { ...common, kind: resizing ? 'resize' : 'move', nodeId };
      }
    } else if (edgeElement) {
      clearSelection();
      selectedEdge = edgeElement.dataset.flowEdge;
    } else {
      const previousSelection = event.shiftKey ? new Set(selectedNodes) : new Set();
      clearSelection();
      gesture = { ...common, kind: 'marquee', previousSelection, bounds: { ...origin, width: 0, height: 0 } };
    }
  }

  function updateMarquee(location) {
    gesture.bounds = {
      x: Math.min(gesture.origin.x, location.x),
      y: Math.min(gesture.origin.y, location.y),
      width: Math.abs(location.x - gesture.origin.x),
      height: Math.abs(location.y - gesture.origin.y),
    };
    const bounds = gesture.bounds;
    const enclosed = draft.nodes.filter(node => {
      const { width, height } = nodeSize(node);
      return node.x >= bounds.x && node.y >= bounds.y
        && node.x + width <= bounds.x + bounds.width && node.y + height <= bounds.y + bounds.height;
    });
    selectedNodes = new Set([...gesture.previousSelection, ...enclosed.map(node => node.id)]);
  }

  function updateNodeGesture(location) {
    const deltaX = location.x - gesture.origin.x;
    const deltaY = location.y - gesture.origin.y;
    if (gesture.kind === 'resize') {
      const node = draft.nodes.find(item => item.id === gesture.nodeId);
      const original = gesture.baseline.nodes.find(item => item.id === node.id);
      const size = nodeSize(original);
      node.width = Math.round(clamp(size.width + deltaX, 100, 600));
      node.height = Math.round(clamp(size.height + deltaY, 48, 400));
      return;
    }
    // 整组使用同一个位移，碰到坐标边界时仍保持组内位置关系。
    const originals = gesture.baseline.nodes.filter(node => selectedNodes.has(node.id));
    const horizontal = clamp(deltaX, -20000 - Math.min(...originals.map(node => node.x)), 20000 - Math.max(...originals.map(node => node.x)));
    const vertical = clamp(deltaY, -20000 - Math.min(...originals.map(node => node.y)), 20000 - Math.max(...originals.map(node => node.y)));
    for (const original of originals) {
      const node = draft.nodes.find(item => item.id === original.id);
      node.x = Math.round(original.x + horizontal);
      node.y = Math.round(original.y + vertical);
    }
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }
    canvas.focus();
    beginGesture(event);
    if (gesture) {
      // 捕获在稳定的容器上；节点 SVG 会在拖动中重绘。
      canvas.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    render();
  });
  canvas.addEventListener('pointermove', event => {
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    const location = point(event);
    if (gesture.kind === 'pan') {
      view.x = gesture.viewX - (event.clientX - gesture.clientX) / view.scale;
      view.y = gesture.viewY - (event.clientY - gesture.clientY) / view.scale;
    } else if (gesture.kind === 'connect') {
      gesture.location = location;
      gesture.target = snapConnection(draft.nodes, location, gesture.from, 28 / view.scale);
    } else if (gesture.kind === 'marquee') {
      updateMarquee(location);
    } else {
      updateNodeGesture(location);
    }
    renderCanvas();
  });

  function finishGesture(cancelled = false) {
    if (!gesture) {
      return;
    }
    const completed = gesture;
    gesture = null;
    if (canvas.hasPointerCapture(completed.pointerId)) {
      canvas.releasePointerCapture(completed.pointerId);
    }
    if (cancelled) {
      draft = completed.baseline;
    } else if (completed.kind === 'connect' && completed.target && draft.edges.length < 200) {
      draft.edges.push({
        id: newId('edge'), from: completed.from, to: completed.target.node, label: '',
        fromPort: completed.fromPort, toPort: completed.target.side,
      });
      selectedNodes.clear();
      selectedEdge = draft.edges.at(-1).id;
    }
    if (!cancelled && JSON.stringify(draft) !== JSON.stringify(completed.baseline)) {
      remember(completed.baseline);
    }
    render();
  }
  canvas.addEventListener('pointerup', () => finishGesture());
  canvas.addEventListener('pointercancel', () => finishGesture(true));
  canvas.addEventListener('lostpointercapture', () => finishGesture(true));
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    if (gesture) {
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const bounds = canvas.getBoundingClientRect();
      zoom(view.scale * Math.exp(-event.deltaY * .008), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    } else {
      view.x += (event.deltaX || (event.shiftKey ? event.deltaY : 0)) / view.scale;
      view.y += (event.shiftKey ? 0 : event.deltaY) / view.scale;
      renderCanvas();
    }
  }, { passive: false });

  properties.addEventListener('input', event => {
    const control = event.target.closest('[data-flow-property]');
    if (!control) {
      return;
    }
    const value = propertyInputValue(control);
    if (value === undefined) {
      return;
    }
    const field = control.dataset.flowProperty;
    const items = selectedEdge ? draft.edges.filter(edge => edge.id === selectedEdge) : selectedItems();
    if (!items.length || items.every(item => item[field] === value)) {
      return;
    }
    if (propertySession !== control) {
      remember();
      propertySession = control;
    }
    for (const item of items) {
      item[field] = value;
    }
    renderCanvas();
    dialog.querySelector('[data-action="flow:undo"]').disabled = false;
    dialog.querySelector('[data-action="flow:redo"]').disabled = true;
  });
  properties.addEventListener('focusout', () => {
    propertySession = null;
    syncFlowchartProperties(properties, selectedItems(), draft.edges.find(edge => edge.id === selectedEdge));
  });

  function addNode(shape) {
    if (draft.nodes.length >= 80) {
      return;
    }
    remember();
    const identifier = newId('node');
    const offset = (sequence % 4) * 24;
    draft.nodes.push({
      id: identifier, label: shape === 'decision' ? '判断条件' : '新步骤', shape,
      x: Math.round(clamp(view.x + canvas.clientWidth / view.scale / 2 - 80 + offset, -20000, 20000)),
      y: Math.round(clamp(view.y + canvas.clientHeight / view.scale / 2 - 40 + offset, -20000, 20000)),
      ...(shape === 'decision' ? { width: 180, height: 110 } : {}),
    });
    clearSelection();
    selectedNodes.add(identifier);
  }

  function deleteSelection() {
    if (!selectedNodes.size && !selectedEdge) {
      return;
    }
    remember();
    draft.nodes = draft.nodes.filter(node => !selectedNodes.has(node.id));
    draft.edges = draft.edges.filter(edge => edge.id !== selectedEdge && !selectedNodes.has(edge.from) && !selectedNodes.has(edge.to));
    clearSelection();
  }

  function act(action) {
    const [kind, argument] = action.split(':');
    propertySession = null;
    if (kind === 'add') {
      addNode(argument);
    } else if (kind === 'delete') {
      deleteSelection();
    } else if (kind === 'arrange') {
      const baseline = structuredClone(draft);
      arrangeNodes(selectedItems(), argument);
      if (JSON.stringify(draft) !== JSON.stringify(baseline)) {
        remember(baseline);
      }
    } else if (kind === 'undo' && undo.length) {
      redo.push(structuredClone(draft));
      draft = undo.pop();
      clearSelection();
    } else if (kind === 'redo' && redo.length) {
      undo.push(structuredClone(draft));
      draft = redo.pop();
      clearSelection();
    } else if (kind === 'pan') {
      panMode = !panMode;
    } else if (kind === 'fit') {
      fitCanvas();
    } else if (['zoomIn', 'zoomOut', 'actual'].includes(kind)) {
      const scale = { zoomIn: view.scale * 1.2, zoomOut: view.scale / 1.2, actual: 1 }[kind];
      zoom(scale);
      return;
    } else if (kind === 'save') {
      validateFlowchart(draft);
      onSave(draft);
      close();
      return;
    } else if (kind === 'cancel') {
      close();
      return;
    }
    render();
  }

  dialog.addEventListener('click', event => {
    const reset = event.target.closest('[data-flow-reset]');
    if (reset) {
      const items = selectedEdge ? draft.edges.filter(edge => edge.id === selectedEdge) : selectedItems();
      remember();
      for (const item of items) {
        delete item[reset.dataset.flowReset];
      }
      event.stopPropagation();
      render();
      return;
    }
    const target = event.target.closest('[data-action^="flow:"]');
    if (target) {
      event.stopPropagation();
      act(target.dataset.action.slice(5));
    }
  });
  dialog.addEventListener('keydown', event => {
    if (event.target.closest('input,textarea,select')) {
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    let action = null;
    if (modifier && event.key.toLowerCase() === 'z') {
      action = event.shiftKey ? 'redo' : 'undo';
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      action = 'delete';
    } else if (modifier && event.key.toLowerCase() === 'a') {
      selectedNodes = new Set(draft.nodes.map(node => node.id));
      selectedEdge = null;
      render();
    } else if (event.code === 'Space') {
      spacePressed = true;
      renderCanvas();
    } else if (event.key === 'Escape' && gesture) {
      finishGesture(true);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (action) {
      act(action);
    }
  });
  dialog.addEventListener('keyup', event => {
    if (event.code === 'Space') {
      spacePressed = false;
      renderCanvas();
    }
  });
  canvas.addEventListener('blur', () => {
    spacePressed = false;
    finishGesture(true);
  });
  const observer = new ResizeObserver(() => renderCanvas());
  observer.observe(canvas);
  const removalObserver = new MutationObserver(() => {
    if (!dialog.isConnected) {
      observer.disconnect();
      removalObserver.disconnect();
    }
  });
  removalObserver.observe(root, { childList: true });
  fitCanvas();
  render();
}
