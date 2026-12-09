import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationModel, modelChoices, supportedEfforts } from '../src/ai/models.js';

test('会话单独保存模型与思考强度，新会话沿用连接默认值', () => {
  const config = { active: 'codex', profiles: { codex: { model: 'default-model' }, deepseek: { model: 'deepseek-flash' } } };
  assert.deepEqual(conversationModel({}, config), { provider: 'codex', model: 'default-model', effort: 'default' });
  const conversation = { ai: { provider: 'deepseek', model: 'deepseek-v4-pro', effort: 'max' } };
  assert.deepEqual(conversationModel(conversation, config), conversation.ai);
});

test('Codex 使用实际模型能力，DeepSeek 档位不混入其他服务的选项', () => {
  const metadata = { efforts: ['low', 'max'] };
  const efforts = supportedEfforts('codex', 'sample', metadata, {});
  assert.deepEqual(efforts, ['low', 'max']);
  efforts.push('custom');
  assert.deepEqual(metadata.efforts, ['low', 'max']);
  assert.deepEqual(supportedEfforts('deepseek', 'deepseek-flash', null, {}), ['none', 'low', 'high', 'max']);
  assert.deepEqual(supportedEfforts('openai', 'gpt-6.2-astra', null, {}), ['low', 'medium', 'high']);
  assert.deepEqual(supportedEfforts('openai', 'gpt-4.1', null, {}), []);
  assert.deepEqual(supportedEfforts('compatible', 'custom', null, {}), []);
});

test('模型目录保留自定义 ID，并过滤 OpenAI 的非对话模型', () => {
  const choices = modelChoices('openai', { model: 'custom', models: ['custom'] }, [
    { id: 'gpt-4.1', name: 'gpt-4.1', efforts: [] },
    { id: 'text-embedding-3-large', name: 'embedding', efforts: [] },
    { id: 'gpt-image-1', name: 'image', efforts: [] },
  ]);
  assert.deepEqual(choices.map(model => model.id), ['gpt-4.1', 'custom']);
});
