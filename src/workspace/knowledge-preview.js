import { markdownParser, renderMarkdown } from '../editor/markdown.js';

const omittedBlocks = new Set(['FencedCode', 'IndentedCode', 'HTMLBlock', 'LinkReference']);
const wholeInlineNodes = new Set(['InlineMath', 'DisplayMath', 'Link', 'Autolink', 'Image', 'InlineCode', 'StrongEmphasis', 'Emphasis', 'Highlight']);

function previewBoundary(tree, block, remaining, source) {
  let end = Math.min(block.to, block.from + remaining);
  if (end === block.to || block.name === 'MathBlock') {
    return block.to;
  }
  for (let node = tree.resolveInner(end, -1); node && node !== block; node = node.parent) {
    if (wholeInlineNodes.has(node.name)) {
      end = Math.max(end, node.to);
    }
  }
  // 双括号链接的外层括号不属于 CommonMark Link 节点。
  for (const match of source.slice(block.from, block.to).matchAll(/\[\[[^\]\n]+\]\]/g)) {
    const linkStart = block.from + match.index;
    const linkEnd = linkStart + match[0].length;
    if (linkStart < end && linkEnd > end) {
      end = linkEnd;
    }
  }
  return end;
}

/** 按语法边界截取，避免公式、链接或强调标记被截断。 */
export function knowledgePreviewSource(source, limit) {
  const tree = markdownParser.parse(source);
  const blocks = [];
  let remaining = limit;
  for (let block = tree.topNode.firstChild; block && remaining > 0; block = block.nextSibling) {
    if (omittedBlocks.has(block.name)) {
      continue;
    }
    const end = previewBoundary(tree, block, remaining, source);
    blocks.push(source.slice(block.from, end));
    remaining -= end - block.from;
    if (end < block.to || (remaining <= 0 && block.nextSibling)) {
      blocks.push('…');
    }
  }
  return blocks.join('\n\n');
}

export function renderKnowledgePreview(page, limit, resolveLink) {
  const source = page.summary || page.props?.term_definition || page.body || '';
  return renderMarkdown(knowledgePreviewSource(source, limit), resolveLink, { interactive: false });
}
