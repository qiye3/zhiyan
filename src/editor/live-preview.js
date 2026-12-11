import { StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { parseKnowledgeReference, resolveKnowledgeReference, knowledgeReferenceLabel } from './knowledge-reference.js';
import { renderMarkdown, externalUrl, externalLinkTitle } from './markdown.js';
import { mathNodeNames, mathIsClosed, mathExpression } from './math-syntax.js';
import { renderMath } from './math.js';

const literalNodes = new Set(['FencedCode', 'IndentedCode', 'InlineCode', 'HTMLBlock', 'HTMLTag']);

function selectionTouches(state, from, to) {
  return state.selection.ranges.some(range => range.from <= to && range.to >= from);
}

function lineIsActive(state, position) {
  const line = state.doc.lineAt(position);
  return selectionTouches(state, line.from, line.to);
}

function isLiteralPosition(tree, position) {
  for (let node = tree.resolveInner(position, 1); node; node = node.parent) {
    if (literalNodes.has(node.name) || mathNodeNames.has(node.name)) {
      return true;
    }
  }
  return false;
}

class MathWidget extends WidgetType {
  constructor(expression, displayMode, block) {
    super();
    this.expression = expression;
    this.displayMode = displayMode;
    this.block = block;
  }

  eq(other) {
    return this.expression === other.expression
      && this.displayMode === other.displayMode && this.block === other.block;
  }

  toDOM(view) {
    const formula = document.createElement(this.block ? 'div' : 'span');
    formula.className = 'md-math ' + (this.block ? 'md-math-block' : 'md-math-inline');
    if (this.displayMode && !this.block) {
      formula.classList.add('md-math-display');
    }
    formula.innerHTML = renderMath(this.expression, this.displayMode);
    formula.title = '单击编辑公式';
    formula.addEventListener('mousedown', event => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: view.posAtDOM(formula) + (this.displayMode ? 2 : 1) } });
      view.focus();
    });
    return formula;
  }
}

class BulletWidget extends WidgetType {
  toDOM() {
    const bullet = document.createElement('span');
    bullet.className = 'md-bullet';
    bullet.textContent = '•';
    return bullet;
  }
}

class TaskWidget extends WidgetType {
  constructor(checked) {
    super();
    this.checked = checked;
  }

  eq(other) {
    return other.checked === this.checked;
  }

  toDOM(view) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = this.checked;
    checkbox.tabIndex = -1;
    checkbox.className = 'md-task';
    checkbox.setAttribute('aria-label', this.checked ? '标记为未完成' : '标记为已完成');
    checkbox.addEventListener('mousedown', event => event.preventDefault());
    checkbox.addEventListener('change', () => {
      const from = view.posAtDOM(checkbox);
      view.dispatch({
        changes: { from, to: from + 3, insert: this.checked ? '[ ]' : '[x]' },
        userEvent: 'input.task',
      });
    });
    return checkbox;
  }
}

class KnowledgeLinkWidget extends WidgetType {
  constructor(reference, target, onOpen, highlighted, section) {
    super();
    this.reference = reference;
    this.target = target;
    this.section = section;
    this.onOpen = onOpen;
    this.highlighted = highlighted;
  }

  eq(other) {
    return this.reference === other.reference && this.section === other.section && this.target?.id === other.target?.id
      && this.target?.title === other.target?.title && this.highlighted === other.highlighted;
  }

  toDOM() {
    const link = document.createElement('span');
    link.className = this.target ? 'md-knowledge-link' : 'md-knowledge-link missing';
    link.classList.toggle('md-highlight', this.highlighted);
    if (this.target) {
      link.dataset.knowledgeId = this.target.id;
    }
    const parsed = { ...parseKnowledgeReference(this.reference), section: this.section };
    if (parsed.section) {
      link.dataset.knowledgeSection = parsed.section;
    }
    link.textContent = knowledgeReferenceLabel(parsed, this.target);
    link.title = this.target ? '⌘ 点击打开关联知识；单击继续编辑' : '知识链接未找到：' + this.reference;
    link.addEventListener('mousedown', event => {
      if (this.target && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        this.onOpen(this.target.id, parsed.section);
      }
    });
    return link;
  }

