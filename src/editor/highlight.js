import { tags } from '@lezer/highlight';

const highlightDelimiter = { resolve: 'Highlight', mark: 'HighlightMark' };

// 阅读与编辑共用语法树，转义、代码和链接地址沿用 Markdown 的解析规则。
export const highlightExtension = {
  defineNodes: [
    'Highlight',
    { name: 'HighlightMark', style: tags.processingInstruction },
  ],
  parseInline: [{
    name: 'Highlight',
    after: 'Emphasis',
    parse(context, character, position) {
      if (character !== 61 || context.char(position + 1) !== 61
          || context.char(position - 1) === 61 || context.char(position + 2) === 61) {
        return -1;
      }
      const before = context.slice(position - 1, position);
      const after = context.slice(position + 2, position + 3);
      const spaceBefore = /\s|^$/.test(before);
      const spaceAfter = /\s|^$/.test(after);
      const canOpen = !spaceAfter;
      const canClose = !spaceBefore;
      return context.addDelimiter(highlightDelimiter, position, position + 2, canOpen, canClose);
    },
  }],
};
