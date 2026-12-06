import { termProperties } from '../workspace/terms.js';

export function parseTermImport(value) {
  if (value === undefined) {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('term 必须是词条信息对象');
  }
  if (value.aliases !== undefined && (!Array.isArray(value.aliases) || !value.aliases.every(alias => typeof alias === 'string'))) {
    throw new Error('词条 aliases 必须是字符串数组');
  }
  for (const field of ['definition', 'domain']) {
    if (value[field] !== undefined && typeof value[field] !== 'string') {
      throw new Error('词条 ' + field + ' 必须是字符串');
    }
  }
  if (value.related_ids !== undefined && (!Array.isArray(value.related_ids) || !value.related_ids.every(id => typeof id === 'string'))) {
    throw new Error('词条 related_ids 必须是页面 ID 数组');
  }
  const normalized = termProperties({
    aliases: (value.aliases || []).join('\n'),
    definition: value.definition || '',
    domain: value.domain || '',
  });
  const props = { term_entry: '1' };
  // 已有词条未提供的字段保持原值，避免补充别名时清空用户的简释。
  for (const field of ['aliases', 'definition', 'domain']) {
    if (value[field] !== undefined) {
      props['term_' + field] = normalized['term_' + field];
    }
  }
  return { props, relatedIds: [...new Set(value.related_ids || [])] };
}