  ignoreEvent(event) {
    return event.metaKey || event.ctrlKey;
  }
}

class ImagePreview extends WidgetType {
  constructor(markdown) {
    super();
    this.markdown = markdown;
  }

  eq(other) {
    return this.markdown === other.markdown;
  }

  toDOM(view) {
    const wrapper = document.createElement('span');
    wrapper.className = 'md-image-preview';
    wrapper.innerHTML = renderMarkdown(this.markdown);
    const image = wrapper.querySelector('img');
    if (image) {
      wrapper.replaceChildren(image);
      image.addEventListener('load', () => view.requestMeasure());
      image.addEventListener('error', () => view.requestMeasure());
    }
    wrapper.title = '单击编辑图片引用';
    wrapper.addEventListener('mousedown', event => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: view.posAtDOM(wrapper) + 2 } });
      view.focus();
    });
    return wrapper;
  }

  ignoreEvent() {
    return false;
  }
}

class FlowchartWidget extends WidgetType {
  constructor(markdown, onEdit) {
    super();
    this.markdown = markdown;
    this.onEdit = onEdit;
  }

  eq(other) {
    return this.markdown === other.markdown;
  }

  toDOM(view) {
    const wrapper = document.createElement('div');
    wrapper.className = 'md-flowchart-widget';
    wrapper.innerHTML = renderMarkdown(this.markdown);
    wrapper.querySelector('[data-edit-flowchart]')?.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      this.onEdit(view.posAtDOM(wrapper));
    });
    return wrapper;
  }
}

class TableWidget extends WidgetType {
  constructor(markdown, rows, resolveLink) {
    super();
    this.markdown = markdown;
    this.rows = rows;
    this.resolveLink = resolveLink;
  }

  eq(other) {
    return this.markdown === other.markdown;
  }

  toDOM(view) {
    const wrapper = document.createElement('div');
    wrapper.className = 'md-table-preview';
    wrapper.title = '单击编辑表格';
    const table = document.createElement('table');
    for (const [index, cells] of this.rows.entries()) {
      const row = document.createElement('tr');
      for (const text of cells) {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        cell.innerHTML = renderMarkdown(text, this.resolveLink);
        row.append(cell);
      }
      table.append(row);
    }
    wrapper.append(table);
    wrapper.addEventListener('mousedown', event => {
      if (event.target.closest('button[data-action], a')) {
        return;
      }
      event.preventDefault();
      view.dispatch({ selection: { anchor: view.posAtDOM(wrapper) } });
      view.focus();
    });
    return wrapper;
  }
}

function tableRows(node, document) {
  const rows = [];
  for (let row = node.firstChild; row; row = row.nextSibling) {
    if (row.name !== 'TableHeader' && row.name !== 'TableRow') {
      continue;
    }
    const cells = [];
    for (let cell = row.firstChild; cell; cell = cell.nextSibling) {
      if (cell.name === 'TableCell') {
        cells.push(document.sliceString(cell.from, cell.to).trim().replace(/\\\|/g, '|'));
      }
    }
    rows.push(cells);
  }
  return rows;
}

