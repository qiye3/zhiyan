import { searchMatchRanges } from './search-query.js';

const sourceAttributes = [
  ['data-md-from', 'data-md-to'],
  ['data-md-block-from', 'data-md-block-to'],
];

function sourceTarget(container, position) {
  let target = null;
  let width = Infinity;
  for (const element of container.querySelectorAll('[data-md-from], [data-md-block-from]')) {
    for (const [fromAttribute, toAttribute] of sourceAttributes) {
      if (!element.hasAttribute(fromAttribute)) {
        continue;
      }
      const from = Number(element.getAttribute(fromAttribute));
      const to = Number(element.getAttribute(toAttribute));
      if (from <= position && position < to && to - from < width) {
        target = element;
        width = to - from;
      }
    }
  }
  return target;
}

function matchingFragments(container, query) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const pieces = [];
  let text = '';
  while (walker.nextNode()) {
    const node = walker.currentNode;
    // KaTeX 的 MathML 与 TeX 注释供辅助技术读取，定位只使用可见文字。
    if (node.parentElement.closest('.katex-mathml, annotation, svg, script, style, .flowchart-edit')) {
      continue;
    }
    pieces.push({ node, from: text.length, to: text.length + node.textContent.length });
    text += node.textContent;
  }
  return searchMatchRanges(text, query).flatMap(({ from, to }) =>
    pieces.filter(piece => piece.from < to && piece.to > from).map(piece => ({
      node: piece.node,
      from: Math.max(from, piece.from) - piece.from,
      to: Math.min(to, piece.to) - piece.from,
    }))
  );
}

function markFragments(fragments) {
  // 同一文本节点从后向前拆分，保留前方匹配的偏移；展示顺序仍按正文排列。
  return fragments.slice().reverse().map(fragment => {
    const text = fragment.node.splitText(fragment.from);
    text.splitText(fragment.to - fragment.from);
    const mark = document.createElement('mark');
    mark.className = 'search-match';
    mark.dataset.searchMatch = '';
    text.replaceWith(mark);
    mark.append(text);
    return mark;
  }).reverse();
}

/** 搜索提示只改变当前阅读 DOM，永不写入正文或撤销历史。 */
export function createSearchLocator() {
  let marks = [];
  let located = null;
  let expiry = null;

  function clear() {
    clearTimeout(expiry);
    expiry = null;
    located?.removeAttribute('data-search-location');
    located?.classList.remove('search-location');
    located = null;
    for (const mark of marks) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent?.normalize();
    }
    marks = [];
  }

  function locate(container, query, position) {
    clear();
    if (!query) {
      return null;
    }
    const documents = container.querySelectorAll('.doc');
    let target = null;
    if (position >= 0) {
      for (const documentElement of documents) {
        target = sourceTarget(documentElement, position);
        if (target) {
          break;
        }
      }
    } else {
      target = container.querySelector('.page-head h1, .reading-toolbar h1');
    }
    if (!target) {
      return null;
    }
    let fragments = matchingFragments(target, query);
    if (!fragments.length) {
      const block = target.closest('[data-md-block-from]');
      if (block) {
        fragments = matchingFragments(block, query);
      }
    }
    marks = markFragments(fragments);
    located = marks[0] || target;
    located.dataset.searchLocation = '';
    if (!marks.length) {
      located.classList.add('search-location');
    }
    located.scrollIntoView({ block: 'center', inline: 'nearest' });
    expiry = setTimeout(clear, 1400);
    return located;
  }

  return { locate, clear };
}
