const collator = new Intl.Collator('zh-CN');

function domainPaths(value) {
  return value.split(/[;；、\n]+/).map(path => path.split('/').map(part => part.trim())
    .filter(Boolean).join(' / ')).filter(Boolean);
}

function includeDomainPath(path, membership, children, knownPaths) {
  let parent = '';
  for (const part of path.split(' / ')) {
    const current = parent ? parent + ' / ' + part : part;
    if (!children.has(parent)) {
      children.set(parent, new Map());
    }
    children.get(parent).set(current, { value: current, label: part });
    knownPaths.add(current);
    membership.add(current);
    parent = current;
  }
}

export function createDictionaryDomains(values) {
  const uniqueValues = [...new Set(values)];
  const pathsByValue = new Map(uniqueValues.map(value => [value, domainPaths(value)]));
  const qualifiedNames = new Map();
  for (const paths of pathsByValue.values()) {
    for (const path of paths) {
      if (!path.includes(' / ')) {
        continue;
      }
      const name = path.split(' / ').at(-1);
      if (!qualifiedNames.has(name)) {
        qualifiedNames.set(name, new Set());
      }
      qualifiedNames.get(name).add(path);
    }
  }
  const memberships = new Map();
  const children = new Map();
  const knownPaths = new Set();
  for (const [value, paths] of pathsByValue) {
    const membership = new Set();
    for (const original of paths) {
      // 只有唯一对应的完整路径才合并裸名称，不猜测跨学科重名领域。
      const qualified = qualifiedNames.get(original);
      const path = qualified?.size === 1 ? qualified.values().next().value : original;
      includeDomainPath(path, membership, children, knownPaths);
    }
    memberships.set(value, membership);
  }
  const choices = new Map([...children].map(([parent, entries]) => [parent,
    [...entries.values()].sort((left, right) => collator.compare(left.label, right.label)),
  ]));
  return {
    choices: parent => choices.get(parent) || [],
    has: path => !path || knownPaths.has(path),
    contains: (value, path) => !path || memberships.get(value)?.has(path) === true,
  };
}
