import test from 'node:test';
import assert from 'node:assert/strict';
import { imageUrl } from '../src/editor/images.js';
import { renderMarkdown } from '../src/editor/markdown.js';

test('images render local assets and network references while rejecting executable sources', () => {
  for (const source of ['https://example.com/a.png', 'zhiyan-image://localhost/image-123-0', 'data:image/png;base64,iVBORw0KGgo=']) {
    assert.match(renderMarkdown('![说明](' + source + ')'), /<img class="md-image"/);
  }
  for (const source of ['javascript:alert(1)', 'file:///etc/passwd', 'data:image/svg+xml;base64,PHN2Zz4=', 'zhiyan-image://localhost/../private']) {
    assert.equal(imageUrl(source), null);
  }
  assert.doesNotMatch(renderMarkdown('![<script>](bad.png)'), /<img|<script>/);
});
