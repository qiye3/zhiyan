/** 目录树使用指针捕获，避免 macOS 原生拖放截获层级调整。 */
export function enableTreeDragging(tree, options) {
  let gesture = null;
  let marker = null;
  let badge = null;
  let frame = null;
  let suppressClickUntil = 0;

  function clearMarker() {
    marker?.classList.remove('tree-drop-before', 'tree-drop-after', 'tree-drop-inside');
    marker = null;
  }

  function finish() {
    const previous = gesture;
    gesture = null;
    clearMarker();
    badge?.remove();
    badge = null;
    cancelAnimationFrame(frame);
    previous?.row.classList.remove('tree-dragging');
    tree.classList.remove('tree-sorting');
    if (previous && tree.hasPointerCapture(previous.pointerId)) {
      tree.releasePointerCapture(previous.pointerId);
    }
  }

  function targetAt(clientX, clientY) {
    const list = tree.querySelector('#treeList');
    if (!list) {
      return null;
    }
    const bounds = list.getBoundingClientRect();
    if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
      return null;
    }
    const row = document.elementFromPoint(clientX, clientY)?.closest('[data-tree-page-id]');
    if (!row || !list.contains(row)) {
      return null;
    }
    const rowBounds = row.getBoundingClientRect();
    const fraction = (clientY - rowBounds.top) / rowBounds.height;
    let position = 'inside';
    if (options.reorderOnly?.()) {
      position = fraction < .5 ? 'before' : 'after';
    } else if (fraction < .25) {
      position = 'before';
    } else if (fraction > .75) {
      position = 'after';
    }
    const id = row.dataset.treePageId;
    return options.canDrop(gesture.id, id, position) ? { row, id, position } : null;
  }

  function updateFeedback() {
    clearMarker();
    const target = targetAt(gesture.clientX, gesture.clientY);
    if (target) {
      marker = target.row;
      marker.classList.add('tree-drop-' + target.position);
    }
    const labels = { before: '移到上方', after: '移到下方', inside: '设为子页' };
    badge.textContent = target ? `${labels[target.position]} · ${target.row.querySelector('.tree-open').textContent}` : '不能放到这里';
    badge.style.left = Math.min(gesture.clientX + 16, innerWidth - badge.offsetWidth - 8) + 'px';
    badge.style.top = Math.min(gesture.clientY + 18, innerHeight - 36) + 'px';
  }

  function autoScroll() {
    if (!gesture?.active) {
      return;
    }
    const list = tree.querySelector('#treeList');
    if (!list || !gesture.row.isConnected) {
      cancel();
      return;
    }
    const bounds = list.getBoundingClientRect();
    const inside = gesture.clientX >= bounds.left && gesture.clientX <= bounds.right
      && gesture.clientY >= bounds.top && gesture.clientY <= bounds.bottom;
    if (inside && gesture.clientY < bounds.top + 26) {
      list.scrollTop -= 8;
      updateFeedback();
    } else if (inside && gesture.clientY > bounds.bottom - 26) {
      list.scrollTop += 8;
      updateFeedback();
    }
    frame = requestAnimationFrame(autoScroll);
  }

  function cancel() {
    if (gesture?.active) {
      suppressClickUntil = Date.now() + 300;
    }
    finish();
  }

  tree.addEventListener('pointerdown', event => {
    const row = event.target.closest('[data-tree-page-id]');
    if (!row || !event.target.closest('.tree-open') || event.button !== 0 || !event.isPrimary || !options.canStart()) {
      return;
    }
    gesture = {
      row, id: row.dataset.treePageId, pointerId: event.pointerId, active: false,
      startX: event.clientX, startY: event.clientY, clientX: event.clientX, clientY: event.clientY,
    };
  });
  document.addEventListener('pointermove', event => {
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    if (!options.canStart() || !gesture.row.isConnected) {
      cancel();
      return;
    }
    gesture.clientX = event.clientX;
    gesture.clientY = event.clientY;
    if (!gesture.active) {
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 6) {
        return;
      }
      gesture.active = true;
      options.onStart();
      tree.setPointerCapture(event.pointerId);
      gesture.row.classList.add('tree-dragging');
      tree.classList.add('tree-sorting');
      badge = document.createElement('div');
      badge.className = 'tree-drag-badge';
      badge.setAttribute('role', 'status');
      document.body.append(badge);
      frame = requestAnimationFrame(autoScroll);
    }
    event.preventDefault();
    updateFeedback();
  });
  document.addEventListener('pointerup', event => {
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return;
    }
    const source = gesture.id;
    const target = gesture.active && options.canStart() ? targetAt(event.clientX, event.clientY) : null;
    if (gesture.active) {
      event.preventDefault();
      suppressClickUntil = Date.now() + 300;
    }
    finish();
    if (target) {
      options.move(source, target.id, target.position).catch(options.onError);
    }
  });
  document.addEventListener('pointercancel', cancel);
  tree.addEventListener('lostpointercapture', cancel);
  window.addEventListener('blur', cancel);
  document.addEventListener('keydown', event => {
    if (gesture?.active && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    }
  }, true);
  tree.addEventListener('dragstart', event => {
    if (event.target.closest('[data-tree-page-id]')) {
      event.preventDefault();
    }
  });
  tree.addEventListener('click', event => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}
