import katex from 'katex';
import { markdownParser } from '../editor/markdown.js';
import { mathExpression, mathIsClosed, mathNodeNames } from '../editor/math-syntax.js';
import { renderMath } from '../editor/math.js';

const literal = new Set(['FencedCode', 'IndentedCode', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'URL', 'Escape']);

function checkFormula(text, node, report) {
  if (!mathIsClosed(node)) {
    report('mathOpen', node.from, '块级公式缺少结束标记');
    return;
  }
  const expression = mathExpression(text, node);
  try {
    renderMath(expression, node.name !== 'InlineMath', true);
  } catch (error) {
    if (!(error instanceof katex.ParseError)) {
      throw error;
    }
    report('mathError', node.from, error.message.replace(/^KaTeX parse error: /, '').slice(0, 150));
  }
}

// 使用语法树排除字面量和完整公式，保留原始偏移供跳转。
function visibleText(text, report) {
  const chunks = [];
  let offset = 0;
  const seen = new Map();
  markdownParser.parse(text).iterate({
    enter(entry) {
      const node = entry.node;
      if (node.name === 'Escape' && ['\\(', '\\['].includes(text.slice(node.from, node.to))) {
        report('inlineOpen', node.from, '反斜杠公式可能缺少结束标记');
      }
      if (node.name === 'Paragraph' && node.to - node.from >= 80) {
        const paragraph = text.slice(node.from, node.to).trim();
        if (seen.has(paragraph)) {
          const line = text.slice(0, seen.get(paragraph)).split('\n').length;
          report('repeated', node.from, '与第 ' + line + ' 行开始的段落相同');
        } else {
          seen.set(paragraph, node.from);
        }
      }
      const math = mathNodeNames.has(node.name);
      if (!math && !literal.has(node.name)) {
        return;
      }
      if (math) {
        checkFormula(text, node, report);
      } else if (node.name === 'FencedCode' && node.getChildren('CodeMark').length < 2) {
        report('codeOpen', node.from, '代码围栏缺少结束标记');
      }
      chunks.push(text.slice(offset, node.from), text.slice(node.from, node.to).replace(/[^\n]/g, ' '));
      offset = node.to;
      return false;
    },
  });
  chunks.push(text.slice(offset));
  return chunks.join('');
}

export function checkText(text, report, checkLink) {
  if (!text.trim()) {
    return;
  }
  const visible = visibleText(text, report);
  for (const match of visible.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    checkLink(text.slice(match.index + 2, match.index + match[0].length - 2), match.index, report, visible);
  }
  for (const match of visible.matchAll(/\b(?:TODO|TBD|FIXME)\b|待补充|此处省略/gi)) {
    if (match[0] === '此处省略' && !/^[。！…\s]*$/.test(visible.slice(match.index + 4).split('\n')[0])) {
      continue;
    }
    report('placeholder', match.index, '发现占位文字“' + match[0] + '”');
  }
  for (const match of visible.matchAll(/(?:可得|得到|由此推出|因此有|如下所示)[：:]?[ \t]*(?=\n(?:[ \t]*\n)*#{1,6} |\s*$)/g)) {
    // 屏蔽公式后不能把原本跟着公式的引导句误判为截断。
    const tail = text.slice(match.index + match[0].trimEnd().length).trimStart();
    if (!tail || /^#{1,6} /.test(tail)) {
      report('truncated', match.index, '句子停在推导引导语，后面可能缺少内容');
    }
  }
  for (const match of visible.matchAll(/\$\$|\$(?=[A-Za-z\\{])/g)) {
    report('inlineOpen', match.index, '疑似未闭合的公式，或定界符两侧有多余空格');
  }
  return visible;
}
