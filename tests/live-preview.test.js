import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { livePreview } from '../src/editor/live-preview.js';
import { highlightExtension } from '../src/editor/highlight.js';
import { referenceExtension } from '../src/editor/references.js';
import { mathExtension } from '../src/editor/math-syntax.js';

const preview = livePreview(
  reference => ({ id: reference, title: '关联知识' }),
  () => {},
);
const extensions = [
  markdown({ base: markdownLanguage, extensions: [highlightExtension, referenceExtension, mathExtension] }),
  preview,
];
const source = String.raw`## 标题

首段 **加粗** 和 ==高亮== 以及 [[equipment]]，公式 $D_i s_i$。

$$
R = \sum_i D_i s_i
$$

| 甲 | 乙 |
| --- | --- |
| 内容 | $x_i$ |

- [ ] 任务
- 第二项

> 引用段落
> 第二行

~~~js
const value = '$x$';
~~~

末段 *强调* 和 ![说明](image.png)。`;

function describe(state) {
  const ranges = [];
  const cursor = state.field(preview).iter();
  while (cursor.value) {
    const specification = cursor.value.spec;
    const widget = specification.widget;
    ranges.push({
      from: cursor.from,
      to: cursor.to,
      class: specification.class,
      block: specification.block,
      widget: widget?.constructor.name,
      text: widget?.markdown ?? widget?.expression ?? widget?.reference,
      checked: widget?.checked,
      highlighted: widget?.highlighted,
    });
    cursor.next();
  }
  return ranges;
}

function assertMatchesFresh(state) {
  const fresh = EditorState.create({ doc: state.doc, selection: state.selection, extensions });
  assert.deepEqual(describe(state), describe(fresh));
}

test('incremental selection updates match a fresh rendering in Markdown blocks', () => {
  let state = EditorState.create({ doc: source, extensions });
  const positions = [0, 10, '加粗', '高亮', 'equipment', '$D_i', 'R =', '| 内容', '任务', '引用段落', '第二行', '强调'];
  for (const target of positions) {
    const anchor = typeof target === 'number' ? target : source.indexOf(target) + 1;
    state = state.update({ selection: { anchor } }).state;
    assertMatchesFresh(state);
  }
  state = state.update({ selection: { anchor: 10, head: source.indexOf('末段') } }).state;
  assertMatchesFresh(state);
});

test('insertions, block joins and changing fences retain correct mapped decorations', () => {
  let state = EditorState.create({ doc: source, extensions });
  const mutate = changes => {
    state = state.update({ changes }).state;
    assertMatchesFresh(state);
  };
  mutate({ from: 0, insert: '前缀段落\n\n' });
  let boundary = state.doc.toString().indexOf('\n\n');
  mutate({ from: boundary, to: boundary + 2, insert: '\n' });
  let position = state.doc.toString().indexOf('---');
  mutate({ from: position, to: position + 3, insert: '内容' });
  position = state.doc.toString().indexOf('$$');
  mutate({ from: position, to: position + 2, insert: '' });
  mutate({ from: 0, insert: '```\n' });
  mutate({ from: 0, to: 4, insert: '' });
  mutate({ from: state.doc.length, insert: '\n\n## 新标题\n\n==新高亮==' });
});


test('mixed structural edits keep incremental decorations identical to a fresh parse', () => {
  let state = EditorState.create({ doc: source, extensions });
  let seed = 20261129;
  const random = limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  };
  const insertions = ['字', '\n', '==', '$', '\n\n', '*', '[[equipment]]'];
  for (let step = 0; step < 80; step++) {
    const from = random(state.doc.length + 1);
    const to = Math.min(state.doc.length, from + random(4));
    const insert = insertions[random(insertions.length)];
    state = state.update({ changes: { from, to, insert } }).state;
    assertMatchesFresh(state);
  }
});
