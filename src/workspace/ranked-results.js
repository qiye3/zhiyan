// 首屏保留有序前缀，同分项插到已有结果之后，保持与稳定全排序相同的顺序。
export function rankedResults(compare, limit) {
  const rows = [];
  const bounded = limit <= 512;
  let total = 0;

  function add(item) {
    total += 1;
    if (!bounded) {
      rows.push(item);
      return;
    }
    if (rows.length === limit && compare(item, rows[limit - 1]) >= 0) {
      return;
    }
    let low = 0;
    let high = rows.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (compare(item, rows[middle]) < 0) {
        high = middle;
      } else {
        low = middle + 1;
      }
    }
    rows.splice(low, 0, item);
    if (rows.length > limit) {
      rows.pop();
    }
  }

  function finish() {
    if (!bounded) {
      rows.sort(compare);
      rows.length = Math.min(limit, rows.length);
    }
    return { rows, total };
  }

  return { add, finish };
}
