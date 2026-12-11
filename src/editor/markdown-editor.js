import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, drawSelection, dropCursor, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, isolateHistory } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { startCompletion } from '@codemirror/autocomplete';
import { parseFlowchart, flowchartMarkdown } from './flowchart.js';
import { markdown, markdownLanguage, markdownKeymap } from '@codemirror/lang-markdown';
import { tags } from '@lezer/highlight';
import { livePreview } from './live-preview.js';
import { highlightExtension } from './highlight.js';
import { referenceExtension } from './references.js';
import { mathExtension } from './math-syntax.js';
import { formulaInput, toggleMathEnvironment } from './formula-input.js';
import { knowledgeLinkCompletions, knowledgeSectionInput } from './knowledge-completion.js';
import { imagePaste } from './image-paste.js';
import { codeHighlighting } from './code-highlighting.js';

const markdownHighlight = HighlightStyle.define([
  { tag: tags.strong, class: 'md-strong' },
  { tag: tags.emphasis, class: 'md-emphasis' },
  { tag: tags.strikethrough, class: 'md-strikethrough' },
  { tag: tags.link, class: 'md-link' },
  { tag: tags.url, class: 'md-url' },
  { tag: tags.processingInstruction, class: 'md-syntax' },
  { tag: tags.comment, class: 'md-syntax' },
]);

function wrapSelection(view, marker) {
  const selection = view.state.selection.main;
  const text = view.state.sliceDoc(selection.from, selection.to);
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: marker + text + marker },
    selection: {
      anchor: selection.from + marker.length,
      head: selection.to + marker.length,
    },
    userEvent: 'input.format',
  });
  return true;
}

export function mountMarkdownEditor(container, options) {
  const presentation = new Compartment();
  const clipboardImages = imagePaste(options.saveImage, options.onEditorError);
  const preview = livePreview(options.resolveLink, options.onOpenLink, position => { void editFlowchart(position); });
  async function editFlowchart(position) {
    try {
      await clipboardImages.flush();
      let target = syntaxTree(view.state).resolveInner(position ?? view.state.selection.main.head, 1);
      while (target && target.name !== 'FencedCode') {
        target = target.parent;
      }
      const info = target?.getChild('CodeInfo');
      const content = target?.getChild('CodeText');
      const existing = info && view.state.sliceDoc(info.from, info.to).trim() === 'zhiyan-flowchart';
      const graph = existing && content ? parseFlowchart(view.state.sliceDoc(content.from, content.to)) : null;
      const selection = view.state.selection.main;
      const from = existing ? target.from : selection.from;
      const to = existing ? target.to : selection.to;
      options.openFlowchart(graph, updated => {
        const before = view.state.sliceDoc(Math.max(0, from - 1), from);
        const leading = !existing && before && before !== '\n' ? '\n\n' : '';
        const trailing = !existing || to === view.state.doc.length ? '\n\n' : '';
        const insert = leading + flowchartMarkdown(updated) + trailing;
        const afterDiagram = existing && !trailing ? 1 : 0;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length + afterDiagram },
          annotations: isolateHistory.of('full'),
          userEvent: 'input.flowchart',
          scrollIntoView: true,
        });
        setTimeout(() => view.focus(), 0);
      });
    } catch (error) {
      options.onEditorError(error);
    }
  }
  container.dataset.mode = options.mode;
  const view = new EditorView({
    parent: container,
    state: EditorState.create({
      doc: options.markdown,
      extensions: [
        EditorState.lineSeparator.of(options.markdown.includes('\r\n') ? '\r\n' : '\n'),
        markdown({ base: markdownLanguage, extensions: [highlightExtension, referenceExtension, mathExtension] }),
        history(),
        clipboardImages.extension,
        knowledgeSectionInput,
        formulaInput(
          options.getFormulaSnippets || (() => ({})),
          knowledgeLinkCompletions(options.getLinkNodes || (() => ({})), options.resolveLink),
        ),
        drawSelection(),
        dropCursor(),
        EditorView.lineWrapping,
        placeholder('开始写作…'),
        syntaxHighlighting(markdownHighlight),
        codeHighlighting(() => container.dataset.mode),
        keymap.of([
          { key: 'Mod-b', run: editor => wrapSelection(editor, '**') },
          { key: 'Mod-i', run: editor => wrapSelection(editor, '*') },
          { key: 'Ctrl-z', run: undo, preventDefault: true },
          { key: 'Ctrl-Shift-z', run: redo, preventDefault: true },
          ...markdownKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        presentation.of(options.mode === 'source' ? [] : preview),
        EditorView.contentAttributes.of({
          'aria-label': 'Markdown 正文',
          spellcheck: 'false',
        }),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            options.onChange(update.state.sliceDoc());
          }
        }),
      ],
    }),
  });

  return {
    flushImages: clipboardImages.flush,
    editFlowchart,
    chooseImage() {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/gif,image/webp';
      input.multiple = true;
      input.addEventListener('change', () => clipboardImages.insertFiles(view, [...input.files]));
      input.click();
    },
    insertLink() {
      const selection = view.state.selection.main;
      view.dispatch({
        changes: { from: selection.from, to: selection.to, insert: '[[]]' },
        selection: { anchor: selection.from + 2 },
        userEvent: 'input.type',
      });
      view.focus();
      startCompletion(view);
    },
    insertTable() {
      const selection = view.state.selection.main;
      const insert = '\n\n| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n\n';
      view.dispatch({ changes: { from: selection.from, to: selection.to, insert }, userEvent: 'input.table' });
      view.focus();
    },
    undo() {
      undo(view);
      view.focus();
    },
    redo() {
      redo(view);
      view.focus();
    },
    focus() {
      view.focus();
    },
    clipboard(command) {
      view.focus();
      document.execCommand(command);
    },
    getSelection() {
      const selection = view.state.selection.main;
      return [selection.from, selection.to];
    },
    revealPosition(position) {
      // CodeMirror 内部每个换行占一个位置；导入的 CRLF 正文仍保留原始换行。
      const preceding = view.state.sliceDoc().slice(0, position).replace(/\r\n/g, '\n');
      const anchor = Math.min(preceding.length, view.state.doc.length);
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: 'start', yMargin: 24 }),
      });
      view.focus();
    },
    replaceRange(from, to, text) {
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        userEvent: 'input.insert',
        scrollIntoView: true,
      });
    },
    wrapSelection(marker) {
      wrapSelection(view, marker);
      view.focus();
    },
    insertMath(inline = false) {
      toggleMathEnvironment(view,inline);
      view.focus();
    },
    toggleHeading() {
      const line = view.state.doc.lineAt(view.state.selection.main.from);
      const marker = line.text.match(/^#{1,6}\s+/);
      view.dispatch({
        changes: { from: line.from, to: line.from + (marker?.[0].length || 0), insert: marker ? '' : '## ' },
        userEvent: 'input.format',
        scrollIntoView: true,
      });
      view.focus();
    },
    setMode(mode) {
      container.dataset.mode = mode;
      view.dispatch({ effects: presentation.reconfigure(mode === 'source' ? [] : preview) });
    },
    destroy() {
      view.destroy();
    },
  };
}
