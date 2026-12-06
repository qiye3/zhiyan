// @ts-check
import { belongsToIndustry } from './companies.js';
/** @typedef {{title: string, description: string, links: string[]}} ChainStage */
/** @typedef {{id: string, type: string, title: string, parent?: string, industry?: string, deleted?: boolean, valueChain?: ChainStage[]}} ChainNode */

/** @param {ChainNode} node @param {Record<string, ChainNode>} nodes @returns {ChainStage[]} */
export function valueChainFor(node, nodes) {
  if (node.valueChain !== undefined) {
    return structuredClone(node.valueChain);
  }
  if (node.id === 'equipment') {
    const companies = Object.values(nodes).filter(candidate =>
      candidate.type === 'company' && belongsToIndustry(nodes,candidate.industry || '','equipment') && !candidate.deleted);
    return [
      { title:'上游零部件', description:'精密零部件、真空系统、射频电源等', links:[] },
      { title:'中游设备制造', description:'刻蚀、沉积、清洗及抛光等设备', links:companies.map(company => company.id) },
      { title:'下游应用', description:'晶圆制造、封装测试', links:['wafer','packaging'].filter(id => nodes[id]) },
    ];
  }
  if (['semiconductor','chain_0'].includes(node.id)) {
    return [
      { title:'设备与材料', description:'制造设备和工艺材料', links:['equipment','materials'] },
      { title:'芯片设计与制造', description:'芯片产品设计、晶圆代工', links:['ic_design','wafer'] },
      { title:'封装测试', description:'封装、测试与系统集成', links:['packaging'] },
      { title:'终端应用', description:'消费电子、汽车电子、人工智能', links:[] },
    ].map(stage => ({...stage, links:stage.links.filter(id => nodes[id])}));
  }
  return [];
}

/** @param {unknown} value @param {Record<string, unknown>} nodes */
export function validateValueChain(value, nodes) {
  if (!Array.isArray(value)) {
    throw new Error('产业链结构无效');
  }
  for (const stage of value) {
    if (!stage || typeof stage !== 'object' || typeof stage.title !== 'string' || !stage.title.trim()
      || typeof stage.description !== 'string' || !Array.isArray(stage.links)) {
      throw new Error('产业链环节需要名称、说明和关联条目');
    }
    if (new Set(stage.links).size !== stage.links.length
      || !stage.links.every((/** @type {unknown} */ id) => typeof id === 'string' && Object.hasOwn(nodes,id))) {
      throw new Error('产业链关联条目无效');
    }
  }
}
