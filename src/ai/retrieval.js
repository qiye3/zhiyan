import { createPageSearch } from '../workspace/page-search.js';
import { findToken, searchAcronyms } from '../workspace/search-query.js';
import { normalizeTerm } from '../workspace/terms.js';

const STOP_WORDS = new Set(['研究', '相关', '内容', '资料', '笔记', '文章', '帮我', '梳理', '什么', '如何', '为什么', '怎么', '是否', '这个', '那个', '一下', '解释', '请问', '可以', '以及', 'the', 'and', 'with', 'this', 'that', 'from', 'about']);

export function queryTerms(query) {
  const segments = new Intl.Segmenter('zh', { granularity: 'word' }).segment(query.toLowerCase());
  return [...new Set([...segments].filter(segment => segment.isWordLike)
    .map(segment => segment.segment).filter(term => term.length > 1 && !STOP_WORDS.has(term)))].slice(0, 20);
}

// 自然语言问题允许部分关键词命中，优先完整名称和别名，再比较覆盖度与学科。
function scoreEntry(entry, query) {
  const exact = entry.names.includes(query.phrase);
  let coverage = 0;
  let score = 0;
  let position = -1;
  let definitionMatch = false;
  for (const term of query.terms) {
    const inName = entry.names.some(name => findToken(name, term, query.acronyms) >= 0);
    const offset = findToken(entry.body, term, query.acronyms);
    const inDefinition = findToken(entry.definition, term, query.acronyms) >= 0;
    if (!inName && offset < 0 && !inDefinition) {
      continue;
    }
    coverage += 1;
    if (entry.names.includes(term)) {
      score += 12;
    } else if (inName) {
      score += 8;
    }
    if (inDefinition) {
      definitionMatch = true;
      score += 2;
    }
    if (offset >= 0) {
      score += 2;
      if (position < 0) {
        position = offset;
      }
    }
  }
  if (!exact && !coverage) {
    return null;
  }
  const useDefinition = position < 0 && (definitionMatch || !entry.body.trim());
  return { exact, coverage, score, position: Math.max(0, position), useDefinition };
}

const collator = new Intl.Collator('zh');

export function retrievePages(pages, prompt, excluded = [], limit = 6, options = {}) {
  const query = {
    phrase: normalizeTerm(prompt),
    terms: queryTerms(prompt),
    acronyms: searchAcronyms(prompt),
  };
  if (!query.phrase) {
    return [];
  }
  const index = options.index || createPageSearch();
  const domains = options.root && index.domainsFor(pages);
  const omitted = new Set(excluded);
  const ranked = [];
  for (const page of pages) {
    if (page.deleted || omitted.has(page.id)) {
      continue;
    }
    const entry = index.read(page);
    if (!entry.body.trim() && !entry.definition.trim()) {
      continue;
    }
    const match = scoreEntry(entry, query);
    if (match) {
      const local = Boolean(options.root && index.belongsTo(page, options.root, options.getModule, domains));
      ranked.push({ page, local, ...match });
    }
  }
  ranked.sort((left, right) => Number(right.exact) - Number(left.exact)
    || right.coverage - left.coverage
    || right.score - left.score
    || Number(right.local) - Number(left.local)
    || collator.compare(left.page.title, right.page.title));
  return ranked.slice(0, limit).map(({ page, score, position, useDefinition }) => {
    const body = useDefinition ? page.props.term_definition : page.body;
    const from = Math.max(0, Math.min(position - 350, body.length - 2800));
    const text = body.slice(from, from + 2800);
    return { id: page.id, title: page.title, score, position, from, text, useDefinition };
  });
}
