import { Annotation, StateEffect, StateField } from '@codemirror/state';
import { invertedEffects } from '@codemirror/commands';

export const automaticFormulaExpansion = Annotation.define();
export const clearFormulaLiteral = StateEffect.define();
const restoreFormulaLiteral = StateEffect.define({
  map(value, changes) {
    return {
      ...value,
      from: changes.mapPos(value.from, -1),
      to: changes.mapPos(value.to, 1),
    };
  },
});

function extendLiteral(range, transaction) {
  let to = transaction.changes.mapPos(range.to, -1);
  if (!/\s/.test(transaction.startState.doc.sliceString(range.to - 1, range.to))) {
    transaction.changes.iterChanges((from, end, _newFrom, newEnd, inserted) => {
      if (from === range.to && end === range.to) {
        const continuation = inserted.toString().match(/^[A-Za-z0-9_]*/)[0];
        to = newEnd - inserted.length + continuation.length;
      }
    });
  }
  return { from: transaction.changes.mapPos(range.from, -1), to };
}

export const formulaLiteral = StateField.define({
  create: () => null,
  update(range, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(restoreFormulaLiteral)) {
        return effect.value.literal ? { from: effect.value.from, to: effect.value.to } : null;
      }
      if (effect.is(clearFormulaLiteral)) {
        return null;
      }
    }
    if (!range) {
      return null;
    }
    const mapped = extendLiteral(range, transaction);
    // 分隔符本次仍检查旧词，下一次从分隔符后输入时恢复正常补写。
    const selection = transaction.docChanged ? transaction.startState.selection.main : transaction.newSelection.main;
    const boundary = transaction.docChanged ? range : mapped;
    if (mapped.to <= mapped.from || selection.from < boundary.from || selection.to > boundary.to) {
      return null;
    }
    return mapped;
  },
});

// 使用原生历史携带抑制范围，快捷键、工具栏和重做后的再次撤销共用同一行为。
export const formulaHistoryEffects = invertedEffects.of(transaction => {
  const expansion = transaction.annotation(automaticFormulaExpansion);
  if (expansion) {
    return [restoreFormulaLiteral.of({ ...expansion, literal: true })];
  }
  const effects = [];
  for (const effect of transaction.effects) {
    if (effect.is(restoreFormulaLiteral)) {
      effects.push(restoreFormulaLiteral.of({
        from: transaction.changes.invertedDesc.mapPos(effect.value.from, -1),
        to: transaction.changes.invertedDesc.mapPos(effect.value.to, 1),
        literal: !effect.value.literal,
      }));
    }
  }
  return effects;
});

export function formulaExpansionAllowed(state, from, to) {
  const literal = state.field(formulaLiteral);
  return !literal || to <= literal.from || from >= literal.to;
}
