import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { history, undo } from '@codemirror/commands';
import { compileFormulaRules, matchFormulaRule, parseSuiteReplacement } from '../src/editor/formula-rules.js';
import { formulaTemplates } from '../src/editor/formula-snippets.js';
import { latexSuiteSnippets } from '../src/editor/latex-suite-snippets.js';
import { snippetSession, synchronizeFormulaMirrors, expansionSpec, moveSlot } from '../src/editor/formula-session.js';

const rules = compileFormulaRules(formulaTemplates, {});
const match = (source, options = {}) => matchFormulaRule(source, source.length, source.length, rules, options);

function preparedExpansion(replacement, from = 0) {
  const parsed = parseSuiteReplacement(replacement, from);
  return {
    text: parsed.text,
    slots: parsed.slots.map(slot => ({
      from: slot.start, to: slot.end, order: slot.order,
      mirrors: slot.mirrors.map(mirror => ({ from: mirror.start, to: mirror.end })),
    })),
  };
}

test('complete Latex Suite rules support captures, matrices, modes and personal overrides', () => {
  assert.equal(latexSuiteSnippets.length, 201);
  assert.ok(latexSuiteSnippets.every(rule => rules.some(compiled => compiled.trigger === rule.trigger && compiled.options === rule.options)));
  assert.equal(match('x1').text, 'x_{1}');
  assert.match(match('iden2').text, /1 & 0 \\\\\n0 & 1/);
  assert.doesNotMatch(match('pmat', { mode: 'inline' }).text, /\n/);
  assert.match(match('pmat', { mode: 'block' }).text, /\n/);
  assert.equal(match('mk', { mode: 'text' }).text, '$$');
  assert.equal(match('@a', { mode: 'text' }), null);
  const custom = compileFormulaRules(formulaTemplates, { '@a': '\\custom{${1:x}}' });
  assert.equal(matchFormulaRule('@a', 2, 2, custom).text, '\\custom{x}');
  assert.equal(match('sq', { automatic: true }), null);
  assert.match(match('sq', { automatic: true, boundary: true }).text, /\\sqrt/);
  assert.equal(match('\\text{x1'), null);
});

test('mirrored placeholders, nested expansions and undo remain one coherent edit', () => {
  const view = {
    state: EditorState.create({ doc: 'beg', extensions: [snippetSession, synchronizeFormulaMirrors, history()] }),
    dispatch(transaction) {
      view.state = view.state.update(transaction).state;
    },
  };
  view.dispatch(expansionSpec(view.state, 0, 3, '', preparedExpansion('\\begin{$0}\n$1\n\\end{$0}')));
  view.dispatch({ ...view.state.replaceSelection('aligned'), userEvent: 'input.type' });
  assert.equal(view.state.doc.toString(), '\\begin{aligned}\n\n\\end{aligned}');
  assert.ok(undo(view));
  assert.equal(view.state.doc.toString(), '\\begin{}\n\n\\end{}');

  const nested = {
    state: EditorState.create({ doc: '', extensions: [snippetSession, synchronizeFormulaMirrors] }),
    dispatch(transaction) {
      this.state = this.state.update(transaction).state;
    },
  };
  nested.dispatch(expansionSpec(nested.state, 0, 0, '', preparedExpansion('$0 + $0')));
  nested.dispatch(expansionSpec(nested.state, 0, 0, '', preparedExpansion('\\frac{$0}{$1}')));
  nested.dispatch({ ...nested.state.replaceSelection('x'), userEvent: 'input.type' });
  moveSlot(nested, 1);
  nested.dispatch({ ...nested.state.replaceSelection('2'), userEvent: 'input.type' });
  assert.equal(nested.state.doc.toString(), '\\frac{x}{2} + \\frac{x}{2}');
});
