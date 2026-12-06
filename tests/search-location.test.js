import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../src/editor/markdown.js';

test('source-mapped reading retains locations for rendered formulas, code and headings', () => {
  const source = '## 标题\n\n公式 $x_i$ 与 ==原有高亮==。\n\n```python\nresult = np.linalg.solve(A, b)\n```\n\n$$\\sum_i x_i$$';
  const html = renderMarkdown(source, () => null, { sourceMap: true });
  assert.match(html, /<h2 data-md-block-from="0" data-md-block-to="5">/);
  assert.match(html, /<pre data-md-block-from="\d+" data-md-block-to="\d+" class="md-code"/);
  assert.match(html, /<span data-md-block-from="\d+" data-md-block-to="\d+" class="md-math md-math-inline"/);
  assert.match(html, /<div data-md-block-from="\d+" data-md-block-to="\d+" class="md-math md-math-block"/);
  assert.match(html, /class="md-highlight" data-highlight-from=/);
  assert.doesNotMatch(html, /katex-error|search-match/);
  assert.doesNotMatch(renderMarkdown(source), /data-md-block-from/);
});
