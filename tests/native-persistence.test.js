import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/seed.js';
import { createNativePersistence } from '../src/storage/native-persistence.js';

const snapshot = () => ({
  format: 'zhiyan-prototype-v1',
  nodes: structuredClone(initial),
  fav: [],
  customAttrs: [],
  dark: false,
});

function nativeHarness(state = snapshot(), epoch = 7, deferHistory = false) {
  const calls = [];
  let versions = Object.fromEntries(Object.keys(state?.nodes ?? {}).map(id => [id, 1]));
  let fail = false;
  const store = createNativePersistence(async (command, payload) => {
    calls.push({ command, payload });
    if (command === 'load_workspace') {
      const loaded = structuredClone(state);
      if (deferHistory && loaded) {
        for (const page of Object.values(loaded.nodes)) {
          page.historyTotal = page.history.length;
          page.hasContentHistory = page.history.some(revision => revision.body.trim());
          page.history = [];
        }
      }
      return { epoch, state: loaded, versions: { ...versions } };
    }
    if (command === 'read_workspace') {
      return structuredClone(state.nodes[payload.query.history.id].history);
    }
    if (command === 'export_workspace') {
      return { state: structuredClone(state), epoch };
    }
    if (fail) {
      throw new Error('模拟写入失败');
    }
    assert.equal(payload?.expectedEpoch ?? epoch, epoch);
    if (command === 'commit_workspace') {
      const patch = payload.patch;
      const changed = Object.fromEntries(Object.entries(patch.nodes).map(([identifier, node]) => [
        identifier,
        { ...node, history: patch.historyPrepend.includes(identifier)
          ? [...node.history, ...state.nodes[identifier].history] : node.history },
      ]));
      const nodes = { ...state?.nodes, ...changed };
      for (const identifier of patch.removed) {
        delete nodes[identifier];
        delete versions[identifier];
      }
      const changedVersions = {};
      for (const identifier of Object.keys(patch.nodes)) {
        assert.equal(patch.expectedVersions[identifier], versions[identifier] ?? 0);
        changedVersions[identifier] = (versions[identifier] ?? 0) + 1;
      }
      versions = { ...versions, ...changedVersions };
      state = { ...patch.settings, format: 'zhiyan-prototype-v1', nodes };
      epoch += 1;
      return { epoch, versions: changedVersions };
    }
    if (command === 'backup_workspace') {
      return '/test/manual.sqlite';
    }
    if (command === 'restore_workspace' || command === 'restore_database_backup') {
      state = structuredClone(payload.snapshot);
      versions = Object.fromEntries(Object.keys(state.nodes).map(id => [id, epoch + 1]));
      epoch += 1;
      return { epoch, backupPath: '/test/recovery/before-restore.sqlite' };
    }
    throw new Error(`未知命令 ${command}`);
  });
  return { store, calls, setFailure(value) { fail = value; } };
}

test('queued writes clone data and send only changed pages with committed versions', async () => {
  const { store, calls } = nativeHarness();
  await store.load();
  const data = snapshot();
  data.nodes.equipment.body = '第一次修改';
  const first = store.save(data);
  data.nodes.equipment.body = '第二次修改';
  const second = store.save(data);
  await Promise.all([first, second]);
  const commits = calls.filter(call => call.command === 'commit_workspace');
  assert.deepEqual(Object.keys(commits[0].payload.patch.nodes), ['equipment']);
  assert.equal(commits[0].payload.patch.nodes.equipment.body, '第一次修改');
  assert.equal(commits[1].payload.patch.nodes.equipment.body, '第二次修改');
  assert.deepEqual(commits.map(call => call.payload.expectedEpoch), [7, 8]);
  assert.deepEqual(commits.map(call => call.payload.patch.expectedVersions), [{ equipment: 1 }, { equipment: 2 }]);
});

