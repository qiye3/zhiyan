/** 用指针位置排序，避免桌面 WebView 的原生拖放接管落点。 */
export function enableShortcutSorting(nav, options) {
  let gesture = null;
  let marker = null;
  let suppressClickUntil = 0;

  function clearMarker() {
    marker?.classList.remove('shortcut-drop-before', 'shortcut-drop-after');
    marker = null;
  }

  function finishDrag() {
    const previous = gesture;
    gesture = null;
    clearMarker();
    previous?.row.classList.remove('shortcut-dragging');
    nav.classList.remove('shortcut-sorting');
    if (previous && nav.hasPointerCapture(previous.pointerId)) {
      nav.releasePointerCapture(previous.pointerId);
    }
  }

  function dropTarget(clientX, clientY) {
    const list = nav.querySelector('.shortcut-list');
    const bounds = list.getBoundingClientRect();
    if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
      return null;
    }
    const rows = [...list.querySelectorAll('[data-shortcut-id]')];
    const row = rows.find(candidate => clientY < candidate.getBoundingClientRect().bottom) || rows.at(-1);
    if (!row || row.dataset.shortcutId === gesture.id) {
      return null;
    }
    const rowBounds = row.getBoundingClientRect();
    return { row, after: clientY >= rowBounds.top + rowBounds.height / 2 };
  }

  function cancelDrag() {
    if (gesture?.active) {
      suppressClickUntil = Date.now() + 300;
    }
    finishDrag();
  }

  nav.addEventListener('pointerdown', event => {
    const row = event.target.closest('[data-shortcut-id]');
    if (!row || event.button !== 0 || !event.isPrimary || !options.canStart()) {
      return;
    }
    gesture = {
      row,
      id: row.dataset.shortcutId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
  });

  document.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) {
      return;
    }
    if (!gesture.active) {
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 6) {
        return;
      }
      if (!options.canStart()) {
        finishDrag();
        return;
      }
      gesture.active = true;
      options.onStart();
      nav.setPointerCapture(event.pointerId);
      gesture.row.classList.add('shortcut-dragging');
      nav.classList.add('shortcut-sorting');
    }
    event.preventDefault();
    clearMarker();
    const target = dropTarget(event.clientX, event.clientY);
    if (target) {
      marker = target.row;
      marker.classList.add(target.after ? 'shortcut-drop-after' : 'shortcut-drop-before');
    }
  });

  document.addEventListener('pointerup', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) {
      return;
    }
    const source = gesture.id;
    const active = gesture.active;
    const target = active ? dropTarget(event.clientX, event.clientY) : null;
    if (active) {
      event.preventDefault();
      suppressClickUntil = Date.now() + 300;
    }
    finishDrag();
    if (target) {
      options.move(source, target.row.dataset.shortcutId, target.after).catch(options.onError);
    }
  });

  document.addEventListener('pointercancel', cancelDrag);
  nav.addEventListener('lostpointercapture', cancelDrag);
  window.addEventListener('blur', cancelDrag);
  document.addEventListener('keydown', event => {
    if (gesture?.active && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelDrag();
    }
  }, true);

  nav.addEventListener('dragstart', event => {
    if (event.target.closest('[data-shortcut-id]')) {
      event.preventDefault();
    }
  });
  nav.addEventListener('click', event => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}
