export const DEFAULT_UI_ZOOM = 100;
export const MIN_UI_ZOOM = 70;
export const MAX_UI_ZOOM = 200;

export function isUiZoom(value) {
  return Number.isInteger(value) && value >= MIN_UI_ZOOM && value <= MAX_UI_ZOOM && value % 10 === 0;
}

export function nextUiZoom(value, action) {
  if (action === 'reset') {
    return DEFAULT_UI_ZOOM;
  }
  const step = action === 'in' ? 10 : -10;
  return Math.max(MIN_UI_ZOOM, Math.min(MAX_UI_ZOOM, value + step));
}

export function zoomShortcut(event) {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.isComposing) {
    return null;
  }
  if (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd') {
    return 'in';
  }
  if (event.key === '-' || event.code === 'NumpadSubtract') {
    return 'out';
  }
  return event.key === '0' ? 'reset' : null;
}

export async function applyUiZoom(value, store) {
  const factor = value / 100;
  if (store.setUiZoom) {
    await store.setUiZoom(factor);
  } else {
    // 独立浏览器预览使用 CSS 缩放，补偿视口大小以保留底部状态栏。
    document.body.style.zoom = String(factor);
    document.body.style.width = `${100 / factor}vw`;
    document.body.style.height = `${100 / factor}vh`;
  }
  document.documentElement.style.setProperty('--ui-zoom-factor', String(factor));
}
