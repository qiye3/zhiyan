import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { createKnowledgeApi } from '../src/api/knowledge-api.js';
import { validateSnapshot } from '../src/storage/validation.js';
import { renderIcon, validatePageIcon } from '../src/workspace/icons.js';
import { imageIconFromBytes, MAX_ICON_BYTES } from '../src/api/icon-image.mjs';
import { shortcutPages } from '../src/workspace/shortcuts.js';

function fixture() {
  const data = { format: 'zhiyan-prototype-v1', nodes: structuredClone(initial), fav: [], customAttrs: [], dark: true };
  for (const identifier of ['order_a', 'order_b', 'order_c']) {
    data.nodes[identifier] = {
      ...structuredClone(data.nodes.products_section),
      id: identifier,
      title: identifier,
      parent: 'personal',
    };
  }
  const versions = new Map(Object.keys(data.nodes).map(identifier => [identifier, 1]));
  const backups = [];
  let editingId = null;
  let onBackup = () => {};
  const api = createKnowledgeApi({
    snapshot: () => data,
    blocked: () => false,
    flush: async () => {},
    versionFor: identifier => versions.get(identifier) ?? 0,
    createId: () => 'new_page',
    editingId: () => editingId,
    backup: async () => {
      backups.push(structuredClone(data));
      onBackup();
      return '/backup.sqlite';
    },
    commit: async (changes, baseline) => {
      for (const identifier of Object.keys(changes)) {
        assert.deepEqual(data.nodes[identifier], baseline[identifier]);
        versions.set(identifier, versions.get(identifier) + 1);
      }
      Object.assign(data.nodes, changes);
      validateSnapshot(data);
    },
  });
  return {
    data, api, backups,
    setEditing(identifier) { editingId = identifier; },
    duringBackup(callback) { onBackup = callback; },
  };
}

async function orderRequest(api, parentId) {
  const listing = parentId === null
    ? (await api('search_pages', { parent_id: null, limit: 100 })).pages
    : (await api('get_page', { page_id: parentId })).children;
  return {
    parent_id: parentId,
    pages: listing.filter(page => page.reorderable).reverse().map(page => ({
      page_id: page.id,
      expected_version: page.version,
    })),
  };
}

test('MCP changes icons, restores defaults and retains page content and shortcuts', async () => {
  const { api, data, backups } = fixture();
  const before = structuredClone(data.nodes.personal);
  const parameters = { page_id: 'personal', expected_version: 1, icon: { type: 'builtin', name: 'atom' } };
  const catalog = await api('list_icons', {});
  assert.ok(catalog.icons.some(icon => icon.id === 'atom'));
  await api('set_page_icon', { ...parameters, dry_run: true });
  assert.deepEqual(data.nodes.personal, before);
  assert.equal(backups.length, 0);
  const applied = await api('set_page_icon', parameters);
  assert.equal(applied.pages[0].version, 2);
  assert.deepEqual(shortcutPages(data.nodes).find(page => page.id === 'personal').icon, parameters.icon);
  assert.deepEqual(data.nodes.personal, { ...before, icon: parameters.icon });
  const unchanged = await api('set_page_icon', { ...parameters, expected_version: 2 });
  assert.equal(unchanged.pages[0].changed, false);
  assert.equal(backups.length, 1);
  await assert.rejects(api('set_page_icon', parameters), /版本/);
  await api('set_page_icon', { ...parameters, expected_version: 2, icon: { type: 'emoji', text: '📚' }, backup: false });
  assert.equal((await api('get_page', { page_id: 'personal' })).icon.text, '📚');
  await api('set_page_icon', { ...parameters, expected_version: 3, icon: null, backup: false });
  assert.deepEqual(data.nodes.personal, before);
  assert.equal(backups.length, 1);
});

