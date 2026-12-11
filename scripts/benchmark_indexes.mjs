// 使用人造正文衡量索引，不读取本机知识库。运行：node scripts/benchmark_indexes.mjs
import { performance } from 'node:perf_hooks';
import { createKnowledgeIndex } from '../src/workspace/knowledge-index.js';
import { createReferenceIndex } from '../src/workspace/search.js';
import { knowledgeReferences } from '../src/editor/markdown.js';

function fixture(count) {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => {
    const id = `page_${index}`;
    return [id, {
      id,
      title: `知识 ${index}`,
      parent: `root_${index % 100}`,
      body: '研究正文。'.repeat(100) + `\n\n[[知识 ${(index + 1) % count}]] [[别名 ${(index + 2) % count}]]`,
      props: { term_entry: '1', term_aliases: `别名 ${index}` },
      relations: [],
      tags: [],
    }];
  }));
}

function benchmark(count) {
  const nodes = fixture(count);
  const knowledge = createKnowledgeIndex(() => nodes);
  const references = createReferenceIndex(knowledgeReferences,
    reference => knowledge.resolve(reference)?.id || null, () => knowledge.resolutionVersion);
  const started = performance.now();
  references.related(nodes.page_0, knowledge.pages());
  const cold = performance.now() - started;
  const samples = [];
  for (let iteration = 0; iteration < 100; iteration += 1) {
    const started = performance.now();
    references.related(nodes.page_0, knowledge.pages());
    samples.push(performance.now() - started);
  }
  const treeStarted = performance.now();
  for (let index = 0; index < 100; index += 1) {
    knowledge.children(`root_${index}`);
  }
  return {
    pages: count,
    coldMs: Number(cold.toFixed(3)),
    hotMedianMs: Number(samples.sort((left, right) => left - right)[50].toFixed(3)),
    directory100QueriesMs: Number((performance.now() - treeStarted).toFixed(3)),
  };
}

for (const count of [3000, 17564]) {
  console.log(JSON.stringify(benchmark(count)));
}
