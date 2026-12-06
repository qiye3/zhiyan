import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../src/editor/markdown.js';

const source = '正文[1][2]，重复[1]，未定义[9]。\n\n[1] 第一份资料 https://example.com/one\n\n[2] 第二份资料 [官网](https://example.com/two)';

test('bare web addresses remain visible and clickable, excluding code literals', () => {
  const html = renderMarkdown('https://example.com/path\n\nwww.example.com\n\nresearch@example.com\n\n`https://example.com/code`\n\n```\nhttps://example.com/block\n```');
  assert.match(html, /href="https:\/\/example.com\/path"[^>]*>https:\/\/example.com\/path<\/a>/);
  assert.match(html, /href="https:\/\/www.example.com\/"/);
  assert.match(html, /href="mailto:research@example.com"/);
  assert.equal((html.match(/data-external-link/g) || []).length, 3);
  assert.match(html, /<code>https:\/\/example.com\/code<\/code>/);
  assert.doesNotMatch(renderMarkdown('[危险](javascript:alert(1))'), /href="javascript:/);
});

test('adjacent numeric references link to source paragraphs and have return links', () => {
  const html = renderMarkdown(source);
  assert.equal((html.match(/class="md-reference"/g) || []).length, 3);
  assert.equal((html.match(/data-md-definition=/g) || []).length, 2);
  assert.equal((html.match(/data-md-back=/g) || []).length, 2);
  assert.match(html, /未定义\[9\]/);
  assert.match(html, />https:\/\/example.com\/one<\/a>/);
  assert.match(renderMarkdown('[1](https://example.com)'), /data-external-link[^>]*>1<\/a>/);
});

test('standard footnotes preserve inline formatting and literal note markers', () => {
  const html = renderMarkdown('正文[^detail]。\n\n[^detail]: **注释** 与 [网页](https://example.com)\n    续行\n\n`[^literal]`');
  assert.equal((html.match(/data-md-definition=/g) || []).length, 1);
  assert.match(html, /<strong>注释<\/strong>/);
  assert.match(html, /data-md-jump=/);
  assert.match(html, /续行/);
  assert.match(html, /<code>\[\^literal\]<\/code>/);
});

test('numbered source lists are targets only inside bibliography headings', () => {
  const plain = renderMarkdown('正文[1]。\n\n1. 普通列表');
  assert.doesNotMatch(plain, /data-md-jump/);
  const html = renderMarkdown('正文[1][2]。\n\n## 资料来源\n\n1. [法律](https://example.com/1)\n2. 统计 https://example.com/2\n\n## 其他\n\n1. 普通列表');
  assert.equal((html.match(/data-md-jump=/g) || []).length, 2);
  assert.equal((html.match(/data-md-definition=/g) || []).length, 2);
  assert.equal((html.match(/data-external-link/g) || []).length, 2);
});

test('source mapping keeps URL text positions and highlighter references available', () => {
  const html = renderMarkdown('==正文[1]==\n\n[1] https://example.com', () => null, { sourceMap: true });
  assert.match(html, /md-highlight/);
  assert.match(html, /data-md-jump=/);
  assert.match(html, /data-md-from="[0-9]+" data-md-to="[0-9]+">https:\/\/example.com<\/span>/);
});
