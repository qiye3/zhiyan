// @ts-check
/**
 * @param {() => Promise<void>} save
 * @param {(error: unknown) => void} onError
 * @param {number} delay
 * @param {() => boolean} hasChanges
 */
export function createAutosave(save, onError, delay = 650, hasChanges = () => false) {
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let pending = false;

  function cancel() {
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = null;
    pending = false;
  }

  async function flush() {
    cancel();
    await save();
    // 写入期间仍可能有新输入，切页或退出前必须提交最后一笔改动。
    while (hasChanges()) {
      cancel();
      await save();
    }
  }

  return {
    schedule() {
      pending = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        flush().catch(onError);
      }, delay);
    },
    flush,
    cancel,
    get pending() {
      return pending;
    },
  };
}