function decorateMarkdown(state, resolveLink, onOpenLink, rangeFrom = 0, rangeTo = state.doc.length, onEditFlowchart = () => {}) {
  const tree = syntaxTree(state);
  const source = state.doc.toString();
  const decorations = [];
  const replacedBlocks = [];
  const lineStyles = new Map();
  const mark = (from, to, className) => decorations.push(Decoration.mark({ class: className }).range(from, to));
  const replace = (from, to, widget, block = false) => decorations.push(Decoration.replace({ widget, block }).range(from, to));
  const styleLine = (position, className) => {
    const from = state.doc.lineAt(position).from;
    lineStyles.set(from, [...(lineStyles.get(from) || []), className]);
  };

  tree.iterate({
    from: rangeFrom,
    to: rangeTo,
    enter(reference) {
      const node = reference.node;
      if (mathNodeNames.has(node.name)) {
        if (mathIsClosed(node) && !selectionTouches(state, node.from, node.to)) {
          const block = node.name === 'MathBlock';
          const expression = mathExpression(source, node);
          const widget = new MathWidget(expression, node.name !== 'InlineMath', block);
          replace(node.from, node.to, widget, block);
          replacedBlocks.push(node);
        }
        return false;
      }
      if (/^ATXHeading[1-6]$/.test(node.name)) {
        styleLine(node.from, 'md-heading md-heading-' + node.name.at(-1));
      }
      if (node.name === 'FencedCode' && !selectionTouches(state, node.from, node.to)) {
        const info = node.getChild('CodeInfo');
        if (info && state.sliceDoc(info.from, info.to).trim() === 'zhiyan-flowchart') {
          replace(node.from, node.to, new FlowchartWidget(state.sliceDoc(node.from, node.to), onEditFlowchart), true);
          replacedBlocks.push(node);
          return false;
        }
      }
      if (node.name === 'FencedCode' || node.name === 'IndentedCode') {
        return false;
      }
      if (node.name === 'Table' && !selectionTouches(state, node.from, node.to)) {
        const markdown = state.doc.sliceString(node.from, node.to);
        replace(node.from, node.to, new TableWidget(markdown, tableRows(node, state.doc), resolveLink), true);
        replacedBlocks.push(node);
        return false;
      }
      if (node.name === 'Image' && !selectionTouches(state, node.from, node.to)) {
        replace(node.from, node.to, new ImagePreview(state.doc.sliceString(node.from, node.to)));
        replacedBlocks.push(node);
        return false;
      }
      if (node.name === 'HeaderMark') {
        if (lineIsActive(state, node.from)) {
          mark(node.from, node.to, 'md-syntax');
        } else {
          const followingSpace = state.doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0;
          replace(node.from, node.to + followingSpace);
        }
      }
      if (node.name === 'QuoteMark') {
        styleLine(node.from, 'md-blockquote');
        if (!lineIsActive(state, node.from)) {
          replace(node.from, node.to);
        }
      }
      if (node.name === 'ListMark' && node.parent?.parent?.name === 'BulletList'
          && !lineIsActive(state, node.from)) {
        const taskListItem = node.parent.getChild('Task');
        replace(node.from, node.to, taskListItem ? undefined : new BulletWidget());
      }
      if (node.name === 'TaskMarker' && !lineIsActive(state, node.from)) {
        const checked = state.doc.sliceString(node.from, node.to).toLowerCase() === '[x]';
        replace(node.from, node.to, new TaskWidget(checked));
      }
      if (node.name === 'InlineCode') {
        mark(node.from, node.to, 'md-inline-code');
      }
      if (node.name === 'Highlight') {
        mark(node.firstChild.to, node.lastChild.from, 'md-highlight');
      }
      if (['EmphasisMark', 'CodeMark', 'StrikethroughMark', 'HighlightMark'].includes(node.name)
          && !selectionTouches(state, node.parent.from, node.parent.to)) {
        replace(node.from, node.to);
      }
      const bareUrl = node.name === 'URL' && !['Link', 'Autolink', 'Image'].includes(node.parent.name);
      if (node.name === 'Link' || node.name === 'Autolink' || bareUrl) {
        const destination = bareUrl ? node : node.getChild('URL');
        const address = destination && state.sliceDoc(destination.from, destination.to);
        const url = address && externalUrl(address.startsWith('www.') ? 'https://' + address : address);
        if (url) {
          decorations.push(Decoration.mark({ attributes: { title: externalLinkTitle(url) } }).range(node.from, node.to));
        }
      }
      if (node.name === 'Link') {
        // [[永久标识]] 交给知识链接处理，避免按普通 Markdown 链接隐藏中间括号。
        const surrounded = state.doc.sliceString(Math.max(0, node.from - 1), node.from) === '['
          && state.doc.sliceString(node.to, node.to + 1) === ']';
        if (surrounded) {
          return false;
        }
        if (!selectionTouches(state, node.from, node.to)) {
          for (let child = node.firstChild; child; child = child.nextSibling) {
            if (['LinkMark', 'URL', 'LinkTitle'].includes(child.name)) {
              replace(child.from, child.to);
            }
          }
        }
      }
    },
  });

  for (const match of source.slice(rangeFrom, rangeTo).matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    const from = rangeFrom + match.index;
    const to = from + match[0].length;
    const insideWidget = replacedBlocks.some(block => block.from <= from && block.to >= to);
    if (!insideWidget && !selectionTouches(state, from, to) && !isLiteralPosition(tree, from)) {
      let ancestor = tree.resolveInner(from, 1);
      while (ancestor && ancestor.name !== 'Highlight') {
        ancestor = ancestor.parent;
      }
      const link = resolveKnowledgeReference(match[1], resolveLink);
      replace(from, to, new KnowledgeLinkWidget(match[1], link.page, onOpenLink, !!ancestor, link.section));
    }
  }
  for (const [from, classes] of lineStyles) {
    decorations.push(Decoration.line({ class: classes.join(' ') }).range(from));
  }
  return decorations;
}

