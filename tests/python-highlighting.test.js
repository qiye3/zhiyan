import test from 'node:test';
import assert from 'node:assert/strict';
import { codeTokens } from '../src/editor/code-theme.js';
import { renderMarkdown } from '../src/editor/markdown.js';

function colorAt(source, tokens, text) {
  const offset = source.indexOf(text);
  assert.ok(offset >= 0, text);
  return tokens.find(token => token.offset <= offset && token.offset + token.content.length > offset)?.color.toUpperCase();
}

test('scientific Python calls, classes, variables and attributes use the Cursor palette', () => {
  const source = [
    'import numpy as np',
    'import pandas as pd',
    'from scipy import stats, optimize',
    'import torch',
    'from torch import nn',
    'import torch.nn.functional as F',
    'values = np.array([1, 2], dtype=np.float32)',
    'frame = pd.DataFrame({"x": values})',
    'grouped = frame.groupby("x").mean().reset_index()',
    'density = stats.norm.pdf(values)',
    'fit = optimize.minimize(objective, values)',
    'model = nn.Sequential(nn.Linear(2, 4), nn.ReLU())',
    'batch = torch.tensor(values, dtype=torch.float64)',
    'prediction = F.softmax(model(batch), dim=1)',
    'loss = F.mse_loss(prediction, batch)',
    'loss.backward()',
    'weights = model.weight.detach().cpu().numpy()',
    'shape = batch.shape',
  ].join('\n');
  const { tokens } = codeTokens(source, 'python');
  for (const call of ['array(', 'groupby(', 'mean(', 'reset_index(', 'pdf(', 'minimize(', 'tensor(', 'softmax(', 'mse_loss(', 'backward(', 'detach(', 'cpu(', 'numpy()']) {
    assert.equal(colorAt(source, tokens, call), '#DCDCAA', call);
  }
  for (const type of ['DataFrame', 'Sequential', 'Linear', 'ReLU', 'float32', 'float64']) {
    assert.equal(colorAt(source, tokens, type), '#4EC9B0', type);
  }
  for (const name of ['values =', 'frame =', 'batch =', 'weight.', 'shape =']) {
    assert.equal(colorAt(source, tokens, name), '#9CDCFE', name);
  }
  assert.equal(colorAt(source, tokens, 'numpy as'), '#4EC9B0');
  assert.equal(colorAt(source, tokens, 'pandas as'), '#4EC9B0');
  for (const token of tokens) {
    assert.equal(source.slice(token.offset, token.offset + token.content.length), token.content);
  }
});

test('custom aliases, imported functions, multiline calls and library-independent Python are colored', () => {
  const source = [
    'import numpy as numeric',
    'from pandas import DataFrame as Table',
    'from scipy.linalg import solve as linear_solve',
    'from torch.nn import Linear as Dense',
    'samples = numeric.asarray(',
    '    [[1.0, 2.0]],',
    '    dtype=numeric.float64,',
    ')',
    'table = Table(samples)',
    'layer = Dense(2, 1)',
    'result = linear_solve(matrix, samples)',
    'output = custom_function(result).transform()',
  ].join('\r\n');
  const { tokens } = codeTokens(source, 'py');
  for (const call of ['asarray(', 'linear_solve(', 'custom_function(', 'transform(']) {
    assert.equal(colorAt(source, tokens, call), '#DCDCAA', call);
  }
  for (const type of ['Table(samples)', 'Dense(2']) {
    assert.equal(colorAt(source, tokens, type), '#4EC9B0', type);
  }
  for (const token of tokens) {
    assert.equal(source.slice(token.offset, token.offset + token.content.length), token.content);
  }
});

test('library-like words in strings and comments stay literal, with safe Markdown output', () => {
  const source = '# np.array and pd.DataFrame\ntext = "torch.tensor scipy.stats"\nnotes = """numpy.array\npandas.DataFrame\n"""\nmessage = f"mean={np.mean(values)}"';
  const { tokens } = codeTokens(source, 'python');
  assert.equal(colorAt(source, tokens, '# np.array'), '#6A9955');
  assert.equal(colorAt(source, tokens, 'torch.tensor'), '#CE9178');
  assert.equal(colorAt(source, tokens, 'pandas.DataFrame'), '#CE9178');
  assert.equal(colorAt(source, tokens, 'mean(values)'), '#DCDCAA');
  const markdown = '```python\nframe = pd.DataFrame({"html": "<script>"})\n```';
  const html = renderMarkdown(markdown);
  assert.match(html, /color:#4EC9B0/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
