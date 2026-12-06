import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { history, undo, redo, isolateHistory } from '@codemirror/commands';
import { automaticFormulaExpansion, formulaLiteral, formulaHistoryEffects, formulaExpansionAllowed } from '../src/editor/formula-history.js';

function editor() {
  const view = {
    state: EditorState.create({ extensions: [history(), formulaLiteral, formulaHistoryEffects] }),
    dispatch(spec) {
      view.state = view.state.update(spec).state;
    },
  };
  return view;
}

function type(view, text) {
  view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.type' });
}

function expand(view, raw, result) {
  type(view, raw);
  const to = view.state.selection.main.head;
  const from = to - raw.length;
  view.dispatch({
    changes: { from, to, insert: result },
    selection: { anchor: from + result.length },
    annotations: [isolateHistory.of('full'), automaticFormulaExpansion.of({ from, to })],
    userEvent: 'input.complete',
  });
}

test('undo restores the complete original input and survives repeated redo/undo', () => {
  const view = editor();
  expand(view, 'RR', '\\mathbb{R}');
  assert.ok(undo(view));
  assert.equal(view.state.doc.toString(), 'RR');
  assert.equal(view.state.selection.main.head, 2);
  assert.equal(formulaExpansionAllowed(view.state, 0, 2), false);
  assert.ok(redo(view));
  assert.equal(view.state.doc.toString(), '\\mathbb{R}');
  assert.equal(view.state.field(formulaLiteral), null);
  assert.ok(undo(view));
  assert.equal(view.state.doc.toString(), 'RR');
  assert.equal(formulaExpansionAllowed(view.state, 0, 2), false);
});

test('literal input continues through the same word, then a new expression expands normally', () => {
  const view = editor();
  expand(view, '@a', '\\alpha');
  undo(view);
  type(view, 'b');
  assert.equal(formulaExpansionAllowed(view.state, 0, 3), false);
  undo(view);
  assert.equal(view.state.doc.toString(), '@a');
  assert.equal(formulaExpansionAllowed(view.state, 0, 2), false);
  redo(view);
  assert.equal(view.state.doc.toString(), '@ab');
  assert.equal(formulaExpansionAllowed(view.state, 0, 3), false);
  type(view, ' ');
  assert.equal(formulaExpansionAllowed(view.state, 0, 3), false);
  type(view, '@a');
  assert.equal(formulaExpansionAllowed(view.state, 4, 6), true);
  assert.equal(view.state.doc.toString(), '@ab @a');

  const separated = editor();
  expand(separated, 'RR', '\\mathbb{R}');
  undo(separated);
  type(separated, '+');
  type(separated, 'RR');
  assert.equal(formulaExpansionAllowed(separated.state, 3, 5), true);
});

test('moving away or deleting the literal resets suppression and each editor stays independent', () => {
  const view = editor();
  type(view, 'prefix ');
  expand(view, 'RR', '\\mathbb{R}');
  undo(view);
  assert.equal(editor().state.field(formulaLiteral), null);
  view.dispatch({ selection: { anchor: 0 } });
  assert.equal(view.state.field(formulaLiteral), null);
  view.dispatch({ selection: { anchor: 9 } });
  assert.equal(formulaExpansionAllowed(view.state, 7, 9), true);

  const erased = editor();
  expand(erased, 'RR', '\\mathbb{R}');
  undo(erased);
  erased.dispatch({ changes: { from: 0, to: 2, insert: '' }, selection: { anchor: 0 }, userEvent: 'delete' });
  assert.equal(erased.state.field(formulaLiteral), null);
});
