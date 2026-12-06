import { syntaxTree } from '@codemirror/language';
import { isolateHistory } from '@codemirror/commands';
import { isTerm, normalizeTerm, termAliases } from '../workspace/terms.js';
import { mathNodeNames } from './math-syntax.js';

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
  // 编辑已有链接时一起替换剩余名称和闭括号，避免留下重复的 ]]。
  if (closing >= 0 && !suffix.slice(0, closing).includes('[')) {
    replaceTo += closing + 2;
  } else if (suffix.startsWith(']')) {
    replaceTo += 1;
  }
  const insert = identifier + ']]';
  view.dispatch({
    changes: { from, to: replaceTo, insert },
    selection: { anchor: from + insert.length },
    annotations: isolateHistory.of('full'),
    userEvent: 'input.complete',
    scrollIntoView: true,
  });
}

export function knowledgeLinkCompletions(getNodes) {
  function complete(context) {
    const link = knowledgeLinkContext(context.state, context.pos);
    if (!link) {
      return null;
    }
    const nodes = getNodes();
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
    return {
      from: link.from,
      filter: false,
      update(_result, _from, _to, updatedContext) {
        // 本地索引同步更新，连续输入后立即按方向键也能选择当前结果。
        return complete(updatedContext);
      },
      options: matches.slice(0, 50).map(({ page, aliases }) => {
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
      }),
    };
  }
  return complete;
}
