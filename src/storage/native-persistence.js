import { validateSnapshot } from './validation.js';

function sameValue(left, right) {
  if (left === right) {
    return true;
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }
  if (Array.isArray(left) !== Array.isArray(right)) {
    return false;
  }
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export function historyCount(node) {
  return (node.historyTotal ?? 0) + node.history.length;
}

function nodeFields(node) {
  const { history, historyTotal, hasContentHistory, ...fields } = node;
  return { ...fields, deleted: fields.deleted ?? false };
}

function sameNode(left, right) {
  if (!sameValue(nodeFields(left), nodeFields(right)) || historyCount(left) !== historyCount(right)) {
    return false;
  }
  return left.historyTotal !== undefined || right.historyTotal !== undefined
    || sameValue(left.history, right.history);
}

function copyRevision(revision) {
  const { body, ...metadata } = revision;
  return { ...structuredClone(metadata), body };
}

function copyNode(node) {
  const { body, history, ...metadata } = node;
  // 正文不可变，复用字符串；只复制会被界面原地修改的数组和属性。
  return { ...structuredClone(metadata), body, history: history.map(copyRevision) };
}

function copyWorkspace(data) {
  const { nodes, ...settings } = data;
  return {
    ...structuredClone(settings),
    nodes: Object.fromEntries(Object.entries(nodes).map(([identifier, node]) => [identifier, copyNode(node)])),
  };
}

function historyPatch(node, previous) {
  if (!previous) {
    return { entries: node.history, prepend: false };
  }
  const added = historyCount(node) - historyCount(previous);
  const deferred = node.historyTotal !== undefined || previous.historyTotal !== undefined;
  const unchangedTail = added >= 0 && sameValue(node.history.slice(added), previous.history);
  if (added >= 0 && (deferred || unchangedTail)) {
    return { entries: node.history.slice(0, added), prepend: true };
  }
  if (node.historyTotal !== undefined) {
    throw new Error('历史尚未完整读取，不能替换历史版本');
  }
  return { entries: node.history, prepend: false };
}

export function createNativePersistence(invoke) {
  let epoch = 0;
  let versions = {};
  let committed = null;
  let queue = Promise.resolve();
  let sequence = 0;
  const pendingNodes = new Map();

  function enqueue(operation) {
    const request = queue.catch(() => {}).then(operation);
    queue = request;
    return request;
  }

  async function reload() {
    const workspace = await invoke('load_workspace');
    epoch = workspace.epoch;
    versions = workspace.versions;
    pendingNodes.clear();
    committed = workspace.state === null ? null : validateSnapshot(workspace.state);
    return committed === null ? null : copyWorkspace(committed);
  }

  function capture(data, options) {
    const identifiers = options.nodeIds ?? [...new Set([
      ...Object.keys(data.nodes), ...Object.keys(committed?.nodes ?? {}),
    ])];
    const token = ++sequence;
    for (const identifier of identifiers) {
      pendingNodes.set(identifier, token);
    }
    const captured = {};
    const tokens = new Map(pendingNodes);
    for (const identifier of tokens.keys()) {
      captured[identifier] = data.nodes[identifier] ? copyNode(data.nodes[identifier]) : null;
    }
    const { nodes, format, ...settings } = data;
    return { captured, tokens, settings: structuredClone(settings) };
  }

  return {
    load: reload,
    nodeVersion(identifier) {
      return versions[identifier] ?? 0;
    },
    save(data, options = {}) {
      const { captured, tokens, settings } = capture(data, options);
      return enqueue(async () => {
        const changed = {};
        const removed = [];
        const expectedVersions = {};
        const historyPrepend = [];
        for (const [identifier, node] of Object.entries(captured)) {
          const previous = committed?.nodes[identifier];
          if (node && previous && sameNode(previous, node)) {
            continue;
          }
          if (!node && !previous) {
            continue;
          }
          expectedVersions[identifier] = versions[identifier] ?? 0;
          if (!node) {
            removed.push(identifier);
            continue;
          }
          const history = historyPatch(node, previous);
          changed[identifier] = { ...nodeFields(node), history: history.entries };
          if (history.prepend) {
            historyPrepend.push(identifier);
          }
        }
        const patch = { nodes: changed, removed, settings, expectedVersions, historyPrepend };
        const result = await invoke('commit_workspace', { patch, expectedEpoch: epoch });
        epoch = result.epoch;
        Object.assign(versions, result.versions);
        const baseline = committed?.nodes ?? {};
        for (const [identifier, node] of Object.entries(captured)) {
          if (node) {
            baseline[identifier] = node;
          } else {
            delete baseline[identifier];
            delete versions[identifier];
          }
          if (pendingNodes.get(identifier) === tokens.get(identifier)) {
            pendingNodes.delete(identifier);
          }
        }
        committed = { ...settings, format: 'zhiyan-prototype-v1', nodes: baseline };
        return epoch;
      });
    },
    readSourceHistory(identifier) {
      return enqueue(() => invoke('read_workspace', { query: { history: { id: identifier } } }));
    },
    loadHistory(identifier) {
      return enqueue(async () => {
        const baseline = committed.nodes[identifier];
        const history = historyCount(baseline)
          ? await invoke('read_workspace', { query: { history: { id: identifier } } }) : [];
        baseline.history = history;
        delete baseline.historyTotal;
        return history.map(copyRevision);
      });
    },
    releaseHistory(identifier, node) {
      if (!committed?.nodes[identifier] || node.historyTotal !== undefined || pendingNodes.has(identifier)) {
        return;
      }
      const total = node.history.length;
      node.history = [];
      node.historyTotal = total;
      committed.nodes[identifier].history = [];
      committed.nodes[identifier].historyTotal = total;
    },
    fullSnapshot() {
      return enqueue(async () => (await invoke('export_workspace')).state);
    },
    restore(data, databaseToken = null) {
      const snapshot = copyWorkspace(validateSnapshot(data));
      return enqueue(async () => {
        const command = databaseToken ? 'restore_database_backup' : 'restore_workspace';
        const result = await invoke(command, { snapshot, token: databaseToken, expectedEpoch: epoch });
        return { ...result, state: await reload() };
      });
    },
    backup() {
      return enqueue(() => invoke('backup_workspace'));
    },
    previewDatabaseBackup() {
      return invoke('preview_database_backup');
    },
  };
}
