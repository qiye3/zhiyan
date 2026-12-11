import { createKnowledgeIndex } from '../src/workspace/knowledge-index.js';
import { createReferenceIndex } from '../src/workspace/search.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { markdown } from '@codemirror/lang-markdown';
import { documentSections, findDocumentSection } from '../src/workspace/sections.js';
import { knowledgeLinkCompletions } from '../src/editor/knowledge-completion.js';
import { sectionReference, parseKnowledgeReference, resolveKnowledgeReference } from '../src/editor/knowledge-reference.js';
import { knowledgeReferences, renderMarkdown } from '../src/editor/markdown.js';

test('sections include descendants, stop at sibling headings and distinguish repeated titles', () => {
  const source = '# 总览\r\n\r\n前言\r\n\r\n## 参数\r\n\r\n第一处\r\n\r\n### 子项\r\n\r\n子项正文\r\n\r\n## 参数\r\n\r\n第二处\r\n\r\n# 后记\r\n\r\n后记正文';
  const headings = documentSections(source);
  assert.deepEqual(headings.map(heading => heading.section), ['总览', '参数', '子项', '参数~2', '后记']);
  const first = findDocumentSection(source, '参数');
  assert.match(source.slice(first.from, first.to), /第一处[\s\S]*子项正文/);
  assert.doesNotMatch(source.slice(first.from, first.to), /第二处|后记/);
  const second = findDocumentSection(source, '参数~2');
  assert.match(source.slice(second.from, second.to), /第二处/);
  assert.equal(findDocumentSection(source, '不存在'), null);
  const repeated = Array.from({ length: 12 }, (_, index) => `## 重复\n\n第 ${index + 1} 处`).join('\n\n');
  assert.match(repeated.slice(findDocumentSection(repeated, '重复~10').from), /^## 重复\n\n第 10 处/);
});

test('section references preserve custom labels, syntax characters, backlinks and literal exclusions', () => {
  const title = '参数 # [5%] | ~2';
  const section = sectionReference(title);
  const source = `[[page#${section}|查看参数]] [[page#总览]] \`[[ignored#标题]]\``;
  assert.equal(findDocumentSection('## ' + title + '\n\n正文', section).title, title);
  assert.deepEqual(parseKnowledgeReference('page#总览|显示文字'), {
    reference: 'page', section: '总览', label: '显示文字',
  });
  assert.deepEqual(knowledgeReferences(source), ['page#' + section, 'page#总览']);
  const html = renderMarkdown(source, reference => reference === 'page' ? { id: 'page', title: '页面' } : null);
  assert.match(html, /data-knowledge-section="参数 %23 %5B5%25%5D %7C %7E2"/);
  assert.match(html, />查看参数<\/button>/);
  assert.match(html, />页面 › 总览<\/button>/);
  assert.doesNotMatch(renderMarkdown('[[page#\" onclick=\"alert(1)|<script>]]', () => ({ id: 'page', title: '页面' })), /<script>| data-knowledge-section="" onclick=/);
});

test('section completion supports page titles and term aliases, preserves labels and refreshes changed bodies', () => {
  const nodes = {
    page: {
      id: 'page', title: '目标页面', parent: null,
      body: '# 总览\n\n## 目标小节\n\n第一处\n\n## 目标小节\n\n第二处\n\n```md\n# 排除代码\n```',
      props: { term_entry: '1', term_aliases: 'Target' },
    },
  };
  const complete = knowledgeLinkCompletions(() => nodes);
  function suggestions(source) {
    const position = source.indexOf('¦');
    const state = EditorState.create({
      doc: source.replace('¦', ''),
      selection: { anchor: position },
      extensions: [markdown()],
    });
    return { state, result: complete(new CompletionContext(state, position, false)) };
  }
  for (const reference of ['page', '目标页面', 'Target']) {
    const { result } = suggestions(`[[${reference}#¦]]`);
    assert.deepEqual(result.options.map(option => option.label), ['总览', '目标小节', '目标小节']);
    assert.match(result.options[2].detail, /第 2 处/);
  }
  let { state, result } = suggestions('前文 [[目标页面#目¦标小节|我的标题]] 后文');
  const choice = result.options[1];
  choice.apply({ state, dispatch: specification => { state = state.update(specification).state; } }, choice, result.from, state.selection.main.head);
  assert.equal(state.doc.toString(), '前文 [[page#目标小节~2|我的标题]] 后文');
  nodes.page.body = '## 更新后的小节\n\n新正文';
  assert.deepEqual(suggestions('[[page#¦]]').result.options.map(option => option.label), ['更新后的小节']);
  nodes.page.deleted = true;
  assert.deepEqual(suggestions('[[page#¦]]').result.options, []);
});


test('existing page titles and aliases containing hashes take precedence over section syntax', () => {
  const ordinary = { id: 'sharp', title: 'C#' };
  const base = { id: 'c', title: 'C' };
  const resolve = reference => ({ 'C#': ordinary, C: base, sharp: ordinary })[reference] || null;
  assert.equal(resolveKnowledgeReference('C#', resolve).page, ordinary);
  assert.equal(resolveKnowledgeReference('C#', resolve).section, '');
  assert.equal(resolveKnowledgeReference('C#语法', resolve).page, base);
  const html = renderMarkdown('[[C#]] [[C#语法]]', resolve);
  assert.match(html, /data-action="go:sharp">C#<\/button>/);
  assert.match(html, /data-knowledge-section="语法"/);
});


test('section references and existing hash titles participate in page-level backlinks', () => {
  const nodes = {
    source: { id: 'source', title: '来源', body: '[[target#目标小节]] [[C#]]', props: {}, relations: [] },
    target: { id: 'target', title: '目标', body: '## 目标小节\n\n正文', props: {}, relations: [] },
    sharp: { id: 'sharp', title: 'C#', body: '', props: {}, relations: [] },
  };
  const knowledge = createKnowledgeIndex(() => nodes);
  const references = createReferenceIndex(knowledgeReferences,
    reference => resolveKnowledgeReference(reference, target => knowledge.resolve(target)).page?.id || null,
    () => knowledge.resolutionVersion);
  assert.deepEqual(references.related(nodes.target, knowledge.pages()).map(page => page.id), ['source']);
  assert.deepEqual(references.related(nodes.sharp, knowledge.pages()).map(page => page.id), ['source']);
});
