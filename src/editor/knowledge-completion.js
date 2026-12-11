import { StateEffect, StateField } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { startCompletion } from '@codemirror/autocomplete';
import { parseKnowledgeReference, parseSectionReference } from './knowledge-reference.js';
import { documentSections } from '../workspace/sections.js';
import { syntaxTree } from '@codemirror/language';
import { isolateHistory } from '@codemirror/commands';
import { isTerm, normalizeTerm, termAliases, resolveKnowledgePage } from '../workspace/terms.js';
import { mathNodeNames } from './math-syntax.js';

const completedPageLink = StateEffect.define();
const lastPageCompletion = StateField.define({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(completedPageLink)) {
        return effect.value;
      }
    }
    return transaction.docChanged || transaction.selectionSet ? null : value;
  },
});

export const knowledgeSectionInput = [lastPageCompletion, EditorView.inputHandler.of((view, from, to, text) => {
  const completion = view.state.field(lastPageCompletion);
  if (text !== '#' || from !== to || completion?.end !== from) {
    return false;
  }
  // 保留整页补全后光标在链接外的习惯；紧接着输入 # 时自动进入小节选择。
  view.dispatch({
    changes: { from: completion.sectionPosition, insert: '#' },
    selection: { anchor: completion.sectionPosition + 1 },
    userEvent: 'input.type',
    scrollIntoView: true,
  });
  startCompletion(view);
  return true;
})];

const literalNodes = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'CommentBlock', 'URL', 'Autolink', 'Image']);
const pageTypes = {
  module: '目录', company: '公司', industry: '行业', chain: '产业链',
  note: '笔记', source: '资料', theme: '主题', technology: '技术',
};

export function knowledgeLinkContext(state, position = state.selection.main.head) {
  if (!state.selection.main.empty) {
    return null;
  }
  const line = state.doc.lineAt(position);
  const prefix = state.sliceDoc(line.from, position);
  const opening = prefix.lastIndexOf('[[');
  if (opening < 0 || /[\[\]]/.test(prefix.slice(opening + 2))) {
    return null;
  }
  const backslashes = prefix.slice(0, opening).match(/\\*$/)[0].length;
  if (backslashes % 2) {
    return null;
  }
  for (let node = syntaxTree(state).resolveInner(position, -1); node; node = node.parent) {
    if (literalNodes.has(node.name) || mathNodeNames.has(node.name)) {
      return null;
    }
  }
  return { from: line.from + opening + 2, query: prefix.slice(opening + 2) };
}

function pageDirectory(nodes, page) {
  const titles = [];
  let parent = page.parent;
  while (parent) {
    const ancestor = nodes[parent];
    titles.unshift(ancestor.title);
    parent = ancestor.parent;
  }
  return titles.join(' / ') || (isTerm(page) ? '词典' : '资料库');
}

function matchRank(names, query) {
  if (!query || names.includes(query)) {
    return 0;
  }
  if (names.some(name => name.startsWith(query))) {
    return 1;
  }
  return names.some(name => name.includes(query)) ? 2 : -1;
}

function insertKnowledgeLink(view, identifier, from, to) {
  const line = view.state.doc.lineAt(to);
  const suffix = view.state.sliceDoc(to, line.to);
  const closing = suffix.indexOf(']]');
  let replaceTo = to;
  let contentEnd = to;
  // 编辑已有链接时一起替换剩余名称和闭括号，避免留下重复的 ]]。
  if (closing >= 0 && !suffix.slice(0, closing).includes('[')) {
    contentEnd = to + closing;
    replaceTo = contentEnd + 2;
  } else if (suffix.startsWith(']')) {
    replaceTo += 1;
  }
  const existing = parseKnowledgeReference(view.state.sliceDoc(from, contentEnd));
  const insert = identifier + (existing.label ? '|' + existing.label : '') + ']]';
  view.dispatch({
    changes: { from, to: replaceTo, insert },
    selection: { anchor: from + insert.length },
    effects: identifier.includes('#') ? [] : completedPageLink.of({
      end: from + insert.length,
      sectionPosition: from + identifier.length,
    }),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.complete',
    scrollIntoView: true,
  });
}

export function knowledgeLinkCompletions(getNodes, resolvePage = reference => resolveKnowledgePage(getNodes(), reference)) {
  let sectionPage = null;
  let sectionBody = null;
  let sections = [];

  function sectionChoices(link) {
    const parsed = parseKnowledgeReference(link.query);
    const page = resolvePage(parsed.reference);
    if (!page) {
      return [];
    }
    if (sectionPage !== page.id || sectionBody !== page.body) {
      sectionPage = page.id;
      sectionBody = page.body;
      sections = documentSections(page.body);
    }
    const query = normalizeTerm(parseSectionReference(parsed.section).title);
    return sections.map(heading => ({ heading, rank: matchRank([normalizeTerm(heading.title)], query) }))
      .filter(match => match.rank >= 0).sort((left, right) => left.rank - right.rank)
      .slice(0, 50).map(({ heading }) => ({
        label: heading.title,
        knowledgeLink: true,
        detail: ['小节', page.title, heading.path, heading.occurrence > 1 ? '第 ' + heading.occurrence + ' 处' : ''].filter(Boolean).join(' · '),
        type: 'text',
        apply(view, _completion, from, to) {
          insertKnowledgeLink(view, page.id + '#' + heading.section, from, to);
        },
      }));
  }

  function completionResult(link, options) {
    return {
      from: link.from,
      filter: false,
      update(_result, _from, _to, updatedContext) {
        return complete(updatedContext);
      },
      options,
    };
  }
  function complete(context) {
    const link = knowledgeLinkContext(context.state, context.pos);
    if (!link || link.query.includes('|')) {
      return null;
    }
    const nodes = getNodes();
    if (link.query.includes('#') && !resolvePage(link.query)) {
      return completionResult(link, sectionChoices(link));
    }
    const query = normalizeTerm(link.query);
    const matches = [];
    for (const page of Object.values(nodes)) {
      if (page.deleted) {
        continue;
      }
      const aliases = isTerm(page) ? termAliases(page) : [];
      const names = [page.title, page.id, page.code || '', ...aliases].map(normalizeTerm);
      const rank = matchRank(names, query);
      if (rank >= 0) {
        matches.push({ page, aliases, rank });
      }
    }
    matches.sort((left, right) => left.rank - right.rank
      || left.page.title.localeCompare(right.page.title, 'zh-CN')
      || left.page.id.localeCompare(right.page.id));
    const options = matches.slice(0, 50).map(({ page, aliases }) => {
      const term = isTerm(page);
      const type = term ? '词条' : pageTypes[page.type] || '页面';
      const alias = aliases.find(name => query && normalizeTerm(name).includes(query));
      const detail = [type, alias, pageDirectory(nodes, page)].filter(Boolean).join(' · ');
      return {
        label: page.title,
        knowledgeLink: true,
        detail,
        type: term ? 'constant' : 'text',
        apply(view, _completion, from, to) {
          insertKnowledgeLink(view, page.id, from, to);
        },
      };
    });
    return completionResult(link, options);
  }
  return complete;
}
