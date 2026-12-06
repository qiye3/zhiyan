import { StateEffect, StateField } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { isolateHistory } from '@codemirror/commands';

const beginPaste = StateEffect.define();
const endPaste = StateEffect.define();
const pendingRanges = StateField.define({
  create: () => new Map(),
  update(previous, transaction) {
    const ranges = new Map();
    if (!transaction.isUserEvent('undo') && !transaction.isUserEvent('redo')) {
      for (const [token, range] of previous) {
        if (range.from !== range.to && transaction.changes.touchesRange(range.from, range.to)) {
          continue;
        }
        ranges.set(token, {
          from: transaction.changes.mapPos(range.from, -1),
          to: transaction.changes.mapPos(range.to, -1),
        });
      }
    }
    for (const effect of transaction.effects) {
      if (effect.is(beginPaste)) {
        ranges.set(effect.value.token, effect.value.range);
      } else if (effect.is(endPaste)) {
        ranges.delete(effect.value);
      }
    }
    return ranges;
  },
});

export function imagePaste(saveImage, onError) {
  const pending = new Set();
  let destroyed = false;
  let sequence = 0;

  async function pasteImages(view, files, token) {
    try {
      const references = await Promise.all(files.map(saveImage));
      if (destroyed) {
        return;
      }
      const range = view.state.field(pendingRanges).get(token);
      if (!range) {
        return;
      }
      const before = view.state.sliceDoc(Math.max(0, range.from - 1), range.from);
      const leading = before && before !== '\n' ? '\n\n' : '';
      const insert = leading + references.map(reference => '![图片](' + reference + ')').join('\n\n') + '\n\n';
      view.dispatch({
        changes: { from: range.from, to: range.to, insert },
        selection: { anchor: range.from + insert.length },
        effects: endPaste.of(token),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.paste',
        scrollIntoView: true,
      });
    } catch (error) {
      if (!destroyed) {
        view.dispatch({ effects: endPaste.of(token) });
        onError(error);
      }
    }
  }

  function insertFiles(view, files) {
    if (!files.length) {
      return;
    }
    if (files.some(file => !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024)) {
      onError(new Error('请粘贴 20 MB 以内的 PNG、JPEG、GIF 或 WebP 图片'));
      return;
    }
    const token = ++sequence;
    const selection = view.state.selection.main;
    view.dispatch({ effects: beginPaste.of({ token, range: { from: selection.from, to: selection.to } }) });
    const upload = pasteImages(view, files, token);
    pending.add(upload);
    upload.finally(() => pending.delete(upload));
  }

  return {
    insertFiles,
    extension: [
      pendingRanges,
      ViewPlugin.fromClass(class {
        destroy() {
          destroyed = true;
        }
      }),
      EditorView.domEventHandlers({
        paste(event, view) {
          const files = [...(event.clipboardData?.items || [])]
            .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
            .map(item => item.getAsFile()).filter(Boolean);
          if (!files.length) {
            return false;
          }
          event.preventDefault();
          insertFiles(view, files);
          return true;
        },
      }),
    ],
    async flush() {
      while (pending.size) {
        await Promise.all(pending);
      }
    },
  };
}
