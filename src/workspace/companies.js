// @ts-check
/** @typedef {{id: string, type: string, title: string, parent?: string, industry?: string, deleted?: boolean, code?: string, status?: string, props?: Record<string, string>}} CompanyNode */

/** @param {Record<string, CompanyNode>} nodes @param {string} id @param {string} ancestor */
export function belongsToIndustry(nodes, id, ancestor) {
  let current = id;
  while (nodes[current]) {
    if (current === ancestor) {
      return true;
    }
    current = nodes[current].parent || '';
  }
  return false;
}

/** @param {Record<string, CompanyNode>} nodes */
export function industryCounts(nodes) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const company of Object.values(nodes)) {
    if (company.type !== 'company' || company.deleted) {
      continue;
    }
    let industry = company.industry || '';
    while (nodes[industry]?.type === 'industry') {
      counts.set(industry, (counts.get(industry) || 0) + 1);
      industry = nodes[industry].parent || '';
    }
  }
  return counts;
}

/** @param {Record<string, CompanyNode>} nodes @param {string} context @param {{q: string, industry: string, status: string}} filter */
export function matchingCompanies(nodes, context, filter) {
  const query = filter.q.toLowerCase().trim();
  return Object.values(nodes).filter(company => {
    if (company.type !== 'company' || company.deleted) {
      return false;
    }
    const industry = company.industry || '';
    const inContext = context === 'all' || context === 'companies' || belongsToIndustry(nodes, industry, context);
    const inIndustry = filter.industry === 'all' || belongsToIndustry(nodes, industry, filter.industry);
    const matchesQuery = !query || [company.code, company.title, company.props?.products].join(' ').toLowerCase().includes(query);
    return inContext && inIndustry && matchesQuery && (filter.status === 'all' || company.status === filter.status);
  }).sort((left, right) => left.title.localeCompare(right.title, 'zh-CN'));
}
