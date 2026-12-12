import { parser, GFM } from '@lezer/markdown';
import { highlightExtension } from './highlight.js';
import { mathExtension, mathNodeNames, mathIsClosed, mathExpression } from './math-syntax.js';
import { renderMath } from './math.js';
import { codeTokens, codeTokenStyle } from './code-theme.js';
import { imageUrl } from './images.js';
import { parseFlowchart, renderFlowchart } from './flowchart.js';
import { referenceExtension, documentReferences } from './references.js';
import { knowledgeReferenceTarget, resolveKnowledgeReference, knowledgeReferenceLabel } from './knowledge-reference.js';

export const markdownParser = parser.configure([GFM, highlightExtension, referenceExtension, mathExtension]);
const hiddenMarkers = new Set([
  'HeaderMark', 'EmphasisMark', 'StrikethroughMark', 'HighlightMark', 'LinkMark',
  'QuoteMark', 'ListMark', 'CodeMark', 'TableDelimiter', 'URL', 'LinkTitle',
]);
const literalNodes = new Set(['FencedCode', 'IndentedCode', 'InlineCode', 'HTMLBlock', 'HTMLTag']);
const mappedBlocks = new Set([
  'Paragraph', 'FencedCode', 'IndentedCode', 'Table', 'ListItem', 'Blockquote',
  'MathBlock', 'InlineMath', 'DisplayMath', 'Image',
]);

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export function externalUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function externalLinkTitle(url) {
  return (url.startsWith('mailto:') ? '邮件链接：' : '网页链接：') + url;
}

export function knowledgeReferenceMatches(source) {
  if (!source.includes('[[')) {
    return [];
  }
  const excluded = [];
  markdownParser.parse(source).iterate({
    enter(node) {
      if (literalNodes.has(node.name) || mathNodeNames.has(node.name)) {
        excluded.push([node.from, node.to]);
        return false;
      }
    },
  });
  return [...source.matchAll(/\[\[([^\]\n]+)\]\]/g)]
    .filter(match => !excluded.some(([from, to]) => match.index >= from && match.index < to));
}

export function knowledgeReferences(source) {
  return knowledgeReferenceMatches(source).map(match => knowledgeReferenceTarget(match[1]));
}

function renderCodeBlock(code, info = '') {
  const highlighted = codeTokens(code, info);
  let html = '';
  let position = 0;
  for (const token of highlighted.tokens) {
    html += escapeHtml(code.slice(position, token.offset));
    html += `<span class="code-token" style="${codeTokenStyle(token)}">${escapeHtml(token.content)}</span>`;
    position = token.offset + token.content.length;
  }
  html += escapeHtml(code.slice(position));
  return `<pre class="md-code" data-code-language="${highlighted.language}"><code>${html}</code></pre>`;
}

