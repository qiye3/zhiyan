import { DEFAULT_HIGHLIGHT_COLOR, highlightPalette, restoreHighlightThemes } from '../src/theme.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THEME_COLOR, isThemeColor, themePalette } from '../src/theme.js';
import { initial } from '../src/seed.js';
import { validateSnapshot } from '../src/storage/validation.js';

test('custom colors leave the surface palette intact and keep button text legible', () => {
  assert.equal(DEFAULT_THEME_COLOR, '#176e68');
  for (const dark of [false, true]) {
    const purple = themePalette('#7c3aed', dark);
    assert.equal(purple['--primary-bg'], '#7c3aed');
    assert.equal(purple['--primary-ink'], '#ffffff');
    assert.deepEqual(Object.keys(purple), [
      '--accent', '--accent-bg', '--accent-line', '--primary-bg', '--primary-ink',
    ]);
  }
  assert.equal(themePalette('#ffffff', false)['--primary-ink'], '#000000');
  assert.equal(themePalette('#000000', true)['--primary-ink'], '#ffffff');
  assert.notEqual(themePalette('#000000', true)['--accent'], '#000000');
  assert.notEqual(themePalette('#ffffff', false)['--accent'], '#ffffff');
});

test('old snapshots remain valid and imported custom theme colors are validated', () => {
  const workspace = {
    format: 'zhiyan-prototype-v1', nodes: structuredClone(initial),
    fav: [], customAttrs: [], dark: false,
  };
  validateSnapshot(workspace);
  workspace.themeColor = '#7C3AED';
  validateSnapshot(workspace);
  for (const color of ['url(https://example.com)', '#fff', null, 123]) {
    workspace.themeColor = color;
    assert.throws(() => validateSnapshot(workspace), /主题色无效/);
    assert.equal(isThemeColor(color), false);
  }
});



test('highlight backgrounds use their own color and a legible text color', () => {
  assert.equal(DEFAULT_HIGHLIGHT_COLOR, '#ffe082');
  assert.deepEqual(highlightPalette('#ffe082'), {
    '--highlight-bg': '#ffe082', '--highlight-ink': '#000000',
  });
  assert.equal(highlightPalette('#000000')['--highlight-ink'], '#ffffff');
  assert.equal(highlightPalette('#ffffff')['--highlight-ink'], '#000000');
  assert.equal(highlightPalette('#7c3aed')['--highlight-ink'], '#ffffff');
});

test('highlight colors are optional on old backups and validated when supplied', () => {
  const workspace = {
    format: 'zhiyan-prototype-v1', nodes: structuredClone(initial),
    fav: [], customAttrs: [], dark: false, themeColor: '#176e68',
  };
  validateSnapshot(workspace);
  workspace.highlightColor = '#FFE082';
  validateSnapshot(workspace);
  assert.equal(workspace.themeColor, '#176e68');
  for (const color of ['url(https://example.com)', '#fff', null, 123]) {
    workspace.highlightColor = color;
    assert.throws(() => validateSnapshot(workspace), /高亮颜色无效/);
  }
});


test('custom highlight text colors override automatic contrast and validate on import', () => {
  for (const background of ['#ffffff', '#000000', '#ffe082']) {
    assert.equal(highlightPalette(background, '#123456')['--highlight-ink'], '#123456');
  }
  const workspace = {
    format: 'zhiyan-prototype-v1', nodes: structuredClone(initial),
    fav: [], customAttrs: [], dark: false,
  };
  for (const color of ['auto', '#123456', '#ABCDEF']) {
    workspace.highlightTextColor = color;
    validateSnapshot(workspace);
  }
  for (const color of ['#fff', null, 123, 'red']) {
    workspace.highlightTextColor = color;
    assert.throws(() => validateSnapshot(workspace), /高亮文字颜色无效/);
  }
});


test('深浅色高亮独立保存，旧配置迁移后互不影响', () => {
  const palettes = restoreHighlightThemes({ highlightColor: '#aabbcc', highlightTextColor: '#123456' });
  assert.deepEqual(palettes.light, palettes.dark);
  palettes.dark.background = '#334455';
  assert.equal(palettes.light.background, '#aabbcc');
  const workspace = {
    format: 'zhiyan-prototype-v1', nodes: structuredClone(initial),
    fav: [], customAttrs: [], dark: false, highlightThemes: palettes,
  };
  validateSnapshot(workspace);
  assert.deepEqual(restoreHighlightThemes(workspace), palettes);
  workspace.highlightThemes.dark.text = 'red';
  assert.throws(() => validateSnapshot(workspace), /深浅色高亮配置无效/);
});
