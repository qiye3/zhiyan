// 引用随每条提问保存快照，后续切换选区或编辑笔记不会改变历史。
export function messageWithQuote(message) {
  if (!message.quote) {
    return message.content;
  }
  const { pageId, title, text } = message.quote;
  return `引用 [[${pageId}|${title}]]：\n<quoted_material>\n${text}\n</quoted_material>\n\n${message.content}`;
}
