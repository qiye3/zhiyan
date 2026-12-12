import { checkPage, scanLibrary } from './scanner.js';

export const healthTools = new Set([
  'scan_library', 'get_scan_status', 'list_health_issues',
  'get_health_issue', 'check_page', 'recheck_issues',
]);

function ignoreKey(issue) {
  return JSON.stringify([issue.id, issue.field, issue.rule, issue.offset, issue.detail, issue.query]);
}

export function createHealthService(host, onChange) {
  let report = null;
  let active = null;
  let message = '';
  let timer = null;
  let generation = 0;
  const session = Date.now().toString(36);
  const dirty = new Set();
  let ignored = new Set();
  let planned = new Set();

  function restore(preferences) {
    ignored = new Set(preferences?.ignored || []);
    planned = new Set(preferences?.planned || []);
  }
  restore(host.preferences);

  function classify(issue, index) {
    let state = 'open';
    if (issue.rule === 'missing' && planned.has(issue.detail)) {
      state = 'planned';
    } else if (ignored.has(ignoreKey(issue))) {
      state = 'ignored';
    }
    return { ...issue, state, issue_id: session + '-' + generation + '-' + index };
  }

  function publish() {
    generation += 1;
    report.items = report.issues.map(classify);
    onChange();
  }

  function cancel(reason) {
    clearTimeout(timer);
    active?.controller.abort();
    active = null;
    message = reason;
    onChange();
  }

  async function start(incremental = false) {
    if (active) {
      return;
    }
    clearTimeout(timer);
    const pages = host.pages();
    const controller = new AbortController();
    active = { controller, done: 0, total: pages.length };
    message = '';
    onChange();
    try {
      const result = await scanLibrary({
        pages, get: host.get, resolve: host.resolve, signal: controller.signal,
        previous: incremental ? report?.cache : null,
        changed: dirty,
        progress(done) {
          active.done = done;
          onChange('progress');
        },
      });
      if (!result || controller.signal.aborted) {
        return;
      }
      report = result;
      active = null;
      dirty.clear();
      publish();
    } catch (error) {
      cancel('扫描未完成：' + String(error));
    }
  }

  function invalidate(ids) {
    if (ids?.length === 0 || (!report && !active)) {
      return;
    }
    if (!ids) {
      report = null;
      dirty.clear();
      cancel('知识库已更新，请重新扫描');
      return;
    }
    for (const id of ids) {
      dirty.add(id);
    }
    cancel('正在更新检查结果');
    timer = setTimeout(() => start(true), 600);
  }

  function status() {
    let state = 'idle';
    if (report) {
      state = 'complete';
    }
    if (dirty.size) {
      state = 'stale';
    }
    if (active) {
      state = 'running';
    }
    return {
      state, message, total: active?.total ?? report?.total ?? 0,
      completed: active?.done ?? report?.total ?? 0, checked: report?.checked ?? 0,
      time: report?.time.toISOString(), issues: report?.items.filter(item => item.state === 'open').length,
    };
  }

  async function update(items, action) {
    if (!items.length || dirty.size || active) {
      return;
    }
    const nextIgnored = new Set(ignored);
    const nextPlanned = new Set(planned);
    for (const item of items) {
      if (action === 'plan' && item.rule === 'missing') {
        nextPlanned.add(item.detail);
      } else if (action === 'ignore') {
        nextIgnored.add(ignoreKey(item));
      } else if (action === 'restore') {
        nextIgnored.delete(ignoreKey(item));
        if (item.state === 'planned') {
          nextPlanned.delete(item.detail);
        }
      }
    }
    await host.save({ ignored: [...nextIgnored], planned: [...nextPlanned] });
    ignored = nextIgnored;
    planned = nextPlanned;
    if (report) {
      publish();
    }
  }

  function api(tool, args) {
    if (tool === 'get_scan_status') {
      return status();
    }
    if (tool === 'scan_library' || tool === 'recheck_issues') {
      if (active) {
        return status();
      }
      if (tool === 'recheck_issues' && report) {
        for (const item of report.items) {
          dirty.add(item.id);
        }
      }
      void start(tool === 'recheck_issues');
      return status();
    }
    if (tool === 'check_page') {
      if (typeof args.page_id !== 'string' || !Object.hasOwn(host.nodes(), args.page_id)) {
        throw new Error('请提供有效的页面 ID');
      }
      const page = host.get(args.page_id);
      if (!page || page.deleted) {
        throw new Error('页面不存在或已回收');
      }
      const issues = checkPage(page, { pages: host.pages(), get: host.get, resolve: host.resolve });
      return { page_id: page.id, issues };
    }
    if (!report || dirty.size || active) {
      throw new Error('请先完成扫描，使用 get_scan_status 查询进度');
    }
    if (tool === 'get_health_issue') {
      const item = report.items.find(entry => entry.issue_id === args.issue_id);
      if (!item) {
        throw new Error('问题不存在或报告已更新，请重新列出问题');
      }
      return item;
    }
    const { offset = 0, limit = 30, state = 'open' } = args;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('offset 必须是非负整数，limit 为 1–100');
    }
    const items = report.items.filter(item => item.state === state
      && (!args.category || args.category === item.category)
      && (!args.level || args.level === item.level)
      && (!args.page_id || args.page_id === item.id));
    const issues = items.slice(offset, offset + limit).map(({ issue_id, id, title, rule, label, line, level, category }) =>
      ({ issue_id, page_id: id, title, rule, label, line, level, category }));
    return { total: items.length, issues, next_offset: offset + limit < items.length ? offset + limit : null };
  }

  return {
    start, update, invalidate, api, restore, status,
    cancel: () => cancel('已取消扫描'),
    items: () => report && !dirty.size ? report.items : [],
  };
}
