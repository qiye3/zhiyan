import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationSummary, groupConversations, matchingMessage, matchesConversation } from '../src/ai/conversations.js';
import { generationProgress } from '../src/ai/progress.js';

test('会话摘要保留关联笔记，优先显示草稿，并限制返回正文长度', () => {
  const conversation = {
    id: 'chat', title: '研究', updatedAt: '2026-12-09T12:00:00Z',
    context: { id: 'note', title: '笔记' }, noteIds: ['note', 'other'],
    messages: [{ id: 'message', role: 'assistant', content: '内容'.repeat(5000) }],
  };
  const summary = conversationSummary(conversation);
  assert.equal(summary.preview.length, 220);
  assert.deepEqual(summary.noteIds, ['note', 'other']);
  conversation.draft = '未发送的提问';
  assert.equal(conversationSummary(conversation).preview, '未发送的提问');
  assert.equal(conversationSummary(conversation).hasDraft, true);
});

test('按本地日历分组并按实际聊天时间排序', () => {
  const now = new Date(2026, 10, 2, 12);
  const dates = [new Date(2026, 9, 20), new Date(2026, 10, 1, 9), new Date(2026, 10, 2, 10), new Date(2026, 9, 30)];
  const entries = dates.map((date, index) => ({ id: String(index), updatedAt: date.toISOString() }));
  const groups = groupConversations(entries, now);
  assert.deepEqual(groups.map(group => group.label), ['今天', '昨天', '近 7 天', '更早']);
  assert.equal(groups[0].conversations[0].id, '2');
});

test('搜索支持标题、内容、草稿和笔记的多词匹配，定位实际命中的消息', () => {
  const conversation = {
    title: '统计学习', draft: '草稿',
    messages: [{ id: 'first', content: '引言' }, { id: 'second', content: 'Pandas 条件概率推导' }],
  };
  assert.equal(matchesConversation(conversation, 'pandas 公式', ['公式与代码']), true);
  assert.equal(matchesConversation(conversation, '不存在', []), false);
  assert.equal(matchingMessage(conversation, 'pandas 条件'), 'second');
  assert.equal(matchingMessage(conversation, '公式'), null);
  conversation.messages[0].quote = { pageId: 'note', title: '曾引用的笔记', text: '当时选中的独立原文' };
  assert.equal(matchesConversation(conversation, '独立原文', []), true);
  assert.equal(matchingMessage(conversation, '独立原文'), 'first');
});

test('生成进度根据实际阶段显示持续用时', () => {
  assert.equal(generationProgress({ phase: 'thinking', startedAt: 1000 }, 5500), '思考中 · 4 秒');
  assert.equal(generationProgress({ phase: 'generating', startedAt: 1000 }, 6500), '正在生成 · 5 秒');
});
