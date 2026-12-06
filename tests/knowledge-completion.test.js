import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { markdown } from '@codemirror/lang-markdown';
import { mathExtension } from '../src/editor/math-syntax.js';
import { knowledgeLinkContext, knowledgeLinkCompletions } from '../src/editor/knowledge-completion.js';
import { termProperties, resolveKnowledgePage } from '../src/workspace/terms.js';

function editor(source) {
  const position = source.indexOf('|');
  const doc = source.replace('|', '');
  return EditorState.create({
    doc,
    selection: { anchor: position < 0 ? doc.length : position },
    extensions: [markdown({ extensions: [mathExtension] })],
  });
}

function library() {
  return {
    math: { id: 'math', title: '数学', type: 'module', parent: null, props: {} },
    computing: { id: 'computing', title: '计算机科学', type: 'module', parent: null, props: {} },
    vector: { id: 'vector', title: '向量', type: 'article', parent: 'math', props: {} },
    vectors: { id: 'vectors', title: '向量空间', type: 'article', parent: 'math', props: {} },
    same: { id: 'same', title: '向量', type: 'article', parent: 'computing', props: {} },
    term: { id: 'term', title: '超额收益', type: 'article', parent: null, props: termProperties({ aliases: 'Alpha;超额回报' }) },
    company: { id: 'company', title: '北方华创', type: 'company', parent: null, code: '002371', props: {} },
    deleted: { id: 'deleted', title: '已回收', type: 'article', parent: null, deleted: true, props: {} },
  };
}

function suggestions(nodes, source) {
  const state = editor(source);
  return knowledgeLinkCompletions(() => nodes)(new CompletionContext(state, state.selection.main.head, false));
}

test('knowledge completion activates only inside editable double brackets', () => {
  assert.equal(knowledgeLinkContext(editor('正文 [[向量|]]')).query, '向量');
  assert.equal(knowledgeLinkContext(editor('[[|]]')).query, '');
  for (const source of ['普通正文', '[向量', '[[向量]]|', '\\[[向量', '`[[向量|]]`', '```md\n[[向量|\n```', '    [[向量|', '$[[向量|]]$', '$$\n[[向量|\n$$', '<!-- [[向量| -->']) {
    assert.equal(knowledgeLinkContext(editor(source)), null, source);
  }
});

test('pages, companies and term aliases share ranked suggestions without recycled pages', () => {
  const nodes = library();
  const result = suggestions(nodes, '[[向量');
  assert.deepEqual(result.options.map(option => option.label), ['向量', '向量', '向量空间']);
  assert.ok(result.options.some(option => option.detail === '页面 · 数学'));
  assert.ok(result.options.some(option => option.detail === '页面 · 计算机科学'));
  const term = suggestions(nodes, '[[ａｌｐｈａ').options[0];
  assert.equal(term.label, '超额收益');
  assert.match(term.detail, /词条.*Alpha.*词典/);
  assert.equal(suggestions(nodes, '[[002371').options[0].label, '北方华创');
  assert.equal(suggestions(nodes, '[[已回收').options.length, 0);
  nodes.term.title = '阿尔法收益';
  assert.equal(suggestions(nodes, '[[Alpha').options[0].label, '阿尔法收益');
});

test('accepted choices insert permanent IDs and consume existing closing brackets exactly once', () => {
  const nodes = library();
  for (const source of ['前文 [[向|', '前文 [[向|]] 后文', '前文 [[向|量空间]] 后文', '前文 [[向|] 后文']) {
    let state = editor(source);
    const result = knowledgeLinkCompletions(() => nodes)(new CompletionContext(state, state.selection.main.head, false));
    const choice = result.options.find(option => option.detail === '页面 · 数学' && option.label === '向量');
    const view = {
      state,
      dispatch(specification) {
        state = state.update(specification).state;
      },
    };
    choice.apply(view, choice, result.from, state.selection.main.head);
    assert.equal(state.doc.toString(), source.includes('后文') ? '前文 [[vector]] 后文' : '前文 [[vector]]');
    assert.equal(state.selection.main.head, '前文 [[vector]]'.length);
    nodes.vector.title = '重命名后的向量';
    assert.equal(resolveKnowledgePage(nodes, 'vector').id, 'vector');
    nodes.vector.title = '向量';
  }
});
