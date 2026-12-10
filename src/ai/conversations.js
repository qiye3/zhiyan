import { messageWithQuote } from './quotes.js';

export function conversationSummary(conversation) {
  const lastMessage = conversation.messages.findLast(message => message.content.trim());
  const preview = conversation.draft || lastMessage?.content || '';
  return {
    id: conversation.id,
    title: conversation.title,
    updatedAt: conversation.updatedAt,
    preview: preview.slice(0, 220),
    hasDraft: !!conversation.draft?.trim(),
    noteIds: [...new Set([conversation.context?.id, ...conversation.noteIds].filter(Boolean))],
    contextTitle: conversation.context?.title || '',
  };
}

export function conversationTerms(query) {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchingMessage(conversation, query) {
  const terms = conversationTerms(query);
  if (!terms.length) {
    return null;
  }
  const match = conversation.messages.find(message => {
    const content = messageWithQuote(message).toLowerCase();
    return terms.every(term => content.includes(term));
  });
  return match?.id || null;
}

export function matchesConversation(conversation, query, noteTitles) {
  const content = [conversation.title, conversation.draft, ...conversation.messages.map(messageWithQuote), ...noteTitles].join('\n').toLowerCase();
  return conversationTerms(query).every(term => content.includes(term));
}

export function conversationExcerpt(markdown) {
  return markdown.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/[#*_`~>]/g, '').replace(/\s+/g, ' ').trim();
}

function calendarDay(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function groupConversations(entries, now = new Date()) {
  const groups = new Map();
  const today = calendarDay(now);
  const sorted = entries.slice().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id));
  for (const entry of sorted) {
    const age = today - calendarDay(new Date(entry.updatedAt));
    let label = '更早';
    if (age <= 0) {
      label = '今天';
    } else if (age === 1) {
      label = '昨天';
    } else if (age < 7) {
      label = '近 7 天';
    }
    if (!groups.has(label)) {
      groups.set(label, []);
    }
    groups.get(label).push(entry);
  }
  return [...groups].map(([label, conversations]) => ({ label, conversations }));
}

export function conversationTime(timestamp, now = new Date()) {
  const date = new Date(timestamp);
  const options = calendarDay(date) === calendarDay(now)
    ? { hour: '2-digit', minute: '2-digit', hour12: false }
    : { month: 'numeric', day: 'numeric' };
  if (date.getFullYear() !== now.getFullYear()) {
    options.year = 'numeric';
  }
  return new Intl.DateTimeFormat('zh-CN', options).format(date);
}

export function captureConversationView(container) {
  const top = container.getBoundingClientRect().top;
  const message = [...container.querySelectorAll('[data-message-id]')]
    .find(element => element.getBoundingClientRect().bottom > top + 1);
  return {
    following: container.scrollHeight - container.scrollTop - container.clientHeight < 45,
    scrollTop: container.scrollTop,
    anchor: message?.dataset.messageId || null,
    offset: message ? top - message.getBoundingClientRect().top : 0,
    sources: [...container.querySelectorAll('.ai-sources[open]')].map(element => element.closest('[data-message-id]').dataset.messageId),
    quotes: [...container.querySelectorAll('.ai-quote[open]')].map(element => element.closest('[data-message-id]').dataset.messageId),
  };
}

export function restoreConversationView(container, view) {
  for (const id of view?.sources || []) {
    container.querySelector(`[data-message-id="${CSS.escape(id)}"] .ai-sources`)?.setAttribute('open', '');
  }
  for (const id of view?.quotes || []) {
    container.querySelector(`[data-message-id="${CSS.escape(id)}"] .ai-quote`)?.setAttribute('open', '');
  }
  if (!view || view.following) {
    container.scrollTop = container.scrollHeight;
    return;
  }
  const message = view.anchor && container.querySelector(`[data-message-id="${CSS.escape(view.anchor)}"]`);
  if (message) {
    const difference = message.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTop += difference + view.offset;
  } else {
    container.scrollTop = view.scrollTop;
  }
}
