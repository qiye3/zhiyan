import { Prec, StateField } from '@codemirror/state';
import { EditorView, keymap, showTooltip } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { isolateHistory } from '@codemirror/commands';
import { mathNodeNames, mathIsClosed } from './math-syntax.js';
import { renderMath } from './math.js';

import { formulaTemplates } from './formula-snippets.js';
import { compileFormulaRules, matchFormulaRule } from './formula-rules.js';
import { setSession, snippetSession, expansionSpec, moveSlot, synchronizeFormulaMirrors } from './formula-session.js';
import { automaticFormulaExpansion, clearFormulaLiteral, formulaLiteral, formulaHistoryEffects, formulaExpansionAllowed } from './formula-history.js';
import { knowledgeLinkContext } from './knowledge-completion.js';

export function formulaContext(state, position = state.selection.main.head) {
  for (let node = syntaxTree(state).resolveInner(position, -1); node; node = node.parent) {
    if (mathNodeNames.has(node.name)) {
      const block = node.name !== 'InlineMath';
      const closed = mathIsClosed(node);
      const from = node.from + (block ? 2 : 1);
      const to = closed ? node.lastChild.from : node.to;
      if (position >= from && position <= to) {
        return { node, from, to, closed, block };
      }
      return null;
    }
    if (['FencedCode','IndentedCode','InlineCode','HTMLBlock','HTMLTag'].includes(node.name)) {
      return null;
    }
  }
  return null;
}

export function toggleMathEnvironment(view, inline = false) {
  const { state } = view;
  const selection = state.selection.main;
  const context = formulaContext(state);
  if (context) {
    const end = context.node.to;
    const delimiter = context.block ? '$$' : '$';
    let suffix = context.closed ? '' : delimiter;
    if (context.block && state.doc.sliceString(end,end+1) !== '\n') {
      suffix += '\n\n';
    }
    view.dispatch({
      changes: suffix ? { from:end, insert:suffix } : undefined,
      selection:{ anchor:end + suffix.length + (context.block && !suffix ? 1 : 0) },
      effects:setSession.of(null),
      scrollIntoView:true,
      userEvent:'input.math',
    });
    return true;
  }
  const selectedText = state.sliceDoc(selection.from,selection.to);
  const leading = !inline && selection.from && state.doc.sliceString(selection.from-1,selection.from) !== '\n' ? '\n\n' : '';
  const opening = inline ? '$' : '$$\n';
  const closing = inline ? '$' : '\n$$\n\n';
  const inside = selection.from + leading.length + opening.length;
  view.dispatch({
    changes:{ from:selection.from, to:selection.to, insert:leading + opening + selectedText + closing },
    selection:{ anchor:inside, head:inside + selectedText.length },
    effects:setSession.of(null),
    scrollIntoView:true,
    annotations:isolateHistory.of('full'),
    userEvent:'input.math',
  });
  return true;
}

const mathCommands = ['alpha','beta','gamma','delta','epsilon','varepsilon','theta','lambda','mu','sigma','Sigma','phi','varphi','omega','infty','approx','leq','geq','neq','times','cdot','to','partial','nabla','left','right','text','mathrm','operatorname','underbrace','overbrace'];

function formulaPreview(state) {
  const context = formulaContext(state);
  if (!context || !context.closed) {
    return null;
  }
  const expression = context.node.getChildren('MathText').map(child => state.doc.sliceString(child.from,child.to)).join('\n').trim();
  if (!expression) {
    return null;
  }
  return {
    pos:state.selection.main.head,
    above:false,
    create() {
      const dom = document.createElement('div');
      dom.className = 'formula-input-preview';
      dom.setAttribute('aria-label','公式实时预览');
      dom.innerHTML = renderMath(expression,context.block);
      return { dom };
    },
  };
}

function proseSnippetContext(state) {
  if (knowledgeLinkContext(state)) {
    return false;
  }
  const literal = new Set(['FencedCode', 'CodeBlock', 'IndentedCode', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'URL', 'Autolink', 'Image']);
  for (let node = syntaxTree(state).resolveInner(state.selection.main.head, -1); node; node = node.parent) {
    if (literal.has(node.name) || mathNodeNames.has(node.name)) {
      return false;
    }
  }
  return true;
}