test('icons validate types, sizes and SVG image isolation before any backup', async () => {
  const { api, backups, setEditing } = fixture();
  const parameters = { page_id: 'personal', expected_version: 1 };
  await assert.rejects(api('set_page_icon', { ...parameters, icon: { type: 'builtin', name: 'missing' } }), /图标无效/);
  await assert.rejects(api('set_page_icon', { ...parameters, icon: { type: 'emoji', text: 'a'.repeat(17) } }), /图标无效/);
  setEditing('personal');
  await assert.rejects(api('set_page_icon', { ...parameters, icon: null }), /正在编辑/);
  setEditing(null);
  assert.equal(backups.length, 0);
  assert.throws(() => imageIconFromBytes(new Uint8Array(MAX_ICON_BYTES + 1)), /512 KB/);
  assert.throws(() => imageIconFromBytes(new TextEncoder().encode('<html>bad</html>')), /仅支持/);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="window.bad=true"><path d="M0 0h12v12z"/></svg>';
  const icon = imageIconFromBytes(new TextEncoder().encode(svg));
  validatePageIcon(icon);
  const rendered = renderIcon(icon);
  assert.match(rendered, /^<img /);
  assert.ok(!rendered.includes('<svg'));
  assert.throws(() => validatePageIcon({ ...icon, data_url: icon.data_url.replace('svg+xml', 'png') }), /类型与内容/);
  assert.ok(!renderIcon({ type: 'emoji', text: '<b>' }).includes('<b>'));
  await api('import_page_icon', { ...parameters, icon });
  assert.deepEqual((await api('get_page', { page_id: 'personal' })).icon, icon);
});

test('directory order is atomic, versioned and returned in current display order', async () => {
  const { api, data, backups } = fixture();
  const before = structuredClone(data.nodes);
  const parameters = await orderRequest(api, 'personal');
  const preview = await api('reorder_pages', { ...parameters, dry_run: true });
  assert.deepEqual(preview.pages.map(page => page.id), parameters.pages.map(page => page.page_id));
  assert.deepEqual(data.nodes, before);
  assert.equal(backups.length, 0);
  await api('reorder_pages', parameters);
  const read = await api('get_page', { page_id: 'personal' });
  const listed = await api('search_pages', { parent_id: 'personal', limit: 100 });
  const expected = parameters.pages.map(page => page.page_id);
  assert.deepEqual(read.children.map(page => page.id), expected);
  assert.deepEqual(listed.pages.map(page => page.id), expected);
  for (const identifier of expected) {
    const { sortOrder, ...unchanged } = data.nodes[identifier];
    assert.deepEqual(unchanged, before[identifier]);
  }
  const sameOrder = read.children.map(page => ({ page_id: page.id, expected_version: page.version }));
  const noop = await api('reorder_pages', { parent_id: 'personal', pages: sameOrder });
  assert.ok(noop.pages.every(page => !page.changed));
  assert.equal(backups.length, 1);
  await assert.rejects(api('reorder_pages', parameters), /版本/);
});

test('directory order rejects omitted, duplicate, cross-parent and edited pages without mutation', async () => {
  const { api, data, backups, setEditing } = fixture();
  const parameters = await orderRequest(api, 'personal');
  const original = structuredClone(data);
  await assert.rejects(api('reorder_pages', { ...parameters, pages: parameters.pages.slice(1) }), /全部/);
  await assert.rejects(api('reorder_pages', { ...parameters, pages: [...parameters.pages, parameters.pages[0]] }), /重复/);
  await assert.rejects(api('reorder_pages', { ...parameters, parent_id: 'method' }), /全部/);
  await assert.rejects(api('reorder_pages', { ...parameters, parent_id: 'c002371' }), /不是可排序/);
  setEditing(parameters.pages[0].page_id);
  await assert.rejects(api('reorder_pages', parameters), /正在编辑/);
  assert.deepEqual(data, original);
  assert.equal(backups.length, 0);
});

test('root ordering excludes company entry and root terms and survives serialization', async () => {
  const { api, data } = fixture();
  data.nodes.order_a.parent = null;
  data.nodes.order_a.props.term_entry = '1';
  const parameters = await orderRequest(api, null);
  assert.ok(!parameters.pages.some(page => ['companies', 'order_a'].includes(page.page_id)));
  await api('reorder_pages', { ...parameters, backup: false });
  const listed = await api('search_pages', { parent_id: null, limit: 100 });
  assert.deepEqual(listed.pages.filter(page => page.reorderable).map(page => page.id), parameters.pages.map(page => page.page_id));
  validateSnapshot(JSON.parse(JSON.stringify(data)));
  assert.equal(data.nodes.companies.sortOrder, undefined);
  assert.equal(data.nodes.order_a.sortOrder, undefined);
});

test('a sibling inserted during backup prevents applying an outdated complete order', async () => {
  const harness = fixture();
  const parameters = await orderRequest(harness.api, 'personal');
  harness.duringBackup(() => {
    harness.data.nodes.new_sibling = { ...harness.data.nodes.order_a, id: 'new_sibling' };
  });
  await assert.rejects(harness.api('reorder_pages', parameters), /全部/);
  assert.equal(harness.data.nodes.order_a.sortOrder, undefined);
});


