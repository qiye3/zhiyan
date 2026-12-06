import { Decoration, ViewPlugin } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { codeTokens, codeTokenStyle } from './code-theme.js';

function decorateCodeBlock(view, node, decorations) {
  const content = node.getChild('CodeText');
  const infoNode = node.getChild('CodeInfo');
  const info = infoNode ? view.state.doc.sliceString(infoNode.from, infoNode.to) : '';
  const fromLine = view.state.doc.lineAt(node.from).number;
  const toLine = view.state.doc.lineAt(node.to).number;
  for (let number = fromLine; number <= toLine; number++) {
    let className = 'md-code-block';
    if (number === fromLine) {
      className += ' md-code-start';
    }
    if (number === toLine) {
      className += ' md-code-end';
    }
    decorations.push(Decoration.line({ class: className }).range(view.state.doc.line(number).from));
  }
  if (!content) {
    return;
  }
  const code = view.state.doc.sliceString(content.from, content.to);
  for (const token of codeTokens(code, info).tokens) {
    if (token.content) {
      const from = content.from + token.offset;
      decorations.push(Decoration.mark({ class: 'code-token', attributes: { style: codeTokenStyle(token) } }).range(from, from + token.content.length));
    }
  }
}

function visibleCodeDecorations(view, mode) {
  const tree = syntaxTree(view.state);
  const decorations = [];
  const visited = new Set();
  for (const range of view.visibleRanges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(reference) {
        const node = reference.node;
        if (!['FencedCode', 'IndentedCode'].includes(node.name)) {
          return;
        }
        if (!visited.has(node.from)) {
          visited.add(node.from);
          const info = node.getChild('CodeInfo');
          const diagram = info && view.state.doc.sliceString(info.from, info.to).trim() === 'zhiyan-flowchart';
          if (mode === 'source' || !diagram) {
            decorateCodeBlock(view, node, decorations);
          }
        }
        return false;
      },
    });
  }
  return Decoration.set(decorations, true);
}

/** 实时与源码模式共用高亮，只处理当前视口涉及的代码块。 */
export function codeHighlighting(getMode) {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.mode = getMode();
      this.decorations = visibleCodeDecorations(view, this.mode);
    }
    update(update) {
      const mode = getMode();
      const syntaxChanged = syntaxTree(update.startState) !== syntaxTree(update.state);
      if (update.docChanged || update.viewportChanged || syntaxChanged || this.mode !== mode) {
        this.mode = mode;
        this.decorations = visibleCodeDecorations(update.view, mode);
      }
    }
  }, { decorations: plugin => plugin.decorations });
}
