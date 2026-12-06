import { isTerm } from './terms.js';

export function localDay(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function knowledgeExcerpt(page, limit = 150, resolveTitle = reference => reference) {
  const source = page.props?.term_definition || page.body;
  return source.replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match,reference,label) => label || resolveTitle(reference))
    .replace(/[#*>`_=|~]/g, '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

export function validateDailyDiscovery(discovery) {
  if (discovery === undefined || discovery === null) {
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(discovery.date) || !Array.isArray(discovery.articles)
      || discovery.articles.some(id => typeof id !== 'string')
      || !(discovery.term === null || typeof discovery.term === 'string')) {
    throw new Error('每日推荐数据无效');
  }
}

function shuffled(pages, random) {
  const result = [...pages];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function choosePages(pages, count, recent, previous, groupFor, random) {
  const previousIds = new Set(previous);
  const recentIds = new Set(recent);
  const candidates = shuffled(pages, random).sort((left, right) => {
    const priority = page => Number(previousIds.has(page.id)) * 2 + Number(recentIds.has(page.id));
    return priority(left) - priority(right);
  });
  const chosen = [];
  const groups = new Set();
  for (const page of candidates) {
    if (!groups.has(groupFor(page.id)) && chosen.length < count) {
      chosen.push(page);
      groups.add(groupFor(page.id));
    }
  }
  for (const page of candidates) {
    if (chosen.length < count && !chosen.includes(page)) {
      chosen.push(page);
    }
  }
  return chosen.map(page => page.id);
}

/** 推荐按本地日期缓存；只有换日、手动换一批或候选失效时重新抽取。 */
export function dailyDiscovery(nodes, saved, { date = localDay(), recent = [], groupFor, refresh = false, random = Math.random }) {
  const candidates = Object.values(nodes).filter(page => !page.deleted && (page.body.trim() || page.props?.term_definition?.trim()));
  const articleCandidates = candidates.filter(page => !isTerm(page));
  const termCandidates = candidates.filter(isTerm);
  // 有足够内容时，优先推荐完整研究和释义，避免测试短句占用每日入口。
  const substantialArticles = articleCandidates.filter(page => page.body.trim().length >= 80);
  const substantialTerms = termCandidates.filter(page => (page.props.term_definition || '').trim().length >= 8);
  const articles = substantialArticles.length >= Math.min(3,articleCandidates.length) ? substantialArticles : articleCandidates;
  const terms = substantialTerms.length ? substantialTerms : termCandidates;
  const validArticle = id => articles.some(page => page.id === id);
  const validTerm = !terms.length ? saved?.term === null : terms.some(page => page.id === saved?.term);
  if (!refresh && saved?.date === date && saved.articles.length === Math.min(3, articles.length)
      && saved.articles.every(validArticle) && validTerm) {
    return saved;
  }
  const previous = [...(saved?.articles || []), saved?.term].filter(Boolean);
  const selectedArticles = choosePages(articles, 3, recent, previous, groupFor, random);
  const selectedTerms = choosePages(terms, 1, recent, previous, groupFor, random);
  return { date, articles: selectedArticles, term: selectedTerms[0] || null };
}
