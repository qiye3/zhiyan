import { changeReadingHighlight } from '../src/editor/reading-highlight.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, knowledgeReferences } from '../src/editor/markdown.js';

const resolveLink = reference => reference === 'equipment'
  ? { id: reference, title: '半导体设备' } : null;

test('highlight syntax nests with emphasis, links, headings, lists and tables', () => {
  const source = [
    '## ==标题==',
    '',
    '- ==**重点**==，**==加粗高亮==**，==[[equipment]]==',
    '',
    '[==资料==](https://example.com/==path==)',
    '',
    '| 项目 |',
    '| --- |',
    '| ==表格== |',
  ].join('\n');
  const html = renderMarkdown(source, resolveLink);
  assert.match(html, /<h2><mark class="md-highlight">标题<\/mark><\/h2>/);
  assert.match(html, /<mark class="md-highlight"><strong>重点<\/strong><\/mark>/);
  assert.match(html, /<strong><mark class="md-highlight">加粗高亮<\/mark><\/strong>/);
  assert.match(html, /<mark class="md-highlight"><button class="link-btn" data-knowledge-id="equipment" data-action="go:equipment">半导体设备<\/button><\/mark>/);
  assert.match(html, /href="https:\/\/example.com\/==path=="[^>]*><mark class="md-highlight">资料<\/mark>/);
  assert.match(html, /<td><mark class="md-highlight">表格<\/mark><\/td>/);
  assert.deepEqual(knowledgeReferences(source), ['equipment']);
});

test('literal, escaped, unmatched and longer equals sequences stay unhighlighted', () => {
  for (const source of [
    '\\==转义==', '==未闭合', '===三个===', '====四个====', '== 空白 ==',
    '`==行内代码==`', '```md\n==代码块==\n```', '    ==缩进代码==',
    '<span title="==属性==">原样</span>', '<script>==脚本==</script>',
    '[原样](https://example.com/==path==)',
  ]) {
    assert.doesNotMatch(renderMarkdown(source), /<mark/, source);
  }
  assert.equal(renderMarkdown('\\==转义=='), '<p>==转义==</p>');
  assert.match(renderMarkdown('==<img src=x onerror=alert(1)>=='), /&lt;img/);
  assert.doesNotMatch(renderMarkdown('==<img src=x onerror=alert(1)>=='), /<img/);
});


function selection(ranges, highlightedRanges = []) {
  return { ranges: ranges.map(range => ({ highlighted: false, ...range })), highlightedRanges };
}

test('reading adds highlight without rewriting inline syntax, links or line endings', () => {
  const source = '**盈利质量** 与 [[equipment]]\r\n\r\n下一段';
  const linkedFrom = source.indexOf('[[');
  const changed = changeReadingHighlight(source, selection([
    { from: 2, to: 6 },
    { from: linkedFrom, to: linkedFrom + '[[equipment]]'.length },
  ]), false);
  assert.equal(changed, '**==盈利质量==** 与 ==[[equipment]]==\r\n\r\n下一段');
  assert.match(renderMarkdown(changed, resolveLink), /<strong><mark class="md-highlight">盈利质量/);
  assert.deepEqual(knowledgeReferences(changed), ['equipment']);
  assert.equal(changeReadingHighlight('注意==**重点**==。', selection([]), false), '注意==**重点**==。');
  assert.match(renderMarkdown('注意==**重点**==。'), /<mark class="md-highlight"><strong>重点/);
});

test('reading cancels part of a highlight while retaining surrounding emphasis', () => {
  const source = '==**现金流**==';
  assert.equal(changeReadingHighlight(source, selection([
    { from: 5, to: 6, highlighted: true },
  ], [{ from: 4, to: 7 }]), true), '**==现==金==流==**');
  assert.equal(changeReadingHighlight(source, selection([
    { from: 4, to: 7, highlighted: true },
  ], [{ from: 4, to: 7 }]), true), '**现金流**');
});

test('reading merges adjacent new and existing highlights', () => {
  assert.equal(changeReadingHighlight('==现金==流', selection([{ from: 6, to: 7 }]), false), '==现金流==');
  assert.equal(changeReadingHighlight('现==金流==', selection([{ from: 0, to: 1 }]), false), '==现金流==');
  assert.equal(changeReadingHighlight('==甲==乙==丙==', selection([{ from: 5, to: 6 }]), false), '==甲乙丙==');
  assert.equal(changeReadingHighlight('a\\*b', selection([{ from: 0, to: 1 }, { from: 1, to: 3 }, { from: 3, to: 4 }]), false), '==a\\*b==');
});
