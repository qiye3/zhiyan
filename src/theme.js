export const DEFAULT_THEME_COLOR = '#176e68';
export const DEFAULT_HIGHLIGHT_COLOR = '#ffe082';

export const themePresets = [
  ['#176e68', '青绿'],
  ['#2563eb', '蓝色'],
  ['#7c3aed', '紫色'],
  ['#db2777', '玫红'],
  ['#c2410c', '橙色'],
  ['#4d7c0f', '草绿'],
];

export function isThemeColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function rgb(color) {
  return [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
}

function hex(channels) {
  return '#' + channels.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('');
}

function mix(channels, target, amount) {
  return channels.map((channel, index) => channel + (target[index] - channel) * amount);
}

function luminance(channels) {
  const linear = channels.map(channel => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function readableAccent(channels, dark) {
  const target = dark ? [255, 255, 255] : [0, 0, 0];
  // 保留用户选定的按钮颜色；仅调整文字强调色，保证黑/白背景上的可读性。
  for (let step = 0; step <= 20; step++) {
    const adjusted = mix(channels, target, step / 20).map(Math.round);
    const brightness = luminance(adjusted);
    const contrast = dark ? (brightness + 0.05) / 0.05 : 1.05 / (brightness + 0.05);
    if (contrast >= 4.5) {
      return hex(adjusted);
    }
  }
  return hex(target);
}

export function themePalette(color, dark) {
  const channels = rgb(color);
  const background = dark ? [0, 0, 0] : [255, 255, 255];
  const brightness = luminance(channels);
  const whiteContrast = 1.05 / (brightness + 0.05);
  const blackContrast = (brightness + 0.05) / 0.05;
  return {
    '--accent': readableAccent(channels, dark),
    '--accent-bg': hex(mix(channels, background, dark ? 0.80 : 0.91)),
    '--accent-line': hex(mix(channels, background, dark ? 0.55 : 0.70)),
    '--primary-bg': color,
    '--primary-ink': whiteContrast >= blackContrast ? '#ffffff' : '#000000',
  };
}

export function applyThemeColors(color, dark) {
  for (const [property, value] of Object.entries(themePalette(color, dark))) {
    document.documentElement.style.setProperty(property, value);
  }
}

export function highlightPalette(color, textColor = 'auto') {
  const brightness = luminance(rgb(color));
  const whiteContrast = 1.05 / (brightness + 0.05);
  const blackContrast = (brightness + 0.05) / 0.05;
  const automaticTextColor = whiteContrast >= blackContrast ? '#ffffff' : '#000000';
  return {
    '--highlight-bg': color,
    '--highlight-ink': textColor === 'auto' ? automaticTextColor : textColor,
  };
}

export function applyHighlightColor(color, textColor = 'auto') {
  for (const [property, value] of Object.entries(highlightPalette(color, textColor))) {
    document.documentElement.style.setProperty(property, value);
  }
}


export function restoreHighlightThemes(settings) {
  if (settings.highlightThemes) {
    return structuredClone(settings.highlightThemes);
  }
  const legacy = {
    background: settings.highlightColor || DEFAULT_HIGHLIGHT_COLOR,
    text: settings.highlightTextColor || 'auto',
  };
  return { light: { ...legacy }, dark: { ...legacy } };
}