test('failed writes retain the committed baseline for an explicit retry', async () => {
  const harness = nativeHarness();
  await harness.store.load();
  const data = snapshot();
  data.nodes.equipment.body = '失败后重试';
  harness.setFailure(true);
  await assert.rejects(harness.store.save(data), /写入失败/);
  harness.setFailure(false);
  await harness.store.save(data);
  const commits = harness.calls.filter(call => call.command === 'commit_workspace');
  assert.deepEqual(commits[0].payload, commits[1].payload);
});

test('settings saves do not send pages and initial creation sends all pages', async () => {
  const loaded = nativeHarness();
  await loaded.store.load();
  const data = snapshot();
  data.dark = true;
  await loaded.store.save(data);
  assert.deepEqual(loaded.calls.at(-1).payload.patch.nodes, {});
  const empty = nativeHarness(null, 0);
  await empty.store.load();
  await empty.store.save(data);
  assert.equal(Object.keys(empty.calls.at(-1).payload.patch.nodes).length, Object.keys(initial).length);
});

test('restore and backup share the save queue and refresh the restored version baseline', async () => {
  const { store, calls } = nativeHarness(null, 0);
  await store.load();
  const save = store.save(snapshot());
  const restore = store.restore(snapshot(), 'selected-backup-token');
  const backup = store.backup();
  await save;
  assert.equal((await restore).backupPath, '/test/recovery/before-restore.sqlite');
  assert.equal(await backup, '/test/manual.sqlite');
  const data = snapshot();
  data.nodes.equipment.body = '恢复后修改';
  await store.save(data);
  assert.deepEqual(calls.map(call => call.command), [
    'load_workspace', 'commit_workspace', 'restore_database_backup',
    'load_workspace', 'backup_workspace', 'commit_workspace',
  ]);
  assert.equal(calls.at(-1).payload.expectedEpoch, 2);
});

test('native load failure is surfaced without creating a replacement workspace', async () => {
  const commands = [];
  const store = createNativePersistence(async command => {
    commands.push(command);
    throw new Error('数据库损坏');
  });
  await assert.rejects(store.load(), /数据库损坏/);
  assert.deepEqual(commands, ['load_workspace']);
});

test('SQLite field order and absent deletion flags do not turn a settings change into a full patch', async () => {
  const data = snapshot();
  const sqliteState = structuredClone(data);
  for (const [identifier, node] of Object.entries(sqliteState.nodes)) {
    sqliteState.nodes[identifier] = {
      ...Object.fromEntries(Object.entries(node).reverse()),
      deleted: false,
    };
  }
  const { store, calls } = nativeHarness(sqliteState);
  await store.load();
  data.dark = true;
  await store.save(data);
  assert.deepEqual(calls.at(-1).payload.patch.nodes, {});
});


test('pinning shortcuts commits only settings and preserves research pages', async () => {
  const { store, calls } = nativeHarness();
  const data = await store.load();
  data.shortcuts = ['favorites','recent','equipment'];
  await store.save(data);
  const commit = calls.find(call => call.command === 'commit_workspace').payload.patch;
  assert.deepEqual(commit.nodes,{});
  assert.deepEqual(commit.removed,[]);
  assert.deepEqual(commit.settings.shortcuts,data.shortcuts);
  assert.deepEqual((await store.load()).shortcuts,data.shortcuts);
});


test('highlight color updates persist as settings without rewriting research pages', async () => {
  const { store, calls } = nativeHarness();
  const data = await store.load();
  data.highlightColor = '#ffe082';
  await store.save(data);
  const patch = calls.at(-1).payload.patch;
  assert.deepEqual(patch.nodes, {});
  assert.deepEqual(patch.removed, []);
  assert.equal(patch.settings.highlightColor, '#ffe082');
  assert.equal((await store.load()).highlightColor, '#ffe082');
});

