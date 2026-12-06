import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { expandFormulaTemplate } from './formula-snippets.js';

export const setSession = StateEffect.define();

function mapSlot(slot, changes, fromBias = -1, toBias = 1) {
  return {
    ...slot,
    from: changes.mapPos(slot.from, fromBias),
    to: changes.mapPos(slot.to, toBias),
    mirrors: (slot.mirrors || []).map(mirror => ({
      from: changes.mapPos(mirror.from, -1),
      to: changes.mapPos(mirror.to, 1),
    })),
  };
}

export const snippetSession = StateField.define({
  create: () => null,
  update(session, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setSession)) {
        return effect.value;
      }
    }
    if (!session || transaction.isUserEvent('undo') || transaction.isUserEvent('redo')) {
      return null;
    }
    const active = session.slots[session.index];
    const allowed = [active, ...(active.mirrors || [])];
    let changedOutside = false;
    transaction.changes.iterChangedRanges((from, to) => {
      if (!allowed.some(range => from >= range.from && to <= range.to)) {
        changedOutside = true;
      }
    });
    if (changedOutside) {
      return null;
    }
    const slots = session.slots.map((slot, index) => mapSlot(slot, transaction.changes,
      index <= session.index ? -1 : 1, index < session.index ? -1 : 1));
    const selection = transaction.newSelection.main;
    if (selection.from < slots[session.index].from || selection.to > slots[session.index].to) {
      return null;
    }
    return { slots, index: session.index, end: transaction.changes.mapPos(session.end, 1) };
  },
});

// 环境名、泰勒展开等同编号位置在同一事务里更新，撤销也保持为一步。
export const synchronizeFormulaMirrors = EditorState.transactionFilter.of(transaction => {
  const session = transaction.startState.field(snippetSession);
  if (!session || !transaction.docChanged || transaction.isUserEvent('undo') || transaction.isUserEvent('redo')
      || transaction.effects.some(effect => effect.is(setSession))) {
    return transaction;
  }
  const active = session.slots[session.index];
  if (!active.mirrors?.length) {
    return transaction;
  }
  let inside = true;
  transaction.changes.iterChangedRanges((from, to) => {
    if (from < active.from || to > active.to) {
      inside = false;
    }
  });
  if (!inside) {
    return transaction;
  }
  const changes = transaction.changes;
  const contents = transaction.newDoc.sliceString(changes.mapPos(active.from, -1), changes.mapPos(active.to, 1));
  const mirrors = active.mirrors.map(mirror => ({
    from: changes.mapPos(mirror.from, -1),
    to: changes.mapPos(mirror.to, 1),
    insert: contents,
  }));
  return [transaction, { changes: mirrors, sequential: true }];
});

function expansionSlots(expansion, from, changes, outerMirrors, activeFrom) {
  const primaryStart = changes.mapPos(from, -1);
  return expansion.slots.map(slot => {
    const occurrences = [slot, ...(slot.mirrors || [])];
    const mirrors = (slot.mirrors || []).map(mirror => ({
      from: primaryStart + mirror.from - from,
      to: primaryStart + mirror.to - from,
    }));
    for (const outer of outerMirrors) {
      const start = changes.mapPos(outer.from + from - activeFrom, -1);
      for (const occurrence of occurrences) {
        mirrors.push({ from: start + occurrence.from - from, to: start + occurrence.to - from });
      }
    }
    return { ...slot, from: primaryStart + slot.from - from, to: primaryStart + slot.to - from, mirrors };
  });
}

export function expansionSpec(state, from, to, template, prepared = null) {
  const expansion = prepared || expandFormulaTemplate(template, from);
  const previous = state.field(snippetSession);
  const active = previous?.slots[previous.index];
  const outerMirrors = active?.mirrors || [];
  const replacements = [{ from, to, insert: expansion.text }];
  for (const mirror of outerMirrors) {
    replacements.push({ from: mirror.from + from - active.from, to: mirror.from + to - active.from, insert: expansion.text });
  }
  const changes = state.changes(replacements.sort((left, right) => left.from - right.from));
  let slots = expansionSlots(expansion, from, changes, outerMirrors, active?.from);
  let end = from + expansion.text.length;
  if (previous && slots.length) {
    const before = previous.slots.slice(0, previous.index).map(slot => mapSlot(slot, changes, -1, -1));
    const after = previous.slots.slice(previous.index + 1).map(slot => mapSlot(slot, changes, 1, 1));
    // 嵌套缩写接入外层填写顺序，继续保留分母等后续位置。
    slots = [...before, ...slots, ...after];
    end = changes.mapPos(previous.end, 1);
  } else if (previous) {
    slots = previous.slots.map((slot, index) => mapSlot(slot, changes,
      index <= previous.index ? -1 : 1, index < previous.index ? -1 : 1));
    end = changes.mapPos(previous.end, 1);
  }
  const index = previous ? previous.index : 0;
  const target = expansion.slots.length ? slots[index] : null;
  return {
    changes,
    selection: target ? { anchor: target.from, head: target.to } : { anchor: from + expansion.text.length },
    effects: setSession.of(slots.length ? { slots, index, end } : null),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.complete',
    scrollIntoView: true,
  };
}

export function moveSlot(view, direction) {
  const session = view.state.field(snippetSession);
  if (!session) {
    return false;
  }
  const next = session.index + direction;
  if (next < 0) {
    return true;
  }
  const target = session.slots[next];
  view.dispatch({
    selection: target ? { anchor: target.from, head: target.to } : { anchor: session.end },
    effects: setSession.of(target ? { ...session, index: next } : null),
    scrollIntoView: true,
  });
  return true;
}