function enclosingMarkdownBlock(state, from, to) {
  const top = syntaxTree(state).topNode;
  const first = top.childBefore(from + 1) || top.firstChild;
  const last = top.childAfter(to - 1) || top.lastChild;
  return {
    from: Math.min(from, first?.from ?? 0),
    to: Math.max(to, last?.to ?? state.doc.length),
  };
}

function affectedMarkdownBlocks(transaction) {
  const ranges = [];
  const addOldRange = (from, to) => {
    const old = enclosingMarkdownBlock(transaction.startState, from, to);
    ranges.push(enclosingMarkdownBlock(transaction.state,
      transaction.changes.mapPos(old.from, -1), transaction.changes.mapPos(old.to, 1)));
  };
  if (transaction.docChanged) {
    transaction.changes.iterChangedRanges((from, to, nextFrom, nextTo) => {
      addOldRange(Math.max(0, from - 1), Math.min(transaction.startState.doc.length, to + 1));
      ranges.push(enclosingMarkdownBlock(transaction.state,
        Math.max(0, nextFrom - 1), Math.min(transaction.state.doc.length, nextTo + 1)));
    });
  }
  for (const range of transaction.startState.selection.ranges) {
    addOldRange(range.from, range.to);
  }
  for (const range of transaction.state.selection.ranges) {
    ranges.push(enclosingMarkdownBlock(transaction.state, range.from, range.to));
  }
  ranges.sort((left, right) => left.from - right.from);
  const merged = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function livePreview(resolveLink, onOpenLink, onEditFlowchart = () => {}) {
  // 块外装饰随文档位移映射，只重建编辑处与前后选区所在的 Markdown 块。
  return StateField.define({
    create: state => Decoration.set(decorateMarkdown(state, resolveLink, onOpenLink, 0, state.doc.length, onEditFlowchart), true),
    update(decorations, transaction) {
      const syntaxChanged = syntaxTree(transaction.startState) !== syntaxTree(transaction.state);
      if (!transaction.docChanged && !transaction.selection) {
        return syntaxChanged
          ? Decoration.set(decorateMarkdown(transaction.state, resolveLink, onOpenLink, 0, transaction.state.doc.length, onEditFlowchart), true)
          : decorations;
      }
      let updated = decorations.map(transaction.changes);
      for (const range of affectedMarkdownBlocks(transaction)) {
        updated = updated.update({
          filterFrom: range.from,
          filterTo: range.to,
          filter: () => false,
          add: decorateMarkdown(transaction.state, resolveLink, onOpenLink, range.from, range.to, onEditFlowchart),
          sort: true,
        });
      }
      return updated;
    },
    provide: field => EditorView.decorations.from(field),
  });
}