export function renderMarkdown(source, resolveLink = () => null, { sourceMap = false, interactive = true } = {}) {
  const tree = markdownParser.parse(source);
  const references = documentReferences(source, tree);

  function mappedText(from, to, html) {
    if (!sourceMap || from === to) {
      return html;
    }
    return `<span data-md-from="${from}" data-md-to="${to}">${html}</span>`;
  }

  function text(from, to, literal = false) {
    const value = source.slice(from, to);
    if (literal) {
      return escapeHtml(value);
    }
    let result = '';
    let position = 0;
    for (const match of value.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
      result += mappedText(from + position, from + match.index, escapeHtml(value.slice(position, match.index)));
      const parsed = resolveKnowledgeReference(match[1], resolveLink);
      const target = parsed.page;
      const title = escapeHtml(knowledgeReferenceLabel(parsed, target));
      const sectionAttribute = parsed.section ? ` data-knowledge-section="${escapeHtml(parsed.section)}"` : '';
      const label = target && interactive
        ? `<button class="link-btn" data-knowledge-id="${escapeHtml(target.id)}"${sectionAttribute} data-action="go:${escapeHtml(target.id)}">${title}</button>`
        : `<span class="${target ? 'link-btn' : 'missing-link'}">${title}</span>`;
      result += mappedText(from + match.index, from + match.index + match[0].length, label);
      position = match.index + match[0].length;
    }
    return result + mappedText(from + position, to, escapeHtml(value.slice(position)));
  }

  function children(node, literal = false, start = node.from) {
    let result = '';
    let position = start;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      // CommonMark 将 [[标识]] 的内层识别为 Link，连同外层括号一起消费。
      const knowledgeLink = child.name === 'Link'
        && source[child.from - 1] === '[' && source[child.to] === ']';
      if (!literal && knowledgeLink) {
        result += text(position, child.from - 1);
        result += text(child.from - 1, child.to + 1);
        position = child.to + 1;
        continue;
      }
      if (child.to <= position) {
        continue;
      }
      result += text(position, child.from, literal);
      result += render(child);
      position = child.to;
    }
    return result + text(position, node.to, literal);
  }

  function referenceBacklink(definition) {
    if (!interactive || !definition.references.length) {
      return '';
    }
    return `<a class="md-reference-back" href="#md-citation-${definition.references[0]}" data-md-back="${definition.from}" aria-label="返回正文引用">返回正文</a>`;
  }

  function render(node) {
    const html = renderNode(node);
    const mapped = mappedBlocks.has(node.name) || /^(?:ATX|Setext)Heading[1-6]$/.test(node.name);
    if (!sourceMap || !mapped) {
      return html;
    }
    // 保留块级源码位置，公式或代码经过渲染后仍可从搜索片段定位。
    return html.replace(/^<([a-z][\w-]*)(?=[\s>])/i, `<$1 data-md-block-from="${node.from}" data-md-block-to="${node.to}"`);
  }

  function renderNode(node) {
    if (mathNodeNames.has(node.name)) {
      if (!mathIsClosed(node)) {
        return '<div class="md-math-unclosed">' + escapeHtml(source.slice(node.from, node.to)) + '</div>';
      }
      const displayMode = node.name !== 'InlineMath';
      const block = node.name === 'MathBlock';
      const tag = block ? 'div' : 'span';
      const className = block ? 'md-math-block' : 'md-math-inline';
      const displayClass = displayMode && !block ? ' md-math-display' : '';
      return `<${tag} class="md-math ${className}${displayClass}">${renderMath(mathExpression(source, node), displayMode)}</${tag}>`;
    }
    const definition = references.byPosition.get(node.from);
    if (definition && ['Paragraph', 'LinkReference', 'ListItem'].includes(node.name)) {
      const attributes = interactive ? `id="md-source-${node.from}" data-md-definition="${node.from}" class="md-reference-definition"` : 'class="md-reference-definition"';
      const backlink = referenceBacklink(definition);
      if (node.name === 'ListItem') {
        return `<li ${attributes}>${children(node)}${backlink}</li>`;
      }
      return `<p ${attributes}><span class="md-reference-label">[${escapeHtml(definition.label)}]</span> ${children(node, false, definition.contentFrom)} ${backlink}</p>`;
    }
    if (node.name === 'Citation') {
      const key = source.slice(node.from + 1, node.to - 1);
      const target = references.definitions.get(key);
      if (!target) {
        return mappedText(node.from, node.to, escapeHtml(source.slice(node.from, node.to)));
      }
      const label = escapeHtml(target.label);
      if (!interactive) {
        return `<sup>[${label}]</sup>`;
      }
      const link = `<sup><a class="md-reference" id="md-citation-${node.from}" href="#md-source-${target.from}" data-md-jump="${target.from}" data-md-origin="${node.from}" aria-label="查看资料 ${label}">[${label}]</a></sup>`;
      return mappedText(node.from, node.to, link);
    }
    if (node.name === 'URL') {
      if (['Link', 'Image'].includes(node.parent.name)) {
        return '';
      }
      const raw = source.slice(node.from, node.to);
      const value = raw.replace(/[。！？、，；：）】》]+$/, '');
      let destination = value;
      if (value.startsWith('www.')) {
        destination = 'https://' + value;
      } else if (!value.includes(':') && value.includes('@')) {
        destination = 'mailto:' + value;
      }
      const url = externalUrl(destination);
      const label = mappedText(node.from, node.from + value.length, escapeHtml(value));
      const suffix = mappedText(node.from + value.length, node.to, escapeHtml(raw.slice(value.length)));
      return (url && interactive ? `<a href="${escapeHtml(url)}" title="${escapeHtml(externalLinkTitle(url))}" data-external-link rel="noopener noreferrer">${label}</a>` : label) + suffix;
    }
    const heading = node.name.match(/^(?:ATX|Setext)Heading([1-6])$/);
    if (heading) {
      return `<h${heading[1]}>${children(node).trim()}</h${heading[1]}>`;
    }
    if (node.name === 'Escape') {
      return mappedText(node.from, node.to, escapeHtml(source.slice(node.from + 1, node.to)));
    }
    if (node.name === 'Entity') {
      return mappedText(node.from, node.to, source.slice(node.from, node.to));
    }
    if (hiddenMarkers.has(node.name)) {
      return '';
    }
    if (node.name === 'FencedCode') {
      const content = node.getChild('CodeText');
      const info = node.getChild('CodeInfo');
      if (info && source.slice(info.from, info.to).trim() === 'zhiyan-flowchart' && content) {
        if (!interactive) {
          return '';
        }
        try {
          const graph = parseFlowchart(source.slice(content.from, content.to));
          return `<div class="flowchart-preview" data-flowchart-from="${node.from}">${renderFlowchart(graph)}<button class="flowchart-edit" data-edit-flowchart="${node.from}" title="编辑流程图" aria-label="编辑流程图">✎</button></div>`;
        } catch {
          // 无效图形保留源码，避免导入内容被静默丢弃。
        }
      }
      return renderCodeBlock(content ? source.slice(content.from, content.to) : '', info ? source.slice(info.from, info.to) : '');
    }
    if (node.name === 'IndentedCode') {
      return renderCodeBlock(source.slice(node.from, node.to).replace(/^ {4}/gm, ''));
    }
    if (node.name === 'InlineCode') {
      const value = source.slice(node.from, node.to).replace(/^`+|`+$/g, '');
      return `<code>${escapeHtml(value)}</code>`;
    }
    if (node.name === 'Link' || node.name === 'Autolink') {
      const destination = node.getChild('URL');
      const url = destination && externalUrl(source.slice(destination.from, destination.to));
      const label = node.name === 'Autolink' && destination
        ? mappedText(destination.from, destination.to, escapeHtml(source.slice(destination.from, destination.to))) : children(node);
      return url && interactive ? `<a href="${escapeHtml(url)}" title="${escapeHtml(externalLinkTitle(url))}" data-external-link rel="noopener noreferrer">${label}</a>` : label;
    }
    if (node.name === 'Highlight') {
      const position = sourceMap ? ` data-highlight-from="${node.from}" data-highlight-to="${node.to}"` : '';
      return `<mark class="md-highlight"${position}>${children(node)}</mark>`;
    }
    if (node.name === 'Image') {
      const alt = source.slice(node.from, node.to).match(/^!\[([^\]]*)\]/)?.[1] || '图片';
      const destination = node.getChild('URL');
      const url = destination && imageUrl(source.slice(destination.from, destination.to));
      if (!interactive) {
        return escapeHtml(alt);
      }
      return url
        ? `<img class="md-image" src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
        : `<span class="md-image-placeholder">图片：${escapeHtml(alt)}</span>`;
    }
    if (node.name === 'TaskMarker') {
      const checked = source.slice(node.from, node.to).toLowerCase() === '[x]';
      return `<input type="checkbox" disabled aria-label="任务状态" ${checked ? 'checked' : ''}>`;
    }
    if (node.name === 'HorizontalRule') {
      return '<hr>';
    }
    if (node.name === 'HardBreak') {
      return '<br>';
    }
    if (node.name === 'Table') {
      const header = node.getChild('TableHeader');
      const rows = node.getChildren('TableRow');
      return `<table><thead>${header ? render(header) : ''}</thead><tbody>${rows.map(render).join('')}</tbody></table>`;
    }
    if (node.name === 'TableHeader' || node.name === 'TableRow') {
      const tag = node.name === 'TableHeader' ? 'th' : 'td';
      return '<tr>' + node.getChildren('TableCell').map(cell => `<${tag}>${children(cell)}</${tag}>`).join('') + '</tr>';
    }
    if (literalNodes.has(node.name)) {
      return text(node.from, node.to, true);
    }
    const tags = {
      Paragraph: 'p', BulletList: 'ul', OrderedList: 'ol', ListItem: 'li',
      Blockquote: 'blockquote', StrongEmphasis: 'strong', Emphasis: 'em', Strikethrough: 'del',
    };
    const tag = tags[node.name];
    return tag ? `<${tag}>${children(node)}</${tag}>` : children(node);
  }

  return render(tree.topNode);
}
