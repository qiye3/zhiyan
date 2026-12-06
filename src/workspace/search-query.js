/** 空格分隔的关键词采用 AND 匹配；同一词重复输入不增加条件。 */
export function searchTokens(query) {
  return [...new Set(query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean))];
}

export function matchesSearchQuery(text, query) {
  const normalized = text.toLocaleLowerCase();
  return searchTokens(query).every(token => normalized.includes(token));
}

/** 先匹配长词，避免重叠关键词生成嵌套的高亮标签。 */
export function searchMatchRanges(text, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) {
    return [];
  }
  const alternatives = [...new Set([query.trim(), ...tokens])].sort((left, right) => right.length - left.length);
  const pattern = alternatives.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return [...text.matchAll(new RegExp(pattern, 'giu'))].map(match => ({
    from: match.index,
    to: match.index + match[0].length,
  }));
}
