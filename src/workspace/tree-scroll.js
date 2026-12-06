/** 目录重建、切换或暂时隐藏时，保留各个目录视图的滚动位置。 */
export function createTreeScrollMemory(container) {
  const positions = new Map();
  let activeScope = null;
  return {
    render(scope, renderContents) {
      const previous = container.querySelector('.tree-list');
      if (previous && activeScope !== null) {
        positions.set(activeScope, previous.scrollTop);
      }
      renderContents();
      activeScope = scope;
      const next = container.querySelector('.tree-list');
      if (next) {
        next.scrollTop = positions.get(scope) ?? 0;
      }
    },
    clear() {
      positions.clear();
      activeScope = null;
    },
  };
}
