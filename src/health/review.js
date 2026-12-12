// 建议仅在本次会话保留。MCP 只负责提交，应用与丢弃由检查中心处理。
export function createReviewQueue(host, onChange) {
  const pending = new Map();
  let sequence = 0;

  function validate(pageId, version) {
    const page = host.get(pageId);
    if (typeof pageId !== 'string' || !Object.hasOwn(host.nodes(), pageId) || !page || page.deleted) {
      throw new Error('页面不存在或已回收');
    }
    if (!Number.isSafeInteger(version) || host.versionFor(pageId) !== version) {
      throw new Error('页面版本已变化，请重新读取页面并提交建议');
    }
    if (host.editing(pageId)) {
      throw new Error('页面正在编辑，请结束编辑后再试');
    }
    return page;
  }

  function submit({ page_id: id, expected_version: version, original, replacement, reason }) {
    const page = validate(id, version);
    for (const text of [original, replacement, reason]) {
      if (typeof text !== 'string' || !text.trim() || text.length > 50000) {
        throw new Error('原文、替换内容和理由须为非空文本，每项最多 50000 字符');
      }
    }
    if (reason.length > 500 || original === replacement) {
      throw new Error('理由最多 500 字符，替换内容须与原文不同');
    }
    const from = page.body.indexOf(original);
    if (from < 0 || from !== page.body.lastIndexOf(original)) {
      throw new Error('原文必须在正文中恰好出现一次，请补充上下文');
    }
    if (pending.size >= 50) {
      throw new Error('请先处理已有修改建议');
    }
    const key = String(++sequence);
    const context = { id, from, to: from + original.length, selected: original, body: page.body, version };
    pending.set(key, { key, title: page.title, context, replacement, reason });
    onChange();
    return { proposal_id: key, state: 'pending', page_id: id, version };
  }

  function discard(key) {
    pending.delete(key);
    onChange();
  }

  function verify(key) {
    const entry = pending.get(key);
    if (!entry) {
      throw new Error('建议已失效');
    }
    const { context } = entry;
    const page = validate(context.id, context.version);
    if (page.body !== context.body) {
      throw new Error('正文已变化，请重新提交建议');
    }
    return entry;
  }

  return { submit, verify, discard, entries: () => [...pending.values()], clear: () => pending.clear() };
}

export function sourcePairs(cache, get) {
  const pairs = [];
  for (const [id, entry] of cache) {
    for (const { source, offset } of entry.sources.values()) {
      pairs.push({ id, title: get(id).title, source, offset });
    }
  }
  return pairs;
}
