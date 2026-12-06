export function createSelectionPreview() {
  let overlay = null;
  let painted = false;

  function clear() {
    if (painted) {
      CSS.highlights.delete('zhiyan-reading-selection');
      painted = false;
    }
    overlay?.remove();
    overlay = null;
  }

  return {
    show(range) {
      clear();
      if (typeof Highlight === 'function' && CSS.highlights) {
        CSS.highlights.set('zhiyan-reading-selection', new Highlight(range));
        painted = true;
        return;
      }
      // 较早的 WebKit 没有 Custom Highlight API，使用不接收点击的透明选区层。
      overlay = document.createElement('div');
      overlay.className = 'reading-selection-preview';
      overlay.setAttribute('aria-hidden', 'true');
      const rectangles = new Set();
      for (const rectangle of range.getClientRects()) {
        const key = [rectangle.left, rectangle.top, rectangle.width, rectangle.height].join(':');
        if (!rectangle.width || rectangles.has(key)) {
          continue;
        }
        rectangles.add(key);
        const fragment = document.createElement('span');
        Object.assign(fragment.style, {
          left: rectangle.left + 'px',
          top: rectangle.top + 'px',
          width: rectangle.width + 'px',
          height: rectangle.height + 'px',
        });
        overlay.append(fragment);
      }
      document.body.append(overlay);
    },
    clear,
  };
}
