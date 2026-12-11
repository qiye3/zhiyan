import { pinyin } from 'pinyin-pro';
import { normalizeTerm, termAliases } from './terms.js';

export const dictionaryLetters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0–9', '#'];
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const cachedEntries = new WeakMap();

function indexKey(label) {
  const normalized = normalizeTerm(label);
  const spelling = pinyin(normalized, { toneType: 'none', type: 'array' }).join('');
  return spelling.replace(/ü/g, 'v').normalize('NFD').replace(/\p{M}/gu, '');
}

function indexLetter(key) {
  const initial = key.slice(0, 1).toUpperCase();
  if (/^[A-Z]$/.test(initial)) {
    return initial;
  }
  return /^[0-9]$/.test(initial) ? '0–9' : '#';
}

function termEntries(page) {
  const cached = cachedEntries.get(page);
  if (cached && cached.title === page.title && cached.aliases === page.props.term_aliases) {
    return cached.entries;
  }
  const entriesByLetter = new Map();
  // 正名优先；同一词条的多个同首字母别名只保留一个入口。
  for (const label of [page.title, ...termAliases(page)]) {
    const key = indexKey(label);
    const letter = indexLetter(key);
    if (!entriesByLetter.has(letter)) {
      entriesByLetter.set(letter, { page, label, key, letter, isAlias: label !== page.title });
    }
  }
  const entries = [...entriesByLetter.values()];
  cachedEntries.set(page, { title: page.title, aliases: page.props.term_aliases, entries });
  return entries;
}

/** 首屏呈现后按约 6ms 一批计算拼音，进入词典时直接复用。 */
export function prepareDictionaryEntries(getPages, ready) {
  let pages = null;
  let position = 0;
  let timer = null;
  function advance() {
    pages ||= getPages();
    const started = performance.now();
    while (position < pages.length && performance.now() - started < 6) {
      termEntries(pages[position]);
      position += 1;
    }
    if (position < pages.length) {
      timer = setTimeout(advance, 16);
    } else {
      pages = null;
      timer = null;
      ready();
    }
  }
  timer = setTimeout(advance, 250);
  return () => {
    clearTimeout(timer);
    pages = null;
  };
}

export function dictionaryGroups(pages) {
  const groups = new Map(dictionaryLetters.map(letter => [letter, []]));
  for (const page of pages) {
    for (const entry of termEntries(page)) {
      groups.get(entry.letter).push(entry);
    }
  }
  return [...groups].filter(([, entries]) => entries.length).map(([letter, entries]) => ({
    letter,
    entries: entries.sort((left, right) => collator.compare(left.key, right.key)
      || collator.compare(left.page.title, right.page.title) || left.page.id.localeCompare(right.page.id)),
  }));
}
