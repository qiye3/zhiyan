// @ts-check
/** @typedef {{id: string, title: string, type: string, parent?: string | null, deleted?: boolean}} ResearchNode */

// 八大类是研究导航分组；不改写既有行业节点的父级或公司行业归属。
export const researchGroups = [
  { id:'group_resources', title:'上游资源与原材料', industries:['煤炭','石油石化','有色金属','钢铁','基础化工'] },
  { id:'group_technology', title:'科技与信息产业', industries:['电子','计算机','通信','传媒'] },
  { id:'group_manufacturing', title:'工业制造与高端装备', industries:['电力设备','机械设备','汽车','国防军工'] },
  { id:'group_consumption', title:'消费产业', industries:['农林牧渔','食品饮料','家用电器','纺织服饰','轻工制造','商贸零售','社会服务','美容护理'] },
  { id:'group_health', title:'医药与健康', industries:['医药生物'] },
  { id:'group_finance', title:'金融与房地产', industries:['银行','非银金融','房地产'] },
  { id:'group_infrastructure', title:'基础设施与公共服务', industries:['公用事业','交通运输','建筑装饰','建筑材料','环保'] },
  { id:'group_comprehensive', title:'综合产业', industries:['综合'] },
];

const canonicalTitles = {
  ind_0:'农林牧渔', ind_1:'基础化工', ind_2:'钢铁', metals:'有色金属', electronics:'电子',
  ind_5:'家用电器', food:'食品饮料', ind_7:'纺织服饰', ind_8:'轻工制造', medicine:'医药生物',
  utilities:'公用事业', ind_11:'交通运输', ind_12:'房地产', ind_13:'商贸零售', ind_14:'社会服务',
  ind_15:'综合', ind_16:'建筑材料', ind_17:'建筑装饰', power:'电力设备', machinery:'机械设备',
  ind_20:'国防军工', computing:'计算机', ind_22:'传媒', communication:'通信', banking:'银行',
  ind_25:'非银金融', auto:'汽车', coal:'煤炭', oil:'石油石化', ind_29:'环保', ind_30:'美容护理',
};

/** @param {string} id */
export function researchGroup(id) {
  return researchGroups.find(group => group.id === id);
}

/** @param {string} id @param {Record<string, ResearchNode>} nodes */
export function groupForIndustry(id, nodes) {
  let industry = nodes[id];
  while (industry && nodes[industry.parent || '']?.type === 'industry') {
    industry = nodes[industry.parent || ''];
  }
  if (!industry || industry.type !== 'industry') {
    return undefined;
  }
  const title = canonicalTitles[/** @type {keyof typeof canonicalTitles} */ (industry.id)] || industry.title;
  return researchGroups.find(group => group.industries.includes(title));
}

/** @param {string} groupId @param {Record<string, ResearchNode>} nodes */
export function industriesInGroup(groupId, nodes) {
  const group = researchGroup(groupId);
  if (!group) {
    throw new Error('未知研究分组：'+groupId);
  }
  return Object.values(nodes).filter(node =>
    node.type === 'industry' && node.parent === 'industry' && !node.deleted && groupForIndustry(node.id,nodes)?.id === groupId
  ).sort((left,right) => {
    const leftTitle = canonicalTitles[/** @type {keyof typeof canonicalTitles} */ (left.id)] || left.title;
    const rightTitle = canonicalTitles[/** @type {keyof typeof canonicalTitles} */ (right.id)] || right.title;
    return group.industries.indexOf(leftTitle)-group.industries.indexOf(rightTitle);
  });
}

/** @param {string} id @param {Record<string, ResearchNode>} nodes */
export function validCompanyFolder(id, nodes) {
  return id === 'root' || !!researchGroup(id) || (nodes[id]?.type === 'industry' && !nodes[id].deleted);
}

/** @param {string} id @param {Record<string, ResearchNode>} nodes */
export function companyFolderPath(id, nodes) {
  const path = [{id:'root',title:'公司'}];
  const group = researchGroup(id) || groupForIndustry(id,nodes);
  if (group) {
    path.push({id:group.id,title:group.title});
  }
  if (researchGroup(id) || id === 'root') {
    return path;
  }
  const industries = [];
  let industry = nodes[id];
  while (industry?.type === 'industry') {
    industries.unshift({id:industry.id,title:industry.title});
    industry = nodes[industry.parent || ''];
  }
  return [...path,...industries];
}
