import { validateImageIcon } from '../api/icon-image.mjs';

export const builtInIcons = {
  "sparkles": '<path d="m9 6 2.2 5.8L17 14l-5.8 2.2L9 22l-2.2-5.8L1 14l5.8-2.2L9 6Z"/><path d="m19 2 1.1 2.9L23 6l-2.9 1.1L19 10l-1.1-2.9L15 6l2.9-1.1L19 2Z"/>',
  "book": "<path d=\"M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0 0 4h14\"/>",
  "home": "<path d=\"m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z\"/>",
  "star": "<path d=\"m12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9z\"/>",
  "clock": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
  "globe": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a15 15 0 0 0 0 18 15 15 0 0 0 0-18\"/>",
  "bank": "<path d=\"m3 9 9-5 9 5M4 10h16M6 11v7m6-7v7m6-7v7M3 20h18\"/>",
  "folder": "<path d=\"M3 6h6l2 2h10v11H3z\"/>",
  "tree": "<path d=\"M4 4v15h4M4 10h4M4 4h4M8 3h12v4H8zM8 9h12v4H8zM8 15h12v4H8z\"/>",
  "network": "<rect x=\"9\" y=\"3\" width=\"6\" height=\"5\" rx=\"1\"/><rect x=\"3\" y=\"16\" width=\"6\" height=\"5\" rx=\"1\"/><rect x=\"15\" y=\"16\" width=\"6\" height=\"5\" rx=\"1\"/><path d=\"M12 8v4M6 16v-4h12v4\"/>",
  "tag": "<path d=\"M3 4h8l10 10-7 7L3 10z\"/><circle cx=\"7.5\" cy=\"8\" r=\"1\"/>",
  "building": "<rect x=\"5\" y=\"3\" width=\"14\" height=\"18\" rx=\"1\"/><path d=\"M9 7h1m4 0h1M9 11h1m4 0h1M9 15h1m4 0h1M10 21v-3h4v3\"/>",
  "history": "<path d=\"M3 12a9 9 0 1 1 3 6.7M3 5v7h7m2-5v5l3 2\"/>",
  "note": "<path d=\"M5 3h14v18H5zM9 3v18m3-13h4m-4 4h4m-4 4h4\"/>",
  "library": "<path d=\"M4 4h4v16H4zM10 4h4v16h-4zM16 5l4-1 3 15-4 1z\"/>",
  "import": "<path d=\"M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5\"/>",
  "export": "<path d=\"M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5\"/>",
  "settings": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"m9 3 1 2h4l1-2 3 2v3l2 2h2v4h-2l-2 2v3l-3 2-1-2h-4l-1 2-3-2v-3l-2-2H2v-4h2l2-2V5z\"/>",
  "search": "<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"m16 16 5 5\"/>",
  "left": "<path d=\"m15 6-6 6 6 6\"/>",
  "right": "<path d=\"m9 6 6 6-6 6\"/>",
  "down": "<path d=\"m6 9 6 6 6-6\"/>",
  "panel": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M9 4v16\"/>",
  "inspect": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M15 4v16\"/>",
  "plus": "<path d=\"M12 5v14M5 12h14\"/>",
  "pin": "<path d=\"M16 3 21 8l-4 1-4 4 1 4-3 3-3-5-5-3 3-3 4 1 4-4zM3 21l5-6\"/>",
  "more": "<circle cx=\"5\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/>",
  "x": "<path d=\"m6 6 12 12M18 6 6 18\"/>",
  "file": "<path d=\"M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6\"/>",
  "check": "<path d=\"m5 12 4 4L19 6\"/>",
  "circle": "<circle cx=\"12\" cy=\"12\" r=\"8\"/>",
  "checkcircle": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12 3 3 5-6\"/>",
  "edit": "<path d=\"m4 16-1 5 5-1L20 8l-4-4zM14 6l4 4\"/>",
  "link": "<path d=\"M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2\"/>",
  "info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5m0-8v.1\"/>",
  "paperclip": "<path d=\"M8 13l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9\"/>",
  "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2\"/>",
  "moon": "<path d=\"M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z\"/>",
  "database": "<ellipse cx=\"12\" cy=\"5\" rx=\"8\" ry=\"3\"/><path d=\"M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0\"/>",
  "filter": "<path d=\"M3 5h18l-7 8v6l-4 2v-8z\"/>",
  "arrow": "<path d=\"M4 12h16m-6-6 6 6-6 6\"/>",
  "trash": "<path d=\"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7\"/>",
  "bulb": "<path d=\"M9 18h6m-5 3h4M8 15a7 7 0 1 1 8 0l-1 2H9z\"/>",
  "grid": "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/>",
  "save": "<path d=\"M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8\"/>",
  "atom": "<circle cx=\"12\" cy=\"12\" r=\"1\"/><ellipse cx=\"12\" cy=\"12\" rx=\"10\" ry=\"4\"/><ellipse cx=\"12\" cy=\"12\" rx=\"10\" ry=\"4\" transform=\"rotate(60 12 12)\"/><ellipse cx=\"12\" cy=\"12\" rx=\"10\" ry=\"4\" transform=\"rotate(120 12 12)\"/>",
  "brain": "<path d=\"M12 5a3 3 0 0 0-5.8-1A4 4 0 0 0 4 11a4 4 0 0 0 .5 7.7A4 4 0 0 0 12 18m0-13a3 3 0 0 1 5.8-1A4 4 0 0 1 20 11a4 4 0 0 1-.5 7.7A4 4 0 0 1 12 18M12 5v13M8 8a3 3 0 0 1-3 3m11-3a3 3 0 0 0 3 3M8 14a3 3 0 0 1-3 3m11-3a3 3 0 0 0 3 3\"/>",
  "sigma": "<path d=\"M20 4H5l8 8-8 8h15\"/>",
  "monitor": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M8 21h8m-4-4v4\"/>",
  "dictionary": "<path d=\"M4 4h7a3 3 0 0 1 3 3v14a3 3 0 0 0-3-2H4zM14 7a3 3 0 0 1 3-3h3v15h-3a3 3 0 0 0-3 2M7 8h3m-3 4h3\"/>",
  "split": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"1\"/><path d=\"M12 4v16M6 8h3m6 0h3\"/>",
  "columns": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"1\"/><path d=\"M12 4v16M6 8h3m-3 4h3m-3 4h3m6-8h3m-3 4h3m-3 4h3\"/>",
  "focus": "<path d=\"M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5\"/>",
  "bold": "<path d=\"M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z\"/>",
  "italic": "<path d=\"M10 4h9M5 20h9M15 4 9 20\"/>",
  "heading": "<path d=\"M4 5v14M14 5v14M4 12h10M18 14h3v3h-3v3h3\"/>",
  "highlight": "<path d=\"m5 15 8-10 6 5-8 10H5zM3 22h17\"/>",
  "inlineMath": "<path d=\"M5 18c4-12 5-16 8-13M4 10h9m2 3 5 7m0-7-5 7\"/>",
  "table": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"1\"/><path d=\"M3 10h18M3 15h18M10 4v16\"/>",
  "image": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><circle cx=\"8\" cy=\"8\" r=\"2\"/><path d=\"m3 18 6-6 4 4 3-3 5 5\"/>",
  "undo": "<path d=\"m8 4-5 5 5 5M3 9h10a7 7 0 0 1 0 14\"/>",
  "redo": "<path d=\"m16 4 5 5-5 5m5-5H11a7 7 0 0 0 0 14\"/>"
};

