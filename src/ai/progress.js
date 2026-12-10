const PHASES = {
  connecting: '正在连接',
  processing: '等待回复',
  thinking: '思考中',
  searching: '搜索中',
  compacting: '整理上下文',
  generating: '正在生成',
};

export function generationProgress(message, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - message.startedAt) / 1000));
  return `${PHASES[message.phase || 'connecting']} · ${seconds} 秒`;
}
