import { checkLegacySources, sameSource } from './source-text.js';
import { createReviewQueue, sourcePairs } from './review.js';
import { selectPages } from './quality.js';
import { checkPage, scanLibrary } from './scanner.js';

export const healthTools = new Set([
  'propose_health_edit', 'scan_library', 'get_scan_status', 'list_health_issues',
  'get_health_issue', 'check_page', 'recheck_issues',
]);

function ignoreKey(issue) {
  if (issue.source) {
    return JSON.stringify([issue.id, issue.source.key, issue.source.fingerprint]);
  }
  return JSON.stringify([issue.id, issue.field, issue.rule, issue.offset, issue.detail, issue.query]);
}

function packSources(snapshots) {
  // 同一篇来源通常派生多个词条，共用相同版本与时间的记录。
  const groups = new Map();
  for (const [pair, snapshot] of snapshots) {
    const [id, key] = JSON.parse(pair);
    const group = JSON.stringify([key, snapshot]);
    if (!groups.has(group)) {
      groups.set(group, { key, snapshot, ids: [] });
    }
    groups.get(group).ids.push(id);
  }
  return [...groups.values()];
}

export function createHealthService(host, onChange) {
  const reviews = createReviewQueue(host, () => onChange('reviews'));
  let report = null;
  let active = null;
  let message = '';
  let timer = null;
  let generation = 0;
  const session = Date.now().toString(36);
  const dirty = new Set();
  let ignored = new Set();
  let planned = new Set();
  let baselines = new Map();
  let scope = {};
  let untracked = 0;

  function countUntracked() {
    let count = 0;
    for (const [id, entry] of report.cache) {
      for (const key of entry.sources.keys()) {
        if (!baselines.has(JSON.stringify([id, key]))) {
          count += 1;
        }
      }
    }
    return count;
  }

  function restore(preferences) {
    reviews.clear();
    baselines = new Map();
    scope = {};
    for (const { key, ids, snapshot } of preferences?.sources || []) {
      for (const id of ids) {
        baselines.set(JSON.stringify([id, key]), snapshot);
      }
    }
    ignored = new Set(preferences?.ignored || []);
    planned = new Set(preferences?.planned || []);
  }
  restore(host.preferences);

  function classify(issue, index) {
    let state = 'open';
    if (issue.rule === 'missing' && planned.has(issue.detail)) {
      state = 'planned';
    } else if (ignored.has(ignoreKey(issue)) || (issue.group && ignored.has(issue.group))) {
      state = 'ignored';
    }
    return { ...issue, state, issue_id: session + '-' + generation + '-' + index };
  }

  function publish() {
    generation += 1;
    untracked = countUntracked();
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

  async function start(incremental = false, requested = {}) {
    if (active) {
      return;
    }
    clearTimeout(timer);
    const pages = host.pages();
    const nextScope = incremental ? scope : requested;
    const selected = selectPages(pages, host.get, nextScope);
    const controller = new AbortController();
    active = { controller, done: 0, total: selected.length, scope: nextScope };
    message = '';
    onChange();
    try {
      const result = await scanLibrary({
        pages, get: host.get, resolve: host.resolve, signal: controller.signal,
        previous: incremental ? report?.cache : null,
        changed: dirty, scope: nextScope, baselines, versionFor: host.versionFor, selected,
        progress(done) {
          active.done = done;
          onChange('progress');
        },
      });
      if (!result || controller.signal.aborted) {
        return;
      }
      if (host.sourceHistory) {
        result.issues = await checkLegacySources(result.issues, host, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
      }
      scope = nextScope;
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
      scope: active?.scope || scope, untracked: report ? untracked : 0,
      state, message, total: active?.total ?? report?.total ?? 0,
      completed: active?.done ?? report?.total ?? 0, checked: report?.checked ?? 0,
      time: report?.time.toISOString(), issues: report?.items.filter(item => item.state === 'open').length,
    };
  }

  function updatedSources(items, action) {
    if (action !== 'track' && action !== 'confirm') {
      return baselines;
    }
    const snapshots = new Map(baselines);
    const time = new Date().toISOString();
    function snapshot({ fingerprint, textFingerprint, version }) {
      return { fingerprint, textFingerprint, version, time };
    }
    if (action === 'track') {
      for (const [id, entry] of report.cache) {
        for (const { source } of entry.sources.values()) {
          const key = JSON.stringify([id, source.key]);
          if (!snapshots.has(key)) {
            snapshots.set(key, snapshot(source));
          }
        }
      }
    }
    if (action === 'confirm') {
      for (const item of items) {
        snapshots.set(JSON.stringify([item.id, item.source.key]), snapshot(item.source));
      }
    }
    return snapshots;
  }

  async function update(items, action) {
    if ((!items.length && action !== 'track') || !report || dirty.size || active) {
      return;
    }
    const snapshots = updatedSources(items, action);
    const nextIgnored = new Set(ignored);
    const nextPlanned = new Set(planned);
    for (const item of items) {
      if (action === 'plan' && item.rule === 'missing') {
        nextPlanned.add(item.detail);
      } else if (action === 'polysemy' && item.group) {
        nextIgnored.add(item.group);
      } else if (action === 'ignore') {
        nextIgnored.add(ignoreKey(item));
      } else if (action === 'restore') {
        nextIgnored.delete(ignoreKey(item));
        nextIgnored.delete(item.group);
        if (item.state === 'planned') {
          nextPlanned.delete(item.detail);
        }
      }
    }
    await host.save({ ignored: [...nextIgnored], planned: [...nextPlanned], sources: packSources(snapshots) });
    baselines = snapshots;
    ignored = nextIgnored;
    planned = nextPlanned;
    if (report && action === 'confirm') {
      report.issues = report.issues.filter(issue => !issue.source ||
        !sameSource(baselines.get(JSON.stringify([issue.id, issue.source.key])), issue.source));
    }
    if (report) {
      publish();
    }
  }

  function readScope(args) {
    const { directory_id, domain } = args;
    if (directory_id !== undefined && (typeof directory_id !== 'string' ||
        !Object.hasOwn(host.nodes(), directory_id) || host.get(directory_id).deleted)) {
      throw new Error('请提供有效的目录 ID');
    }
    if (domain !== undefined && (typeof domain !== 'string' || !domain.trim())) {
      throw new Error('请提供有效的学科名称');
    }
    return { directory_id, domain };
  }

  function api(tool, args) {
    if (tool === 'propose_health_edit') {
      return reviews.submit(args);
    }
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
      void start(tool === 'recheck_issues', readScope(args));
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
      const issues = checkPage(page, { pages: host.pages(), get: host.get, resolve: host.resolve, baselines, versionFor: host.versionFor });
      if (host.sourceHistory) {
        return checkLegacySources(issues, host).then(checked => ({ page_id: page.id, issues: checked }));
      }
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
    const filter = readScope(args);
    let allowed = null;
    if (filter.directory_id || filter.domain) {
      allowed = new Set(selectPages(host.pages(), host.get, filter).map(page => page.id));
    }
    const items = report.items.filter(item => item.state === state
      && (!allowed || allowed.has(item.id))
      && (!args.rule || args.rule === item.rule)
      && (!args.category || args.category === item.category)
      && (!args.level || args.level === item.level)
      && (!args.page_id || args.page_id === item.id));
    const issues = items.slice(offset, offset + limit).map(({ issue_id, id, title, rule, label, line, level, category }) =>
      ({ issue_id, page_id: id, title, rule, label, line, level, category }));
    return { total: items.length, issues, next_offset: offset + limit < items.length ? offset + limit : null };
  }

  return {
    start, update, invalidate, api, restore, status, reviews,
    pairs: () => report && !dirty.size ? sourcePairs(report.cache, host.get) : [],
    cancel: () => cancel('已取消扫描'),
    items: () => report && !dirty.size ? report.items : [],
  };
}