test('deferred history appends checkpoints without losing stored revisions and exports complete data', async () => {
  const original = snapshot();
  original.nodes.equipment.history = [{
    at: '2026-11-29T00:00:00Z', reason: '旧检查点', title: '半导体设备',
    body: '最初正文', status: '待研究', props: {},
  }];
  const harness = nativeHarness(original, 7, true);
  const data = await harness.store.load();
  const page = data.nodes.equipment;
  assert.equal(page.historyTotal, 1);
  assert.deepEqual(page.history, []);
  page.history.unshift({ ...original.nodes.equipment.history[0], body: page.body, reason: '新检查点' });
  page.body = '新的正文';
  await harness.store.save(data, { nodeIds: ['equipment'] });
  assert.deepEqual(harness.calls.at(-1).payload.patch.historyPrepend, ['equipment']);
  assert.equal(harness.calls.at(-1).payload.patch.nodes.equipment.history.length, 1);
  assert.equal((await harness.store.fullSnapshot()).nodes.equipment.history.length, 2);
  page.history = await harness.store.loadHistory('equipment');
  delete page.historyTotal;
  page.history.unshift({ ...page.history[0], body: page.body, reason: '读取后检查点' });
  page.body = '再次修改';
  await harness.store.save(data, { nodeIds: ['equipment'] });
  assert.equal(harness.calls.at(-1).payload.patch.nodes.equipment.history.length, 1);
  harness.store.releaseHistory('equipment', page);
  assert.equal(page.historyTotal, 3);
  assert.deepEqual(page.history, []);
  const exported = await harness.store.fullSnapshot();
  assert.equal(exported.nodes.equipment.history.length, 3);
  assert.equal(exported.nodes.equipment.history[2].body, '最初正文');
  assert.equal(exported.nodes.equipment.historyTotal, undefined);
});

test('targeted queued saves preserve a revert and retry failed pages through a later settings save', async () => {
  const harness = nativeHarness();
  const data = await harness.store.load();
  const previous = data.nodes.equipment.body;
  data.nodes.equipment.body = '临时正文';
  const first = harness.store.save(data, { nodeIds: ['equipment'] });
  data.nodes.equipment.body = previous;
  const reverted = harness.store.save(data, { nodeIds: ['equipment'] });
  await Promise.all([first, reverted]);
  assert.equal((await harness.store.fullSnapshot()).nodes.equipment.body, previous);
  data.nodes.equipment.body = '需要重试';
  harness.setFailure(true);
  await assert.rejects(harness.store.save(data, { nodeIds: ['equipment'] }), /写入失败/);
  harness.setFailure(false);
  data.dark = !data.dark;
  await harness.store.save(data, { nodeIds: [] });
  assert.equal(harness.calls.at(-1).payload.patch.nodes.equipment.body, '需要重试');
});

test('lightweight settings do not inspect unrelated page bodies or histories', async () => {
  const harness = nativeHarness();
  const data = await harness.store.load();
  Object.defineProperty(data.nodes.equipment, 'history', {
    get() { throw new Error('不应读取页面历史'); },
  });
  data.session = { scroll: 50 };
  await harness.store.save(data, { nodeIds: [] });
  assert.deepEqual(harness.calls.at(-1).payload.patch.nodes, {});
});


test('custom icons and directory order persist as a versioned node patch', async () => {
  const { store, calls } = nativeHarness();
  const data = await store.load();
  const original = structuredClone(data.nodes.equipment);
  const icon = { type: 'emoji', text: '📚' };
  data.nodes.equipment.icon = icon;
  data.nodes.equipment.sortOrder = 2;
  await store.save(data, { nodeIds: ['equipment'] });
  const patch = calls.find(call => call.command === 'commit_workspace').payload.patch;
  assert.deepEqual(Object.keys(patch.nodes), ['equipment']);
  assert.deepEqual(patch.expectedVersions, { equipment: 1 });
  const restored = await store.load();
  assert.deepEqual(restored.nodes.equipment, { ...original, icon, sortOrder: 2, deleted: false });
  assert.equal(store.nodeVersion('equipment'), 2);
});
