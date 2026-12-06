import test from 'node:test';
import assert from 'node:assert/strict';
import { renderKnowledgePreview, knowledgePreviewSource } from '../src/workspace/knowledge-preview.js';
import { renderMarkdown } from '../src/editor/markdown.js';

const expression = String.raw`R_{equipment} = \sum_i D_i s_i`;

test('page previews preserve heading levels, emphasis and rendered formulas with inert links', () => {
  const page = { body: `# 设备研究\n\n## 需求 $D_i$\n\n$$${expression}$$\n\n**重点** [[equipment]] [官网](https://example.com)\n\n\`\`\`js\n隐藏代码\n\`\`\`` };
  const html = renderKnowledgePreview(page, 500, () => ({ id: 'equipment', title: '半导体设备' }));
  assert.match(html, /<h1>设备研究<\/h1>/);
  assert.match(html, /<h2>需求 <span class="md-math/);
  assert.match(html, /katex-display/);
  assert.match(html, /<strong>重点<\/strong>/);
  assert.match(html, /半导体设备/);
  assert.doesNotMatch(html, /katex-error|隐藏代码|<button|<a\b|data-action|id="md-/);
  assert.match(renderKnowledgePreview({ summary: '## 明确摘要', body: '被替代正文' }, 100), /<h2>明确摘要<\/h2>/);
  assert.match(renderKnowledgePreview({ props: { term_definition: '收益 $r_i$' } }, 100), /katex/);
});

test('preview limits keep inline and display formulas whole instead of cutting LaTeX', () => {
  for (const source of [`收益 $${expression}$ 后文`, `收益 $$${expression}$$ 后文`, `$$\n${expression}\n$$\n\n后文`]) {
    const excerpt = knowledgePreviewSource(source, 12);
    assert.ok(excerpt.includes(expression), excerpt);
    const html = renderKnowledgePreview({ body: source }, 12);
    assert.match(html, /katex/);
    assert.doesNotMatch(html, /katex-error|md-math-unclosed/);
  }
  assert.ok(knowledgePreviewSource('正文'.repeat(2000), 80).length < 100);
});

test('web links have descriptive hover hints and retain safe destinations', () => {
  const html = renderMarkdown('[官网](https://example.com) https://example.com/data www.example.com research@example.com');
  assert.equal((html.match(/title="网页链接：/g) || []).length, 3);
  assert.match(html, /title="邮件链接：mailto:research@example.com"/);
  assert.doesNotMatch(renderMarkdown('[伪链接](javascript:alert(1))'), /网页链接|href=/);
});
