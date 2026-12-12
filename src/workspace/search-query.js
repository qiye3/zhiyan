/** 空格分隔的关键词采用 AND 匹配；同一词重复输入不增加条件。 */
export function searchTokens(query) {
  return [...new Set(query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean))];
}

export function matchesSearchQuery(text, query) {
  const normalized = text.toLocaleLowerCase();
  return searchTokens(query).every(token => normalized.includes(token));
}

// 仅全大写缩写要求英文边界，保留小写前缀搜索和紧邻中文的缩写。
export function searchAcronyms(query) {
  return new Set(query.match(/[A-Za-z]+/g)?.filter(token => /^[A-Z]{2,6}$/.test(token))
    .map(token => token.toLowerCase()));
}

export function isSearchBoundary(text, start, length) {
  return !/[a-zA-Z]/.test(text.charAt(start - 1) + text.charAt(start + length));
}

export function findToken(text, token, acronyms) {
  let offset = text.indexOf(token);
  while (offset >= 0 && acronyms.has(token) && !isSearchBoundary(text, offset, token.length)) {
    offset = text.indexOf(token, offset + 1);
  }
  return offset;
}

/** 先匹配长词，避免重叠关键词生成嵌套的高亮标签。 */
export function searchMatchRanges(text, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) {
    return [];
  }
  const acronyms = searchAcronyms(query);
  const phrases = acronyms.size ? tokens : [...new Set([query.trim(), ...tokens])];
  const alternatives = phrases.sort((left, right) => right.length - left.length);
  const pattern = alternatives.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return [...text.matchAll(new RegExp(pattern, 'giu'))].filter(match =>
    !acronyms.has(match[0].toLowerCase()) || isSearchBoundary(text, match.index, match[0].length)
  ).map(match => ({
    from: match.index,
    to: match.index + match[0].length,
  }));
}
