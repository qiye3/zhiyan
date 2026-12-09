export const effortLabels = {
  default: '默认', none: '关闭思考', minimal: '极低', low: '低', medium: '中',
  high: '高', xhigh: '更高', max: '最高', ultra: '极致',
};

export function conversationModel(conversation, config) {
  const provider = conversation.ai?.provider || config.active;
  const profile = config.profiles[provider];
  return {
    provider,
    model: conversation.ai?.model ?? profile.model,
    effort: conversation.ai?.effort ?? profile.effort ?? 'default',
  };
}

export function supportedEfforts(provider, model, metadata, profile) {
  if (metadata?.efforts.length) {
    return [...metadata.efforts];
  }
  if (provider === 'deepseek' && ['deepseek-flash', 'deepseek-v4-pro'].includes(model)) {
    return ['none', 'low', 'high', 'max'];
  }
  // API 模型列表未提供能力字段时，仅为已知推理系列提供通用档位。
  if (provider === 'openai' && /^(gpt-[56](?:\.|-|$)|o[134](?:-|$))/.test(model) && !/-pro(?:-|$)/.test(model)) {
    return ['low', 'medium', 'high'];
  }
  if (provider === 'compatible' && profile.reasoning) {
    return ['low', 'medium', 'high'];
  }
  return [];
}

export function modelChoices(provider, profile, catalog = []) {
  let visible = catalog;
  if (provider === 'openai') {
    visible = catalog.filter(model => /^(?:ft:)?(?:gpt-|chatgpt-|o[134](?:-|$))/.test(model.id)
      && !/audio|image|transcribe|tts|realtime/.test(model.id));
  }
  const choices = new Map(visible.map(model => [model.id, model]));
  const manual = [profile.model, ...(profile.models || [])].filter(Boolean);
  if (provider === 'deepseek') {
    manual.push('deepseek-flash', 'deepseek-v4-pro');
  }
  for (const id of manual) {
    if (!choices.has(id)) {
      choices.set(id, { id, name: id, efforts: [] });
    }
  }
  return [...choices.values()];
}
