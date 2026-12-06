import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownParser, renderMarkdown, knowledgeReferences } from '../src/editor/markdown.js';
import { mathExpression } from '../src/editor/math-syntax.js';

test('display formulas keep TeX commands and render subscript, sum and accessible MathML', () => {
  const expression = String.raw`R_{equipment} \approx \sum_i D_i s_i`;
  const source = '$$ ' + expression + ' $$';
  const node = markdownParser.parse(source).topNode.firstChild;
  assert.equal(node.name, 'MathBlock');
  assert.equal(mathExpression(source, node), expression);
  const html = renderMarkdown(source);
  assert.match(html, /class="md-math md-math-block"/);
  assert.match(html, /class="katex-display"/);
  assert.match(html, /<math[^>]+display="block"/);
  assert.match(html, /<msub>/);
  assert.match(html, /<mo>∑<\/mo>/);
  assert.doesNotMatch(html, /<em>|katex-error/);
});

test('multi-line formulas include matrices, blank lines and quote context without parsing Markdown', () => {
  const source = String.raw`上文
$$
\begin{aligned}
R &= \sum_i D_i s_i \\

M &= \begin{bmatrix}1 & 2 \\ 3 & 4\end{bmatrix}
\end{aligned}
$$
下文 **加粗**`;
  const html = renderMarkdown(source);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 1);
  assert.match(html, /<p>下文 <strong>加粗<\/strong><\/p>/);
  assert.doesNotMatch(html, /katex-error/);
  const quoted = '> $$\n> x_i = 2\n> $$\n\n尾段';
  assert.doesNotMatch(renderMarkdown(quoted), /katex-error/);
  assert.match(renderMarkdown(quoted), /<p>尾段<\/p>/);
});

test('inline formulas coexist with highlights and tables while literal content and prices remain literal', () => {
  const html = renderMarkdown(String.raw`==收益 $r_i$==，显示 $$x^2$$。

| 参数 | 公式 |
| --- | --- |
| 收益 | $\frac{a}{b}$ |`);
  assert.equal((html.match(/class="katex-mathml"/g) || []).length, 3);
  assert.match(html, /<mark class="md-highlight">收益 <span class="md-math/);
  for (const literal of [
    '`$x_i$`',
    '```latex\n$$x_i$$\n```',
    '    $$x_i$$',
    String.raw`\$x_i\$`,
    '$100 和 $200',
    '[价格](https://example.com/$x$)',
  ]) {
    assert.doesNotMatch(renderMarkdown(literal), /class="katex/, literal);
  }
  assert.deepEqual(knowledgeReferences('$[[formula]]$\n\n[[actual]]'), ['actual']);
});

test('invalid and incomplete formulas remain readable and untrusted TeX cannot create actions', () => {
  const invalid = renderMarkdown(String.raw`$$\frac{a}$$`);
  assert.match(invalid, /katex-error/);
  assert.doesNotMatch(invalid, /<script/);
  assert.equal(renderMarkdown('未闭合 $x'), '<p>未闭合 $x</p>');
  assert.match(renderMarkdown('$$\nx < 2'), /x &lt; 2/);
  const untrusted = renderMarkdown(String.raw`$\href{https://example.com}{link}$ $\includegraphics{https://example.com/x.png}$`);
  assert.doesNotMatch(untrusted, /<a\b|<img\b/);
});
