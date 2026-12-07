/** 批量导入更新稍后合并呈现；滚动时等用户停下，避免替换正在滚动的目录。 */
export function createDeferredRefresh(refresh, delay = 180) {
  let timer = null;
  let pending = false;

  function cancel() {
    clearTimeout(timer);
    timer = null;
    pending = false;
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      pending = false;
      refresh();
    }, delay);
  }

  return {
    request() {
      pending = true;
      schedule();
    },
    onScroll() {
      if (pending) {
        schedule();
      }
    },
    cancel,
  };
}
