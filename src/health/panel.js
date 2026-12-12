import { categories, rules, severity } from './scanner.js';
import { createHealthService } from './service.js';

const views = { open: '全部问题', planned: '待补专题', ignored: '已忽略' };
const icons = { open: 'grid', planned: 'clock', ignored: 'checkcircle', content: 'file', math: 'sigma', links: 'link', terms: 'dictionary', sources: 'book', structure: 'network' };

export function createHealthPanel(host) {
  const { escape, icon, element } = host;
  const service = createHealthService(host, render);
  let view = 'open';
  let category = '';
  let rule = '';
  let level = '';
  let query = '';
  let limit = 40;
  let selecting = false;
  let saving = false;
  let showFilters = false;
  let comparing = false;
  let pairs = [];
  let pairQuery = '';
  let pairLimit = 40;
  const selected = new Set();

  function current() {
    return service.items().filter(item => item.state === view && (!category || item.category === category));
  }

  function matches() {
    const needle = query.trim().toLowerCase();
    const items = current().filter(item => (!level || item.level === level) && (!rule || item.rule === rule)
      && (!needle || [item.title, host.path(item.id), item.label, item.detail, item.excerpt].join(' ').toLowerCase().includes(needle)));
    if (view === 'planned') {
      items.sort((left, right) => left.detail.localeCompare(right.detail));
    }
    return items;
  }

  function tree() {
    const items = service.items();
    function folder(key, name) {
      const group = Object.hasOwn(categories, key);
      const subset = items.filter(item => group ? item.state === 'open' && item.category === key : item.state === key);
      const count = key === 'planned' ? new Set(subset.map(item => item.detail)).size : subset.length;
      const active = key === (category || view);
      return `<button class="collection-folder ${active ? 'active' : ''}" data-action="healthView:${key}" ${service.status().time ? '' : 'disabled'}>
        ${icon(icons[key])}<span>${name}</span><small>${count || ''}</small></button>`;
    }
    return `<div class="tree-head"><strong>知识库检查</strong><span class="spacer"></span>
      <button class="icon-btn" title="返回设置" aria-label="返回设置" data-action="sub:overview">${icon('settings')}</button></div>
      <div class="tree-list collection-folders health-folders" id="treeList">
        ${folder('open', views.open)}
        <div class="collection-folder-heading">问题分类</div>
        ${Object.entries(categories).map(([key, name]) => folder(key, name)).join('')}
        <div class="collection-folder-heading">已整理</div>
        ${folder('planned', views.planned)}${folder('ignored', views.ignored)}
      </div>`;
  }

  function statusText() {
    const status = service.status();
    if (status.state === 'running') {
      return '正在检查 ' + status.completed.toLocaleString() + ' / ' + status.total.toLocaleString() + ' 页';
    }
    if (status.message || !status.time) {
      return status.message;
    }
    const time = new Date(status.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    const { domain, directory_id } = status.scope;
    const range = [host.get(directory_id)?.title, domain].filter(Boolean).join(' / ');
    const prefix = range ? range + ' · ' : '';
    return prefix + time + ' 检查 · ' + status.total.toLocaleString() + ' 页';
  }

  function control(action, label, symbol, extra = '') {
    return `<button class="icon-btn" data-health="${action}" aria-label="${label}" title="${label}" ${extra}>${icon(symbol)}</button>`;
  }

  function tabs(key, choices, selectedKey) {
    return Object.entries(choices).map(([value, label]) =>
      `<button data-health="${key}" data-value="${value}" aria-pressed="${value === selectedKey}">${label}</button>`).join('');
  }

  function reviewList() {
    const entries = service.reviews.entries();
    if (!entries.length) {
      return '';
    }
    return `<details class="health-reviews" open>
      <summary>修改建议 · ${entries.length} <small>仅本次会话保留</small></summary>
      ${entries.map(entry => `<div class="collection-row">
        <button class="list-row health-row" data-health="preview" data-id="${entry.key}">
          ${icon('file')}<span class="spacer"><strong class="truncate">${escape(entry.title)}</strong>
          <span class="meta truncate">${escape(entry.reason)}</span></span>
          <span class="health-label">预览修改</span>
        </button>
        <button class="plain" data-health="reject" data-id="${entry.key}">拒绝</button>
      </div>`).join('')}</details>`;
  }

  function pairRows() {
    const needle = pairQuery.trim().toLowerCase();
    const rows = [];
    let count = 0;
    for (const [position, pair] of pairs.entries()) {
      if (needle && !(pair.title + ' ' + pair.source.title).toLowerCase().includes(needle)) {
        continue;
      }
      count += 1;
      if (count <= pairLimit) {
        rows.push(`<button class="list-row health-row" data-health="pair" data-id="${position}">
          ${icon('book')}<span class="spacer"><strong class="truncate">${escape(pair.title)}</strong>
          <span class="meta truncate">${escape(pair.source.title)}</span></span>
          <span class="health-label">双栏对照</span></button>`);
      }
    }
    if (count > pairLimit) {
      rows.push('<button class="plain" data-health="morePairs">显示更多结果</button>');
    }
    if (!count) {
      return '<div class="empty">暂无匹配的来源关系</div>';
    }
    return `<div class="health-group">${count} 条来源关系</div>` + rows.join('');
  }

  function pairList() {
    pairs = service.pairs();
    return `<div class="page-head"><h1>来源对照</h1>
      <button class="plain" data-health="pairs">返回来源检查</button></div>
      <div class="dictionary-search"><input class="input" type="search" data-filter="pairs"
        aria-label="搜索词条或来源" placeholder="搜索词条、来源文章或小节" value="${escape(pairQuery)}"></div>
      <div id="healthPairs">${pairRows()}</div>`;
  }

  function sourceToolbar() {
    const status = service.status();
    if (category !== 'sources' || status.state !== 'complete') {
      return '';
    }
    const compare = '<button class="plain" data-health="pairs">来源对照</button>';
    if (!status.untracked) {
      return compare + '<small class="muted">扫描时比较已记录的来源。指定小节的链接只比较对应小节。</small>';
    }
    return `<div class="health-track">${compare}<span>有 ${status.untracked} 条来源关系尚未记录。记录后，内容变化时会提示复核。</span>
      <button class="plain" data-health="track">记录当前版本</button></div>`;
  }

  function toolbar() {
    const items = current();
    if (level && !items.some(item => item.level === level)) {
      level = '';
    }
    const visibleRules = [...new Set(items.filter(item => !level || item.level === level).map(item => item.rule))];
    const choices = Object.fromEntries(visibleRules.map(key => [key, rules[key][2]]));
    const filters = { '': '全部' };
    for (const [key, name] of Object.entries(severity)) {
      const count = items.filter(item => item.level === key).length;
      if (count) {
        filters[key] = name + ' ' + count;
      }
    }
    const title = category ? categories[category] : views[view];
    if (rule && !visibleRules.includes(rule)) {
      rule = '';
    }
    return `<div class="page-head"><h1>${title}</h1>
        <small class="health-status">${escape(statusText())}</small>
        ${view === 'open' ? control('filters', '筛选问题类型', 'filter', 'aria-pressed="' + showFilters + '"') : ''}
        ${control('bulk', selecting ? '退出批量管理' : '批量管理', selecting ? 'x' : 'checkcircle')}
        ${control('scan', service.status().state === 'running' ? '取消扫描' : '重新扫描全库',
          service.status().state === 'running' ? 'x' : 'history')}</div>
      ${sourceToolbar()}
      <div class="dictionary-controls">
        <div class="dictionary-search"><input class="input" type="search" data-filter="text" aria-label="筛选问题" placeholder="搜索页面、目录或问题" value="${escape(query)}"></div>
        ${host.hidden() ? `<div class="dictionary-domain-row">${tabs('view', { open: views.open, ...categories, planned: views.planned, ignored: views.ignored }, category || view)}</div>` : ''}
        ${view === 'open' && (showFilters || rule) ? `<div class="dictionary-domain-row">${tabs('rule', { '': '全部类型', ...choices }, rule)}</div>` : ''}
        <div class="dictionary-toolbar health-toolbar">
          <div class="dictionary-views">${view === 'open' ? tabs('level', filters, level) : ''}</div>
          <small id="healthCount">${matches().length} 项</small>
        </div>
        ${selecting ? '<div id="healthSelection"></div>' : ''}
      </div><div id="healthList">${list()}</div>`;
  }

  function introduction() {
    const running = service.status().state === 'running';
    const descriptions = {
      content: '空白文章、段落重复与疑似截断',
      math: '定界符与公式语法',
      links: '页面、小节与手动关联',
      terms: '简释、领域与别名',
      sources: '词条来源与小节更新',
      structure: '孤立页面、空目录与重复概念',
    };
    return `<div class="page-head"><h1>知识库检查</h1>
        <button class="btn primary" data-health="scan">${icon(running ? 'x' : 'search')}${running ? '取消扫描' : '开始扫描'}</button></div>
      <div class="health-status" role="status">${escape(statusText()) || '在本机检查有效页面，不修改笔记。'}</div>
      ${running ? '<progress aria-label="扫描进度"></progress>' : ''}
      <section class="section"><h2>检查范围</h2><div class="panel">
      ${Object.entries(categories).map(([key, name]) => `<div class="list-row">${icon(icons[key])}
        <span class="spacer">${name}</span><span class="muted">${descriptions[key]}</span></div>`).join('')}
      </div></section>`;
  }

  function relatedActions(item) {
    const id = item.issue_id;
    const compare = `<button class="plain" data-health="compare" data-id="${id}">双栏对照</button>`;
    if (item.source) {
      const date = new Date(item.previous.time).toLocaleDateString('zh-CN');
      return `<span class="muted">上次记录 ${escape(date)}</span>
        <button class="plain" data-health="related" data-id="${id}">查看来源</button>${compare}
        <button class="plain" data-health="confirm" data-id="${id}">已核对</button>`;
    }
    if (item.relatedId) {
      return `<button class="plain" data-health="related" data-id="${id}">查看相似页面</button>${compare}`;
    }
    if (item.group && view === 'open') {
      return `<button class="plain" data-health="polysemy" data-id="${id}">确认整组为多义词</button>`;
    }
    return '';
  }

  function row(item) {
    const location = item.field + (item.line ? ' · 第 ' + item.line + ' 行' : '');
    const path = host.path(item.id);
    const id = item.issue_id;
    const checked = selected.has(id);
    const label = item.state === 'planned' ? '待补专题' : item.label;
    return `<div class="health-entry">
      <div class="collection-row">
        ${selecting ? `<input type="checkbox" data-health="pick" data-id="${id}" aria-label="选择 ${escape(item.title)}" ${checked ? 'checked' : ''}>` : ''}
        <button class="list-row health-row" data-health="${selecting ? 'pick' : 'open'}" data-id="${id}">
          ${icon(icons[item.category])}
          <span class="spacer"><strong class="truncate">${escape(item.title)}</strong>
          <span class="meta truncate">${escape(path)} · ${location}</span></span>
          <span class="health-label">${label}</span>
        </button>
        ${control('details', '查看详情', 'down', 'aria-expanded="false"')}
      </div>
      <div class="health-detail" hidden>
        <div>${escape(item.detail)}</div>
        ${item.excerpt ? `<p>${escape(item.excerpt)}</p>` : ''}
        <div class="row"><button class="plain" data-health="open" data-id="${id}">${icon('arrow')}定位原文</button>
        ${relatedActions(item)}
        ${item.rule === 'missing' && view === 'open' ? `<button class="plain" data-health="target" data-id="${id}">同一目标</button>` : ''}
        <button class="plain" data-health="single" data-id="${id}">${view === 'open' ? '忽略' : view === 'planned' ? '恢复整个专题' : '恢复'}</button></div>
      </div></div>`;
  }

  function list() {
    const items = matches();
    if (!items.length) {
      return '<div class="empty">暂无匹配项</div>';
    }
    if (view === 'planned' && !selecting) {
      const topics = new Map();
      for (const item of items) {
        if (!topics.has(item.detail)) {
          topics.set(item.detail, []);
        }
        topics.get(item.detail).push(item);
      }
      return Array.from(topics, ([target, entries]) => `<details class="health-topic">
        <summary><span>${escape(target)}</span><small>${entries.length} 处引用</small></summary>
        ${entries.map(row).join('')}</details>`).join('');
    }
    let html = '';
    let last = '';
    for (const item of items.slice(0, limit)) {
      if (item.level !== last && !level && view !== 'planned') {
        html += `<div class="collection-folder-heading health-group">${severity[item.level]}</div>`;
        last = item.level;
      }
      html += row(item);
    }
    if (items.length > limit) {
      html += '<button class="plain" data-health="more">显示更多结果</button>';
    }
    return html;
  }

  function selectionBar() {
    const controls = element()?.querySelector('#healthSelection');
    if (!controls) {
      return;
    }
    const items = matches();
    const chosen = items.filter(item => selected.has(item.issue_id));
    const canPlan = chosen.length && chosen.every(item => item.rule === 'missing');
    const action = view === 'open' ? 'ignore' : 'restore';
    controls.innerHTML = `<span class="muted">已选 ${chosen.length} 项</span>
      <button class="plain" data-health="all">${chosen.length === items.length ? '取消全选' : '全选筛选结果'}</button>
      ${canPlan && view === 'open' ? '<button class="plain" data-health="plan">按目标标记为待补专题</button>' : ''}
      <button class="plain" data-health="${action}" ${chosen.length ? '' : 'disabled'}>${view === 'open' ? '忽略' : view === 'planned' ? '恢复整个专题' : '恢复'}</button>`;
  }

  function content() {
    const status = service.status();
    const ready = status.state === 'complete' || (status.state === 'running' && service.items().length > 0);
    if (!ready) {
      return introduction();
    }
    if (comparing && status.state === 'complete') {
      return pairList();
    }
    return toolbar();
  }

  function refreshReviews(list) {
    const scroll = host.scroll();
    const position = scroll.scrollTop;
    const previous = [...list.querySelectorAll('[data-health="preview"]')];
    const remaining = new Set(service.reviews.entries().map(entry => entry.key));
    const removed = previous.findIndex(button => !remaining.has(button.dataset.id));
    list.innerHTML = reviewList();
    scroll.scrollTop = position;
    if (removed < 0) {
      return;
    }
    const buttons = list.querySelectorAll('[data-health="preview"]');
    const next = buttons[removed] || buttons[removed - 1];
    // 等预览弹窗关闭后再移交焦点，避免页面自动滚回开头。
    requestAnimationFrame(() => {
      if (next?.isConnected && !document.querySelector('dialog[open]')) {
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function render(mode) {
    const root = element();
    if (mode === 'reviews') {
      if (root) {
        refreshReviews(root.querySelector('#healthReviews'));
      }
      return;
    }
    if (mode === 'progress') {
      if (root) {
        root.querySelector('.health-status').textContent = statusText();
        const progress = root.querySelector('progress');
        if (progress) {
          const status = service.status();
          progress.max = status.total;
          progress.value = status.completed;
        }
      }
      return;
    }
    if (mode !== 'view') {
      selected.clear();
      selecting = false;
    }
    if (root) {
      // 扫描进度与报告更新不重建建议队列。
      root.querySelector('#healthReport').innerHTML = content();
      selectionBar();
      host.refreshTree();
    }
  }

  function choose(key) {
    comparing = false;
    pairs = [];
    category = Object.hasOwn(categories, key) ? key : '';
    view = category ? 'open' : key;
    level = '';
    rule = '';
    query = '';
    limit = 40;
    render();
    host.top();
  }

  async function save(items, action) {
    saving = true;
    try {
      await service.update(items, action);
      if (action === 'track') {
        host.toast('已记录来源版本');
      }
    } catch (error) {
      host.toast('设置未保存：' + String(error));
    } finally {
      saving = false;
    }
  }

  function handle(button) {
    const { health, value, id } = button.dataset;
    const item = id && service.items().find(entry => entry.issue_id === id);
    if (saving) {
      return;
    }
    if (health === 'preview') {
      try {
        host.preview(service.reviews, id);
      } catch (error) {
        host.toast(String(error));
      }
      return;
    }
    if (health === 'reject') {
      service.reviews.discard(id);
      return;
    }
    if (health === 'pairs') {
      comparing = !comparing;
      pairQuery = '';
      pairLimit = 40;
      render();
      host.top();
      return;
    }
    if (health === 'morePairs') {
      pairLimit += 40;
      element().querySelector('#healthPairs').innerHTML = pairRows();
      return;
    }
    if (health === 'compare' || health === 'pair') {
      const pair = health === 'pair' ? pairs[Number(id)] : item;
      host.compare(pair.id, pair.source?.id || pair.relatedId, pair.source?.section);
      return;
    }
    if (health === 'scan') {
      if (service.status().state === 'running') {
        service.cancel();
      } else {
        void service.start();
      }
      return;
    }
    if (health === 'related') {
      host.related(item.source?.id || item.relatedId, item.source?.section);
      return;
    }
    if (health === 'track' || health === 'confirm' || health === 'polysemy') {
      void save(item ? [item] : [], health);
      return;
    }
    if (health === 'open') {
      host.open(item);
      return;
    }
    if (health === 'details') {
      const detail = button.closest('.health-entry').querySelector('.health-detail');
      detail.hidden = !detail.hidden;
      button.setAttribute('aria-expanded', String(!detail.hidden));
      return;
    }
    if (health === 'view') {
      choose(value);
      return;
    }
    if (health === 'more') {
      limit += 40;
    } else if (health === 'pick') {
      if (selected.has(id)) {
        selected.delete(id);
      } else {
        selected.add(id);
      }
      button.closest('.collection-row').querySelector('input').checked = selected.has(id);
      selectionBar();
      return;
    } else if (health === 'all') {
      const items = matches();
      const clear = items.length === selected.size;
      selected.clear();
      if (!clear) {
        items.forEach(entry => selected.add(entry.issue_id));
      }
    } else if (health === 'bulk') {
      selecting = !selecting;
      selected.clear();
    } else if (health === 'single') {
      void save([item], view === 'open' ? 'ignore' : 'restore');
      return;
    } else if (['plan', 'ignore', 'restore'].includes(health)) {
      void save(matches().filter(entry => selected.has(entry.issue_id)), health);
      return;
    } else {
      if (health === 'filters') {
        showFilters = !showFilters;
        rule = '';
      } else if (health === 'level') {
        level = value;
        rule = '';
      } else if (health === 'rule') {
        rule = value;
      } else if (health === 'target') {
        query = item.detail;
      }
      selected.clear();
      limit = 40;
      host.top();
    }
    render('view');
  }

  function mount() {
    const root = element();
    root.oninput = event => {
      if (event.target.dataset.filter === 'pairs') {
        pairQuery = event.target.value;
        pairLimit = 40;
        root.querySelector('#healthPairs').innerHTML = pairRows();
        host.top();
        return;
      }
      if (event.target.dataset.filter === 'text') {
        query = event.target.value;
        selected.clear();
        limit = 40;
        root.querySelector('#healthList').innerHTML = list();
        root.querySelector('#healthCount').textContent = matches().length + ' 项';
        selectionBar();
        host.top();
      }
    };
    root.onclick = event => {
      const button = event.target.closest('[data-health]');
      if (button) {
        handle(button);
      }
    };
    selectionBar();
  }

  return {
    mount, tree, choose,
    html: () => `<section id="healthCenter"><div id="healthReviews">${reviewList()}</div><div id="healthReport">${content()}</div></section>`,
    invalidate: service.invalidate,
    api: service.api,
    restore(preferences) {
      pairs = [];
      comparing = false;
      service.restore(preferences);
    },
  };
}
