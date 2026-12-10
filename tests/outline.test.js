import test from 'node:test';
import assert from 'node:assert/strict';
import { documentOutline } from '../src/workspace/outline.js';

test('大纲按源码位置区分同名标题，并支持两种 Markdown 标题', () => {
  const source = '# 总览\r\n\r\n## 同名\r\n\r\n正文\r\n\r\n## 同名 ###\r\n\r\n下划线标题\r\n===\r\n';
  const headings = documentOutline(source);
  assert.deepEqual(headings.map(heading => [heading.title, heading.level]), [['总览', 1], ['同名', 2], ['同名', 2], ['下划线标题', 1]]);
  assert.equal(headings[2].from, source.indexOf('## 同名 ###'));
});

test('大纲忽略代码与公式里的井号', () => {
  const source = '```python\n# 代码注释\n```\n\n~~~md\n## 代码示例\n~~~\n\n$$\n# 公式内容\n$$\n\n### 正文标题';
  assert.deepEqual(documentOutline(source).map(heading => heading.title), ['正文标题']);
});
