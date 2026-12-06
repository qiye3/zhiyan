import { latexSuiteSnippets } from './latex-suite-snippets.js';

export function compileFormulaRules(templates, custom) {
  const overrides = new Set(Object.keys(custom));
  const defaultTriggers = new Set(latexSuiteSnippets.filter(rule => !rule.regex).map(rule => rule.trigger));
  const rules = latexSuiteSnippets.filter(rule => !overrides.has(rule.trigger)).map(rule => ({...rule}));
  for (const [trigger, replacement] of Object.entries({...templates, ...custom})) {
    if (!overrides.has(trigger) && defaultTriggers.has(trigger)) {
      continue;
    }
    rules.push({trigger, replacement, options: 'mA', legacy: true, priority: overrides.has(trigger) ? 2 : -2});
  }
  for (const rule of rules) {
    if (rule.regex) {
      rule.pattern = new RegExp('(?:' + rule.trigger + ')$');
    }
    rule.ambiguous = !rule.regex && rules.some(other => !other.regex && other.trigger !== rule.trigger && other.trigger.startsWith(rule.trigger));
  }
  return rules.sort((left, right) => (right.priority || 0) - (left.priority || 0) || right.trigger.length - left.trigger.length);
}

function insideCommand(prefix, names) {
  const stack = [];
  for (const match of prefix.matchAll(/\\([A-Za-z]+)\{|\\.|[{}]/g)) {
    if (match[1]) {
      stack.push(match[1]);
    } else if (match[0] === '{') {
      stack.push('');
    } else if (match[0] === '}') {
      stack.pop();
    }
  }
  return stack.some(name => names.includes(name));
}

function matchesMode(rule, mode) {
  if (mode === 'text') {
    return rule.options.includes('t');
  }
  return rule.options.includes('m') || rule.options.includes(mode === 'inline' ? 'n' : 'M');
}

function identityMatrix(size) {
  const rows = [];
  for (let row = 0; row < size; row++) {
    const cells = [];
    for (let column = 0; column < size; column++) {
      cells.push(column === row ? '1' : '0');
    }
    rows.push(cells.join(' & '));
  }
  return '\\begin{pmatrix}\n' + rows.join(' \\\\\n') + '\n\\end{pmatrix}';
}

export function parseSuiteReplacement(replacement, position, legacy) {
  const pattern = legacy ? /\$\{(\d+):([^}]*)\}/g : /\$(?:\{(\d+):([^}]*)\}|(\d+))/g;
  const groups = new Map();
  let text = '';
  let previousEnd = 0;
  for (const match of replacement.matchAll(pattern)) {
    text += replacement.slice(previousEnd, match.index);
    const order = Number(match[1] ?? match[3]);
    const existing = groups.get(order);
    const value = existing ? existing.value : (match[2] || '');
    const range = {start: position + text.length, end: position + text.length + value.length};
    text += value;
    if (existing) {
      existing.mirrors.push(range);
    } else {
      groups.set(order, {order, ...range, value, mirrors: []});
    }
    previousEnd = match.index + match[0].length;
  }
  text += replacement.slice(previousEnd);
  const slots = [...groups.values()].sort((left, right) => left.order - right.order);
  const select = slots.length ? [slots[0].start, slots[0].end] : [position, position + text.length];
  return {text, slots, select};
}

export function matchFormulaRule(value, start, end, rules, {automatic = false, mode = 'block', visualTrigger = '', boundary = false} = {}) {
  if (start !== end && !visualTrigger) {
    return null;
  }
  const prefix = value.slice(0, start);
  if (mode !== 'text' && insideCommand(prefix, ['text', 'textrm', 'textnormal', 'textsf', 'texttt', 'operatorname', 'begin', 'end'])) {
    return null;
  }
  const line = '\n' + prefix;
  for (const rule of rules) {
    const visual = typeof rule.replacement === 'string' && rule.replacement.includes('${VISUAL}');
    if (!matchesMode(rule, mode) || visual !== Boolean(visualTrigger) || (automatic && !rule.options.includes('A'))) {
      continue;
    }
    if (automatic && rule.ambiguous && !boundary) {
      continue;
    }
    let position;
    let replacement = rule.replacement;
    if (visual) {
      if (rule.trigger !== visualTrigger || start === end) {
        continue;
      }
      position = start;
      replacement = replacement.replaceAll('${VISUAL}', value.slice(start, end));
    } else if (rule.regex) {
      const captures = rule.pattern.exec(line);
      if (!captures) {
        continue;
      }
      position = captures.index - 1;
      if (rule.transform === 'identity') {
        replacement = identityMatrix(Number(captures[1]));
      } else {
        replacement = replacement.replace(/\[\[(\d+)\]\]/g, (_token, index) => captures[Number(index) + 1]);
      }
      if (position < 0) {
        position = 0;
        replacement = replacement.slice(1);
      }
    } else {
      if (!prefix.endsWith(rule.trigger)) {
        continue;
      }
      position = start - rule.trigger.length;
      const before = prefix.slice(0, position);
      if (/^[A-Za-z]/.test(rule.trigger) && /\\[A-Za-z]*$/.test(before)) {
        continue;
      }
      const wordBoundary = rule.options.includes('w') || (rule.legacy && !automatic && /^[A-Za-z]/.test(rule.trigger));
      if (wordBoundary && /[A-Za-z0-9_]$/.test(before)) {
        continue;
      }
      if (rule.legacy && before.endsWith('\\')) {
        continue;
      }
    }
    if ((rule.trigger === '([A-Za-z])(\\d)' && insideCommand(prefix, ['pu'])) || (rule.trigger === '->' && insideCommand(prefix, ['ce']))) {
      continue;
    }
    const parsed = parseSuiteReplacement(replacement, position, rule.legacy);
    return {start: position, end, trigger: rule.trigger, ambiguous: rule.ambiguous, ...parsed};
  }
  return null;
}

