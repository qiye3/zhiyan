import { tags } from '@lezer/highlight';

export const mathNodeNames = new Set(['MathBlock', 'InlineMath', 'DisplayMath']);

function closingDelimiter(text, start, delimiter) {
  for (let position = start; position < text.length; position++) {
    if (text.startsWith(delimiter, position) && text[position - 1] !== '$'
        && text[position + delimiter.length] !== '$') {
      return position;
    }
    if (text[position] === '\\') {
      position++;
    }
  }
  return -1;
}

function blockClosingMark(line) {
  if (line.indent >= line.baseIndent + 4) {
    return null;
  }
  if (line.text.startsWith('$$', line.pos) && line.text[line.pos + 2] !== '$') {
    return '$$';
  }
  return line.text.startsWith('\\[', line.pos) ? '\\]' : null;
}

function parseMathBlock(context, line) {
  const closingMark = blockClosingMark(line);
  if (!closingMark) {
    return false;
  }
  const from = context.lineStart + line.pos;
  const children = [context.elt('MathMark', from, from + 2)];
  let contentStart = line.pos + 2;
  let to = from + 2;
  do {
    const closing = closingDelimiter(line.text, contentStart, closingMark);
    const closed = closing >= 0 && !line.text.slice(closing + 2).trim();
    if (closing >= 0 && !closed && children.length === 1) {
      // 同一行还有正文时，交给行内解析，不能把后面的段落吞入公式块。
      return false;
    }
    if (children.length > 1) {
      children.push(...line.markers);
    }
    children.push(context.elt('MathText', context.lineStart + contentStart,
      context.lineStart + (closed ? closing : line.text.length)));
    to = context.lineStart + line.text.length;
    if (closed) {
      children.push(context.elt('MathMark', context.lineStart + closing, context.lineStart + closing + 2));
      context.nextLine();
      break;
    }
    if (!context.nextLine()) {
      break;
    }
    contentStart = line.basePos;
  } while (true);
  context.addElement(context.elt('MathBlock', from, to, children));
  return true;
}

function parseInlineMath(context, character, position) {
  let delimiter;
  let closingMark;
  if (character === 36 && context.char(position - 1) !== 36) {
    delimiter = context.char(position + 1) === 36 ? '$$' : '$';
    closingMark = delimiter;
  } else if (character === 92 && [40, 91].includes(context.char(position + 1))) {
    delimiter = context.char(position + 1) === 40 ? '\\(' : '\\[';
    closingMark = delimiter === '\\(' ? '\\)' : '\\]';
  } else {
    return -1;
  }
  const remaining = context.slice(position + delimiter.length, context.end);
  if (delimiter === '$' && (!remaining || /^\s/.test(remaining))) {
    return -1;
  }
  const closing = closingDelimiter(remaining, 0, closingMark);
  if (closing < 0 || remaining.slice(0, closing).includes('\n')) {
    return -1;
  }
  if (delimiter === '$' && (/\s/.test(remaining[closing - 1])
      || /\d/.test(remaining[closing + 1] || ''))) {
    return -1;
  }
  const contentFrom = position + delimiter.length;
  const contentTo = contentFrom + closing;
  const to = contentTo + delimiter.length;
  const inline = delimiter === '$' || delimiter === '\\(';
  return context.addElement(context.elt(inline ? 'InlineMath' : 'DisplayMath', position, to, [
    context.elt('MathMark', position, contentFrom),
    context.elt('MathText', contentFrom, contentTo),
    context.elt('MathMark', contentTo, to),
  ]));
}

// 公式内容作为独立节点，防止下划线、方括号和换行先被 Markdown 改写。
export const mathExtension = {
  defineNodes: [
    { name: 'MathBlock', block: true },
    'InlineMath',
    'DisplayMath',
    'MathText',
    { name: 'MathMark', style: tags.processingInstruction },
  ],
  parseBlock: [{
    name: 'MathBlock',
    before: 'FencedCode',
    parse: parseMathBlock,
    endLeaf: (_context, line) => !!blockClosingMark(line),
  }],
  // 必须先于 Escape 识别，否则 AI 常用的反斜杠定界符会被当成转义字符吃掉。
  parseInline: [{ name: 'InlineMath', before: 'Escape', parse: parseInlineMath }],
};

export function mathIsClosed(node) {
  return node.lastChild?.name === 'MathMark' && node.lastChild.from !== node.firstChild.from;
}

export function mathExpression(source, node) {
  return node.getChildren('MathText').map(child => source.slice(child.from, child.to)).join('\n').trim();
}