const escapeIconText = value => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

export function validatePageIcon(icon) {
  if (!icon || typeof icon !== 'object' || Array.isArray(icon)) {
    throw new Error('icon 必须为内置图标、Emoji 或图片对象；恢复默认请传 null');
  }
  if (icon.type === 'builtin' && typeof icon.name === 'string' && Object.hasOwn(builtInIcons, icon.name)) {
    return;
  }
  if (icon.type === 'emoji' && typeof icon.text === 'string' && icon.text.trim()
      && Array.from(icon.text).length <= 16 && !/[\u0000-\u001f\u007f]/u.test(icon.text)) {
    return;
  }
  if (icon.type === 'image') {
    validateImageIcon(icon);
    return;
  }
  throw new Error('图标无效；使用 list_icons 查询内置名称，Emoji 最多 16 个 Unicode 字符');
}

export function summarizePageIcon(icon) {
  if (icon?.type === 'image') {
    return { type: 'image', mime_type: icon.data_url.slice(5, icon.data_url.indexOf(';')) };
  }
  return icon ?? null;
}

export function renderIcon(icon) {
  if (icon?.type === 'emoji') {
    return `<span class="page-icon page-icon-emoji" aria-hidden="true">${escapeIconText(icon.text)}</span>`;
  }
  if (icon?.type === 'image') {
    // SVG 仅作为图片加载，不把导入内容插入页面 DOM。
    return `<img class="page-icon page-icon-image" src="${escapeIconText(icon.data_url)}" alt="" draggable="false">`;
  }
  const name = typeof icon === 'string' ? icon : icon?.name;
  const paths = Object.hasOwn(builtInIcons, name) ? builtInIcons[name] : builtInIcons.file;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}
