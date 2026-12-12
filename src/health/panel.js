import { categories, rules, scanLibrary, severity } from './scanner.js';

const pageSize = 30;
const number = value => value.toLocaleString('zh-CN');

export function createHealthPanel(host) {
  const { escape, element } = host;
  let report = null;
  let active = null;
  let message = '';
  let filters = {};
  let offset = 0;

  function view() {
    let button = report ? '重新扫描' : '开始扫描';
    if (active) {
      button = '取消扫描';
    }
    return `<div class="health-head">
      <button class="plain" data-action="sub:overview">‹ 设置与数据</button>
      <div class="row"><h1>知识库健康检查</h1><span class="spacer"></span>
      <button class="btn ${active ? '' : 'primary'}" data-health="scan">${button}</button></div>
      <div class="health-status" role="status">${escape(message || summary())}</div>
      ${active ? `<progress value="${active.done}" max="${active.total || 1}" aria-label="扫描进度"></progress>` : ''}
    </div>${report ? dashboard() : introduction()}`;
  }

  function summary() {
    if (active) {
      return '正在检查 ' + number(active.done) + ' / ' + number(active.total) + ' 页';
    }
    if (!report) {
      return '在本机只读检查全部有效页面，不修改笔记，不调用 AI。';
    }
    return report.time.toLocaleString('zh-CN') + '　检查 ' + number(report.total)
      + ' 页，涉及 ' + number(report.affected) + ' 页。结果保留至本次应用退出。';
  }

  function introduction() {
    const descriptions = {
      content: '空白文章、重复段落、占位文字、疑似截断和未闭合的代码块',
      math: '正文与词条简释中的公式定界符和 KaTeX 解析错误',
      links: '失效页面、小节、回收站引用、歧义链接和手动关联',
      terms: '缺失的简释与领域、同名词条和多义别名',
    };
    const rows = Object.entries(descriptions).map(([key, text]) =>
      `<div class="list-row"><strong>${categories[key]}</strong><span>${text}</span></div>`);
    return `<section class="panel health-intro">${rows.join('')}</section>`;
  }

  function select(key, title, options) {
    const items = Object.entries(options).map(([value, label]) =>
      `<option value="${escape(value)}" ${filters[key] === value ? 'selected' : ''}>${escape(label)}</option>`);
    return `<select aria-label="${title}" data-filter="${key}"><option value="">${title}</option>${items.join('')}</select>`;
  }

  function dashboard() {
    const counts = { all: report.issues.length, error: 0, review: 0, tip: 0 };
    const targets = new Map();
    const types = new Set();
    for (const issue of report.issues) {
      counts[issue.level] += 1;
      if (!filters.category || filters.category === issue.category) {
        types.add(issue.rule);
      }
      if (issue.rule === 'missing') {
        targets.set(issue.detail, (targets.get(issue.detail) || 0) + 1);
      }
    }
    const levels = Object.entries({ all: '全部问题', ...severity }).map(([key, title]) =>
      `<button data-health="level" data-value="${key}" aria-pressed="${(filters.level || 'all') === key}">
        <span>${title}</span><strong>${number(counts[key])}</strong></button>`);
    const typesByKey = Object.fromEntries([...types].map(key => [key, rules[key][2]]));
    const sorted = [...targets].sort((left, right) => right[1] - left[1]);
    const byTarget = Object.fromEntries(sorted.map(([name, count]) => [name, name + ' (' + count + ')']));
    const showTargets = targets.size && (!filters.level || filters.level === 'error') && (!filters.category || filters.category === 'links')
      && (!filters.rule || filters.rule === 'missing');
    return `<div class="health-levels">${levels.join('')}</div>
      <div class="health-tools">
        ${select('category', '全部类别', categories)}
        ${select('rule', '全部问题类型', typesByKey)}
        ${showTargets ? select('target', '失效目标 · ' + targets.size, byTarget) : ''}
        <input class="input" type="search" data-filter="text" aria-label="筛选问题" placeholder="标题、领域或问题内容" value="${escape(filters.text || '')}">
        <button class="plain" data-health="reset">重置</button>
      </div>
      <div id="healthList">${results()}</div>`;
  }

  function row(issue) {
    const location = issue.field + (issue.line ? ' · 第 ' + issue.line + ' 行' : '');
    return `<button class="health-row" data-health="open" data-index="${issue.index}">
      <span class="health-badge ${issue.level}">${severity[issue.level]}</span>
      <span class="health-main"><strong>${escape(issue.title)}</strong>
        <span class="health-path">${escape(issue.path)} · ${location}</span>
        <span><b>${issue.label}</b>　${escape(issue.detail)}</span>
        ${issue.excerpt ? `<span class="health-excerpt">${escape(issue.excerpt)}</span>` : ''}
      </span><span aria-hidden="true">›</span></button>`;
  }

  function results() {
    const query = filters.text?.trim().toLowerCase();
    const matches = report.issues.filter(issue =>
      (!filters.level || filters.level === issue.level)
      && (!filters.category || filters.category === issue.category)
      && (!filters.rule || filters.rule === issue.rule)
      && (!filters.target || (issue.rule === 'missing' && issue.detail === filters.target))
      && (!query || issue.search.includes(query)));
    if (!matches.length) {
      return `<div class="empty">${report.issues.length ? '当前筛选下没有问题' : '未发现上述类型的问题'}</div>`;
    }
    const end = Math.min(matches.length, offset + pageSize);
    return `<div class="row health-count"><span>第 ${offset + 1}–${end} 项，共 ${number(matches.length)} 项</span>
      <span class="spacer"></span>
      <button class="plain" data-health="prev" ${offset ? '' : 'disabled'}>上一页</button>
      <button class="plain" data-health="next" ${end === matches.length ? 'disabled' : ''}>下一页</button></div>
      <div class="panel">${matches.slice(offset, end).map(row).join('')}</div>`;
  }

  function refresh() {
    const root = element();
    if (root) {
      root.innerHTML = view();
    }
  }

  function stop(reason) {
    active?.controller.abort();
    active = null;
    message = reason;
    refresh();
  }

  async function start() {
    const pages = host.pages();
    const controller = new AbortController();
    active = { controller, done: 0, total: pages.length };
    message = '';
    refresh();
    try {
      const result = await scanLibrary({
        pages, get: host.get, resolve: host.resolve, signal: controller.signal,
        progress(done) {
          active.done = done;
          const root = element();
          if (root) {
            root.querySelector('progress').value = done;
            root.querySelector('.health-status').textContent = summary();
          }
        },
      });
      if (!result || controller.signal.aborted) {
        return;
      }
      result.issues.forEach((issue, index) => {
        issue.index = index;
        issue.path = host.path(issue.id);
        issue.search = [issue.title, issue.path, issue.label, issue.detail, issue.excerpt].join(' ').toLowerCase();
      });
      report = result;
      filters = {};
      offset = 0;
      active = null;
      refresh();
    } catch (error) {
      stop('扫描未完成，请重试。' + String(error));
    }
  }

  function mount() {
    const root = element();
    root.oninput = event => {
      if (event.target.dataset.filter === 'text') {
        filters.text = event.target.value;
        offset = 0;
        root.querySelector('#healthList').innerHTML = results();
      }
    };
    root.onchange = event => {
      const key = event.target.dataset.filter;
      if (!key || key === 'text') {
        return;
      }
      filters[key] = event.target.value;
      if (key === 'category') {
        filters.rule = '';
      }
      if (key !== 'target') {
        filters.target = '';
      }
      offset = 0;
      refresh();
    };
    root.onclick = event => {
      const button = event.target.closest('[data-health]');
      if (!button) {
        return;
      }
      const action = button.dataset.health;
      if (action === 'scan') {
        if (active) {
          stop(report ? '已取消，仍显示上一次完整结果。' : '已取消扫描。');
        } else {
          void start();
        }
        return;
      }
      if (action === 'open') {
        host.open(report.issues[Number(button.dataset.index)]);
        return;
      }
      if (action === 'next' || action === 'prev') {
        offset += action === 'next' ? pageSize : -pageSize;
      } else {
        offset = 0;
        filters = action === 'level' && button.dataset.value !== 'all' ? { level: button.dataset.value } : {};
      }
      refresh();
    };
  }

  return {
    mount,
    html: () => `<section id="healthCenter">${view()}</section>`,
    invalidate(ids) {
      if ((!report && !active) || ids?.length === 0) {
        return;
      }
      report = null;
      stop('知识库已更新，请重新扫描。');
    },
  };
}
