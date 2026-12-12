// 用独立 Node 进程测量核心逻辑，排除窗口渲染、IPC 和磁盘写入。
import { initial } from '../src/seed.js';
import { createKnowledgeIndex } from '../src/workspace/knowledge-index.js';
import { createDictionaryModel } from '../src/workspace/dictionary-model.js';
import { createPageSearch } from '../src/workspace/page-search.js';
import { searchKnowledgePages, readKnowledgePage, planMarkdownImports } from '../src/api/knowledge-api.js';
import { scanLibrary } from '../src/health/scanner.js';
import { renderMarkdown } from '../src/editor/markdown.js';

function sample(count) {
  const nodes = { ...initial };
  const size = count - Object.keys(nodes).length;
  for (let index = 0; index < size; index++) {
    const id = 'sample_' + index;
    const topic = ['数学', '物理', '工程', '金融'][index % 4];
    const title = topic + '研究 ' + (index * 7919 % size);
    const term = index % 8 !== 0;
    const props = term ? {
      term_entry: '1', term_definition: title + '的定义', term_aliases: 'alias' + index, term_domain: topic,
    } : {};
    const body = title + '\n\n' + '研究样本数据与计算方法。'.repeat(32) + (term ? '\n\n- 来源：[[sample_' + (index - index % 8) + ']]' : '');
    nodes[id] = { id, title, body, type: 'article', parent: term ? null : 'personal',
      status: '初步研究', tags: [], relations: [], props, history: [] };
  }
  return nodes;
}

export async function measure(nodes, query = '研究') {
  const index = createKnowledgeIndex(() => nodes);
  const search = createPageSearch(() => nodes);
  const dictionary = createDictionaryModel(() => nodes);
  const times = {};
  function time(label, operation, runs = 1) {
    const samples = [];
    let result;
    for (let run = 0; run < runs; run++) {
      const start = performance.now();
      result = operation();
      samples.push(performance.now() - start);
    }
    samples.sort((left, right) => left - right);
    times[label] = +samples[Math.floor(runs / 2)].toFixed(2);
    return result;
  }
  const pages = time('index', () => index.pages());
  const snapshot = { nodes, format: 'zhiyan-prototype-v1', fav: [], customAttrs: [], dark: false };
  const target = pages.at(-1);
  const first = () => search.first ? search.first(pages, query, {}, 30) : search.search(pages, query).slice(0, 30);
  time('firstSearch', first);
  time('hotSearch', first, 5);
  time('dictionary', () => dictionary.search(''));
  let counter = 0;
  time('dictionaryQuery', () => dictionary.search(query + ' ' + counter++), 5);
  time('directory', () => index.children('personal'));
  time('mcpSearch', () => searchKnowledgePages(snapshot, { query }, () => 1), 3);
  time('mcpRead', () => readKnowledgePage(snapshot, target.id, () => 1, index), 5);
  if (nodes.sample_0) {
    const documents = Array.from({ length: 50 }, (_, index) => ({
      mode: 'append', page_id: 'sample_' + index, expected_version: 1, markdown: '参见 [[sample_0]]',
    }));
    time('plan50', () => planMarkdownImports(snapshot, documents, () => 1, null));
  }
  time('renderLong', () => renderMarkdown('## 示例\n\n计算 $x^2+y^2$。\n\n'.repeat(500)));
  let previous;
  for (const label of ['full', 'incremental']) {
    const start = performance.now();
    let last = start;
    let max = 0;
    function progress() {
      const now = performance.now();
      max = Math.max(max, now - last);
      last = now;
    }
    const report = await scanLibrary({
      pages, get: id => nodes[id], resolve: name => index.resolve(name), signal: new AbortController().signal,
      progress, previous, changed: new Set([target.id]),
    });
    progress();
    previous = report.cache;
    times[label] = Math.round(last - start);
    times[label + 'Gap'] = Math.round(max);
    times[label + 'Issues'] = report.issues.length;
  }
  console.log(JSON.stringify({ pages: pages.length, ...times, heapMiB: Math.round(process.memoryUsage().heapUsed / 1048576) }));
}

if (import.meta.main) {
  await measure(sample(Number(process.argv[2] || 50000)));
}
