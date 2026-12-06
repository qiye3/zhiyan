import { markdownParser } from './markdown.js';

function sourceOffset(element, container, offset, atEnd) {
  const from = Number(element.dataset.mdFrom);
  const to = Number(element.dataset.mdTo);
  if (!element.contains(container)) {
    return atEnd ? to : from;
  }
  const prefix = document.createRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(container, offset);
  const length = prefix.toString().length;
  if (length === 0) {
    return from;
  }
  if (length === element.textContent.length) {
    return to;
  }
  // 转义、实体和知识链接按原始语法整体处理，避免切断永久引用或转义序列。
  if (element.textContent.length !== to - from || element.querySelector('button, .missing-link, .md-reference')) {
    return atEnd ? to : from;
  }
  return from + length;
}

export function readingSelection(container, selection) {
  if (selection.isCollapsed || !selection.rangeCount) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null;
  }
  const ranges = [];
  for (const element of container.querySelectorAll('[data-md-from]')) {
    if (!range.intersectsNode(element) || !element.textContent.trim()) {
      continue;
    }
    const from = sourceOffset(element, range.startContainer, range.startOffset, false);
    const to = sourceOffset(element, range.endContainer, range.endOffset, true);
    if (from < to) {
      ranges.push({ from, to, highlighted: !!element.closest('.md-highlight') });
    }
  }
  if (!ranges.length) {
    return null;
  }
  const highlightedRanges = [...container.querySelectorAll('.md-highlight [data-md-from]')].map(element => ({
    from: Number(element.dataset.mdFrom),
    to: Number(element.dataset.mdTo),
  }));
  return { ranges, highlightedRanges, range: range.cloneRange() };
}

function highlightNodes(source) {
  const highlights = [];
  markdownParser.parse(source).iterate({
    enter(reference) {
      if (reference.name === 'Highlight') {
        highlights.push(reference.node);
      }
    },
  });
  return highlights;
}

function replaceRanges(source, changes) {
  let result = source;
  for (const change of changes.sort((left, right) => right.from - left.from)) {
    result = result.slice(0, change.from) + change.insert + result.slice(change.to);
  }
  return result;
}

function mergeTextRanges(source, ranges) {
  const merged = [];
  for (const range of ranges) {
    const text = source.slice(range.from, range.to);
    const from = range.from + text.length - text.trimStart().length;
    const to = range.to - (text.length - text.trimEnd().length);
    if (from >= to) {
      continue;
    }
    const previous = merged.at(-1);
    if (previous && previous.to >= from) {
      previous.to = Math.max(previous.to, to);
    } else {
      merged.push({ from, to });
    }
  }
  return merged;
}

function remainingTextRanges(range, selectedRanges) {
  const remaining = [];
  let position = range.from;
  for (const selected of selectedRanges) {
    if (selected.from >= range.to || selected.to <= position) {
      continue;
    }
    if (selected.from > position) {
      remaining.push({ from: position, to: selected.from });
    }
    position = Math.min(range.to, selected.to);
  }
  if (position < range.to) {
    remaining.push({ from: position, to: range.to });
  }
  return remaining;
}

function removeSelectedHighlights(source, selection, highlights) {
  const changes = [];
  for (const highlight of highlights) {
    const selectedRanges = selection.ranges.filter(range => range.from < highlight.to && range.to > highlight.from);
    if (!selectedRanges.length) {
      continue;
    }
    changes.push({ from: highlight.from, to: highlight.firstChild.to, insert: '' });
    changes.push({ from: highlight.lastChild.from, to: highlight.to, insert: '' });
    const textRanges = selection.highlightedRanges.filter(range => range.from >= highlight.from && range.to <= highlight.to);
    const remaining = textRanges.flatMap(range => remainingTextRanges(range, selectedRanges));
    for (const range of mergeTextRanges(source, remaining)) {
      changes.push({ ...range, insert: '==' + source.slice(range.from, range.to) + '==' });
    }
  }
  return replaceRanges(source, changes);
}

function expandAdjacentHighlights(range, highlights) {
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const highlight of highlights) {
      if (highlight.to < range.from || highlight.from > range.to) {
        continue;
      }
      const from = Math.min(range.from, highlight.from);
      const to = Math.max(range.to, highlight.to);
      expanded ||= from !== range.from || to !== range.to;
      Object.assign(range, { from, to });
    }
  }
  return range;
}

function wrapHighlightedRange(source, range, highlights) {
  const delimiters = [];
  for (const highlight of highlights) {
    if (highlight.from >= range.from && highlight.to <= range.to) {
      delimiters.push({ from: highlight.from - range.from, to: highlight.firstChild.to - range.from, insert: '' });
      delimiters.push({ from: highlight.lastChild.from - range.from, to: highlight.to - range.from, insert: '' });
    }
  }
  const content = replaceRanges(source.slice(range.from, range.to), delimiters);
  return { ...range, insert: '==' + content + '==' };
}

export function changeReadingHighlight(source, selection, remove) {
  const highlights = highlightNodes(source);
  if (remove) {
    return removeSelectedHighlights(source, selection, highlights);
  }
  const selectedRanges = selection.ranges.filter(range => !range.highlighted);
  const additions = mergeTextRanges(source, selectedRanges);
  // 相邻高亮合并，防止生成连续四个等号而失去语法含义。
  const expanded = additions.map(range => expandAdjacentHighlights(range, highlights));
  const changes = mergeTextRanges(source, expanded).map(range => wrapHighlightedRange(source, range, highlights));
  return replaceRanges(source, changes);
}