export function formulaInput(getCustomSnippets, completeKnowledgeLink = () => null) {
  let compiled = null;
  let customSource = null;
  function rules() {
    const custom = getCustomSnippets();
    if (custom !== customSource) {
      compiled = compileFormulaRules(formulaTemplates, custom);
      customSource = custom;
    }
    return compiled;
  }

  function expandAt(view, automatic = false, transaction = null, visualTrigger = '', boundary = false, continuation = '') {
    const state = transaction?.state || view.state;
    const selection = state.selection.main;
    const context = formulaContext(state, selection.from);
    if (!context && !proseSnippetContext(state)) {
      return false;
    }
    if (context && selection.to > context.to) {
      return false;
    }
    const origin = context?.from || 0;
    const source = state.doc.sliceString(origin, context?.to ?? state.doc.length);
    let mode = 'text';
    if (context) {
      mode = context.block ? 'block' : 'inline';
    }
    const options = { automatic, mode, visualTrigger, boundary };
    let match = matchFormulaRule(source, selection.from - origin - continuation.length, selection.to - origin - continuation.length, rules(), options);
    if (match && continuation) {
      match.end += continuation.length;
    }
    if (!match && automatic && selection.empty && /\s$/.test(source.slice(0, selection.head - origin))) {
      match = matchFormulaRule(source, selection.head - origin - 1, selection.head - origin - 1, rules(), { ...options, boundary: true });
      if (match) {
        match.end += 1;
      }
    }
    if (!match || (automatic && !formulaExpansionAllowed(state, origin + match.start, origin + match.end))) {
      return false;
    }
    const expansion = {
      text: match.text,
      slots: match.slots.map(slot => ({
        from: origin + slot.start,
        to: origin + slot.end,
        order: slot.order,
        mirrors: slot.mirrors.map(mirror => ({ from: origin + mirror.start, to: origin + mirror.end })),
      })),
    };
    const from = origin + match.start;
    const to = origin + match.end;
    const spec = expansionSpec(state, from, to, '', expansion);
    spec.effects = [spec.effects, clearFormulaLiteral.of(null)];
    if (automatic) {
      spec.annotations = [spec.annotations, automaticFormulaExpansion.of({ from, to })];
    }
    let expanded = state.update(spec);
    if (continuation) {
      // 原始输入先入历史，再将延迟展开与填写首个参数合为一次自动改写。
      const filled = expanded.state.update(expanded.state.replaceSelection(continuation));
      expanded = state.update({
        changes: expanded.changes.compose(filled.changes),
        selection: filled.newSelection,
        effects: [setSession.of(filled.state.field(snippetSession)), clearFormulaLiteral.of(null)],
        annotations: spec.annotations,
        userEvent: 'input.complete',
        scrollIntoView: true,
      });
    }
    view.dispatch(transaction ? [transaction, expanded] : expanded);
    return true;
  }
  const preview = StateField.define({
    create:formulaPreview,
    update(value, transaction) {
      return transaction.docChanged || transaction.selection ? formulaPreview(transaction.state) : value;
    },
    provide:field => showTooltip.from(field),
  });
  return [
    snippetSession,
    synchronizeFormulaMirrors,
    formulaLiteral,
    formulaHistoryEffects,
    preview,
    Prec.highest(keymap.of([
      { key:'Mod-m', run:toggleMathEnvironment },
      { key:'Mod-Shift-m', run:view => toggleMathEnvironment(view,true) },
      { key:'Mod-Enter', run:view => formulaContext(view.state) ? toggleMathEnvironment(view) : false },
      { key:'Tab', run:view => expandAt(view) || moveSlot(view,1), shift:view => moveSlot(view,-1) },
      { key:'Escape', run(view) {
        if (!view.state.field(snippetSession)) {
          return false;
        }
        view.dispatch({ effects:setSession.of(null) });
        return true;
      } },
    ])),
    EditorView.inputHandler.of((view, from, to, text, insert) => {
      if (view.composing || text.length !== 1 || !/^[\x20-\x7e]$/.test(text)) {
        return false;
      }
      const session = view.state.field(snippetSession);
      const active = session?.slots[session.index];
      const fillingSlot = active && from >= active.from && to <= active.to;
      if (from !== to && !fillingSlot && expandAt(view, true, null, text)) {
        return true;
      }
      if (from === to && /\S/.test(text)) {
        const context = formulaContext(view.state);
        if (context) {
          const prefix = view.state.doc.sliceString(context.from, from);
          const pending = matchFormulaRule(prefix, prefix.length, prefix.length, rules(), {
            automatic: true, boundary: true, mode: context.block ? 'block' : 'inline',
          });
          const continuing = pending && rules().some(rule => !rule.regex && rule.trigger.startsWith(pending.trigger + text));
          if (pending?.ambiguous && !continuing) {
            return expandAt(view, true, insert(), '', true, text);
          }
        }
      }
      const transaction = insert();
      return transaction.isUserEvent('input.type') && expandAt(view, true, transaction);
    }),
    closeBrackets(),
    keymap.of(closeBracketsKeymap),
    autocompletion({ interactionDelay:0, optionClass: option => option.knowledgeLink ? 'cm-knowledge-option' : '', override:[context => {
      const knowledgeLink = completeKnowledgeLink(context);
      if (knowledgeLink) {
        return knowledgeLink;
      }
      if (!formulaContext(context.state)) {
        return null;
      }
      const command = context.matchBefore(/\\[A-Za-z]*/);
      if (!command) {
        return null;
      }
      return { from:command.from, options:[...new Set([...mathCommands,...Object.keys(formulaTemplates)])].map(name => ({
        label:'\\'+name,
        type:'keyword',
        apply(view,completion,from,to) {
          if (formulaTemplates[name]) {
            view.dispatch(expansionSpec(view.state,from,to,formulaTemplates[name]));
          } else {
            view.dispatch({ changes:{ from,to,insert:completion.label }, selection:{ anchor:from+completion.label.length }, userEvent:'input.complete' });
          }
        },
      })) };
    }] }),
  ];
}
