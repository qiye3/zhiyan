// @ts-check
import { createSelectionPreview } from './selection-preview.js';
/** @typedef {{label: string, action: string, disabled?: boolean, danger?: boolean, checked?: boolean, separatorBefore?: boolean}} MenuItem */

/** @param {(action: string) => void} dispatch */
export function createContextMenu(dispatch) {
  /** @type {HTMLDivElement | null} */
  let menu = null;
  /** @type {HTMLElement | null} */
  let trigger = null;
  const selectionPreview = createSelectionPreview();
  let preserveSelection = false;

  function close(restoreFocus = false) {
    if (!menu) {
      return;
    }
    selectionPreview.clear();
    preserveSelection = false;
    menu.remove();
    menu = null;
    if (restoreFocus && trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
    }
    trigger = null;
  }

  /** @param {MenuItem[]} items @param {number} x @param {number} y @param {HTMLElement} source @param {string} label @param {{selection?: Range, compact?: boolean}} options */
  function open(items, x, y, source, label, options = {}) {
    close();
    trigger = source;
    if (options.selection) {
      selectionPreview.show(options.selection);
      preserveSelection = true;
    }
    menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.classList.toggle('compact', options.compact === true);
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', label);
    menu.addEventListener('pointerdown', event => {
      if (preserveSelection) {
        event.preventDefault();
      }
    });
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = item.label;
      button.setAttribute('aria-label', item.label);
      button.title = item.label;
      button.disabled = item.disabled === true;
      button.classList.toggle('danger', item.danger === true);
      button.classList.toggle('checked', item.checked === true);
      button.classList.toggle('menu-group-start', item.separatorBefore === true);
      button.dataset.menuAction = item.action;
      button.addEventListener('click', () => {
        close();
        dispatch(item.action);
      });
      menu.append(button);
    }
    document.body.append(menu);
    const bounds = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8)) + 'px';
    let menuTop = y;
    if (options.selection) {
      const selectionBounds = options.selection.getBoundingClientRect();
      const below = selectionBounds.bottom + 6;
      menuTop = below + bounds.height <= window.innerHeight - 8
        ? below : selectionBounds.top - bounds.height - 6;
    }
    menu.style.top = Math.max(8, Math.min(menuTop, window.innerHeight - bounds.height - 8)) + 'px';
    [...menu.querySelectorAll('button')].find(button => !button.disabled)?.focus({ preventScroll: true });
  }

  /** @param {KeyboardEvent} event */
  function handleKey(event) {
    if (!menu) {
      return false;
    }
    const buttons = [...menu.querySelectorAll('button')].filter(button => !button.disabled);
    const index = buttons.findIndex(button => button === document.activeElement);
    let next = index;
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close(true);
      return true;
    }
    if (event.key === 'ArrowDown') {
      next = (index + 1) % buttons.length;
    } else if (event.key === 'ArrowUp') {
      next = (index + buttons.length - 1) % buttons.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = buttons.length - 1;
    } else {
      return false;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    buttons[next]?.focus();
    return true;
  }

  document.addEventListener('pointerdown', event => {
    if (menu && event.target instanceof Node && !menu.contains(event.target)) {
      close();
    }
  }, true);
  document.addEventListener('keydown', handleKey, true);
  document.addEventListener('wheel', event => {
    if (menu && event.target instanceof Node && !menu.contains(event.target)) {
      close();
    }
  }, { capture: true, passive: true });
  window.addEventListener('resize', () => close());
  window.addEventListener('blur', () => close());
  return { open, close };
}
