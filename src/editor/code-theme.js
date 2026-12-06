import { createHighlighterCoreSync } from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import darkPlus from '@shikijs/themes/dark-plus';
import { scientificPython } from './python-highlighting.js';
import javascript from '@shikijs/langs/javascript';
import typescript from '@shikijs/langs/typescript';
import jsx from '@shikijs/langs/jsx';
import tsx from '@shikijs/langs/tsx';
import json from '@shikijs/langs/json';
import jsonc from '@shikijs/langs/jsonc';
import bash from '@shikijs/langs/bash';
import sql from '@shikijs/langs/sql';
import cpp from '@shikijs/langs/cpp';
import c from '@shikijs/langs/c';
import rust from '@shikijs/langs/rust';
import go from '@shikijs/langs/go';
import java from '@shikijs/langs/java';
import html from '@shikijs/langs/html';
import css from '@shikijs/langs/css';
import yaml from '@shikijs/langs/yaml';
import toml from '@shikijs/langs/toml';
import latex from '@shikijs/langs/latex';
import r from '@shikijs/langs/r';

// Cursor Dark Modern 沿用 Dark+ 的 TextMate 配色；背景按用户要求固定为纯黑。
export const cursorCodeTheme = {
  ...darkPlus,
  name: 'zhiyan-cursor-dark',
  bg: '#000000',
  fg: '#CCCCCC',
  colors: { ...darkPlus.colors, 'editor.background': '#000000', 'editor.foreground': '#CCCCCC' },
};
const grammars = [
  scientificPython, javascript, typescript, jsx, tsx,
  json, jsonc, bash, sql, cpp, c,
  rust, go, java, html, css, yaml, toml, latex, r,
];
const languageNames = new Map();
const languageDefinitions = new Map();
for (const bundle of grammars) {
  for (const grammar of bundle) {
    languageDefinitions.set(grammar.name, bundle);
    languageNames.set(grammar.name, grammar.name);
    for (const alias of grammar.aliases || []) {
      languageNames.set(alias, grammar.name);
    }
  }
}
for (const alias of ['sh', 'shell', 'shellscript', 'zsh']) {
  languageNames.set(alias, 'shellscript');
}
languageNames.set('c++', 'cpp');
languageNames.set('tex', 'latex');

let highlighter = null;
const tokenCache = new Map();
const cacheCharacterLimit = 256000;
let cachedCharacters = 0;

export function codeLanguage(info = '') {
  const name = info.trim().split(/\s+/, 1)[0].toLowerCase();
  return languageNames.get(name) || 'text';
}

function rememberTokens(key, result, characters) {
  if (characters > cacheCharacterLimit) {
    return;
  }
  tokenCache.set(key, { result, characters });
  cachedCharacters += characters;
  while (tokenCache.size > 32 || cachedCharacters > cacheCharacterLimit) {
    const oldest = tokenCache.keys().next().value;
    cachedCharacters -= tokenCache.get(oldest).characters;
    tokenCache.delete(oldest);
  }
}

export function codeTokens(code, info = '') {
  const language = codeLanguage(info);
  if (language === 'text' || !code) {
    return { language, tokens: [] };
  }
  const key = language + '\0' + code;
  const cached = tokenCache.get(key);
  if (cached) {
    tokenCache.delete(key);
    tokenCache.set(key, cached);
    return cached.result;
  }
  if (!highlighter) {
    // 纯 JS 引擎离线运行，无需 WASM、远程脚本或额外 CSP 权限。
    highlighter = createHighlighterCoreSync({
      themes: [cursorCodeTheme],
      langs: [],
      engine: createJavaScriptRegexEngine({ target: 'ES2018', forgiving: true }),
    });
  }
  // 只注册实际用到的语言，空白文档和普通笔记不初始化语法引擎。
  if (!highlighter.getLoadedLanguages().includes(language)) {
    highlighter.loadLanguageSync(languageDefinitions.get(language));
  }
  const highlighted = highlighter.codeToTokens(code, { lang: language, theme: cursorCodeTheme.name });
  const result = { language, tokens: highlighted.tokens.flat() };
  rememberTokens(key, result, code.length);
  return result;
}

export function codeTokenStyle(token) {
  const styles = ['color:' + token.color];
  if (token.fontStyle & 1) {
    styles.push('font-style:italic');
  }
  if (token.fontStyle & 2) {
    styles.push('font-weight:700');
  }
  if (token.fontStyle & 4) {
    styles.push('text-decoration:underline');
  }
  return styles.join(';');
}