test('directory pagination preserves display order without losing root entries', async () => {
  const { api } = fixture();
  const all = await api('search_pages', { parent_id: null, limit: 100 });
  const identifiers = [];
  let offset = 0;
  while (offset !== null) {
    const chunk = await api('search_pages', { parent_id: null, limit: 3, offset });
    identifiers.push(...chunk.pages.map(page => page.id));
    offset = chunk.next_offset;
  }
  assert.deepEqual(identifiers, all.pages.map(page => page.id));
  await assert.rejects(api('search_pages', { offset: -1 }), /offset/);
});

test('回收和恢复默认预览，按版本提交，保留正文、身份和历史', async () => {
  const { api, data, backups, setEditing } = fixture();
  const page = data.nodes.order_a;
  const request = { page_id: page.id, expected_version: 1 };
  const write = { ...request, dry_run: false };
  const preview = await api('trash_page', request);
  assert.equal(preview.dry_run, true);
  assert.ok(preview.pages[0].can_apply);
  assert.equal(backups.length, 0);
  assert.equal((await api('list_trash', { query: page.id })).total, 0);
  setEditing(page.id);
  await assert.rejects(api('trash_page', write), /编辑/);
  setEditing(null);
  await assert.rejects(api('trash_page', { ...write, page_id: 'personal' }), /内置/);
  await assert.rejects(api('trash_page', { ...write, expected_version: 0 }), /版本/);
  const result = await api('trash_page', write);
  assert.equal(result.pages[0].version, 2);
  assert.equal(backups.length, 1);
  await assert.rejects(api('get_page', request), /回收/);
  assert.equal((await api('search_pages', { query: page.id })).total, 0);
  await assert.rejects(api('restore_page', write), /版本/);
  const trash = await api('list_trash', { query: page.id });
  assert.equal(trash.pages[0].version, 2);
  assert.equal(trash.pages[0].parent_id, 'personal');
  const restore = { ...request, expected_version: trash.pages[0].version };
  assert.ok((await api('restore_page', restore)).dry_run);
  assert.equal(data.nodes.order_a.deleted, true);
  await api('restore_page', { ...restore, dry_run: false, backup: false });
  assert.deepEqual(data.nodes.order_a, { ...page, deleted: false });
  assert.equal((await api('get_page', request)).version, 3);
  assert.equal(backups.length, 1);
});

test('拦截子页面、别名、小节、简释和关联引用，备份后重新核对', async () => {
  const { api, data, duringBackup } = fixture();
  const { order_a: target, order_b: source, order_c: child } = data.nodes;
  const args = { page_id: target.id, expected_version: 1 };
  target.props = { term_entry: '1', term_aliases: 'QFT' };
  child.parent = target.id;
  source.body = '[[QFT#说明|显示]]';
  source.props.term_definition = '[[order_a]]';
  source.relations = [target.id];
  const preview = (await api('trash_page', args)).pages[0];
  assert.equal(preview.can_apply, false);
  assert.equal(preview.blocker_count, 2);
  assert.match(preview.blockers[0].reason, /关联.*正文.*简释/);
  await assert.rejects(api('trash_page', { ...args, dry_run: false }), /无法操作/);
  child.parent = 'personal';
  source.body = '`[[QFT]]`';
  source.props.term_definition = '';
  source.relations = [];
  assert.ok((await api('trash_page', args)).pages[0].can_apply);
  duringBackup(() => { source.body = '新增 [[order_a]]'; });
  await assert.rejects(api('trash_page', { ...args, dry_run: false }), /正文引用/);
  assert.ok(!target.deleted);
});

test('回收站分页，恢复父页不连带恢复子页', async () => {
  const { data, api } = fixture();
  data.nodes.order_a.deleted = true;
  data.nodes.order_b.deleted = true;
  data.nodes.order_b.parent = 'order_a';
  const args = { query: 'order_', limit: 1 };
  const first = await api('list_trash', args);
  assert.equal(first.total, 2);
  assert.equal(first.next_offset, 1);
  assert.equal((await api('list_trash', { ...args, offset: 1 })).pages[0].id, 'order_b');
  await assert.rejects(api('list_trash', { limit: 0 }), /limit/);
  const write = { page_id: 'order_b', expected_version: 1, dry_run: false };
  await assert.rejects(api('restore_page', write), /父页面/);
  await api('restore_page', { ...write, page_id: 'order_a' });
  assert.ok(data.nodes.order_b.deleted);
});
