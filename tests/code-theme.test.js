import test from 'node:test';
import assert from 'node:assert/strict';
import { cursorCodeTheme, codeTokens, codeLanguage } from '../src/editor/code-theme.js';
import { renderMarkdown } from '../src/editor/markdown.js';

function colorOf(tokens, text) {
  return tokens.find(token => token.content === text)?.color.toUpperCase();
}

test('Python uses Cursor Dark+ token colors with a pure black canvas', () => {
  const source = '# 研究示例\ndef revenue(price):\n    return "sales" + str(12)';
  const result = codeTokens(source, 'py');
  assert.equal(cursorCodeTheme.bg, '#000000');
  assert.equal(result.language, 'python');
  assert.equal(colorOf(result.tokens, '# 研究示例'), '#6A9955');
  assert.equal(colorOf(result.tokens, 'def'), '#569CD6');
  assert.equal(colorOf(result.tokens, 'revenue'), '#DCDCAA');
  assert.equal(colorOf(result.tokens, 'return'), '#C586C0');
  assert.equal(colorOf(result.tokens, '"sales"'), '#CE9178');
  assert.equal(colorOf(result.tokens, '12'), '#B5CEA8');
  for (const token of result.tokens) {
    assert.equal(source.slice(token.offset, token.offset + token.content.length), token.content);
  }
});

test('multiline strings retain grammar state and code text including CRLF stays literal', () => {
  const source = 'message = """first\r\nreturn 3\r\nlast"""\r\nreturn 4';
  const tokens = codeTokens(source, 'python').tokens;
  const embeddedReturn = tokens.find(token => token.content.includes('return 3'));
  assert.equal(embeddedReturn.color.toUpperCase(), '#CE9178');
  assert.equal(tokens.find(token => token.offset === source.lastIndexOf('return')).color.toUpperCase(), '#C586C0');
  for (const token of tokens) {
    assert.equal(source.slice(token.offset, token.offset + token.content.length), token.content);
  }
  const html = renderMarkdown('```html\n<script>alert("x")</script>\n```');
  assert.match(html, /data-code-language="html"/);
  assert.match(html, /class="code-token"/);
  assert.doesNotMatch(html, /<script|data-action=/);
  const plain = renderMarkdown('```unknown-language\n[[page]] **literal** <unsafe>\n```');
  assert.match(plain, /data-code-language="text"/);
  assert.match(plain, /\[\[page\]\] \*\*literal\*\* &lt;unsafe&gt;/);
});

test('common fenced languages and aliases share the same highlighter', () => {
  const examples = {
    javascript: 'export const count = 12;', typescript: 'const count: number = 12;',
    jsx: 'const element = <div>hello</div>;', tsx: 'const element: JSX.Element = <div/>;',
    json: '{"count":12}', jsonc: '// comment\n{"count":12}',
    bash: 'echo "$HOME"', sql: 'SELECT id FROM company WHERE id = 12;',
    cpp: '#include <vector>\nint main() { return 12; }', c: '#include <stdio.h>\nint main(void) { return 12; }',
    rust: 'fn main() { let count = 12; }', go: 'package main\nfunc main() { count := 12 }',
    java: 'class Main { int count = 12; }', html: '<div id="count">12</div>',
    css: '.count { color: red; }', yaml: 'count: 12', toml: 'count = 12',
    latex: '\\frac{a}{b}', r: 'count <- c(1, 2, 3)',
  };
  for (const [language, source] of Object.entries(examples)) {
    const { tokens } = codeTokens(source, language);
    assert.ok(new Set(tokens.map(token => token.color)).size > 1, language);
  }
  for (const alias of ['sh', 'shell', 'zsh']) {
    assert.equal(codeLanguage(alias), 'shellscript');
  }
  assert.equal(codeLanguage('C++ title="sample"'), 'cpp');
  assert.equal(codeLanguage('not-a-language'), 'text');
});
