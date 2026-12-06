export const formulaTemplates = {
  frac: '\\frac{${1:a}}{${2:b}}',
  sqrt: '\\sqrt{${1:x}}',
  sum: '\\sum_{${1:i=1}}^{${2:n}}${3:x_i}',
  int: '\\int_{${1:a}}^{${2:b}}${3:f(x)}\\,dx',
  lim: '\\lim_{${1:n\\to\\infty}}${2:x_n}',
  exp: '\\mathbb E[${1:X}]',
  prob: '\\mathbb P(${1:A}\\mid ${2:B})',
  var: '\\operatorname{Var}(${1:X})',
  cov: '\\operatorname{Cov}(${1:X},${2:Y})',
  mat: '\\begin{pmatrix}${1:a}&${2:b}\\\\${3:c}&${4:d}\\end{pmatrix}',
  align: '\\begin{aligned}\n${1:a}&=${2:b+c}\\\\\n&=${3:d}\n\\end{aligned}',
};

export function validateFormulaSnippets(snippets) {
  if (!snippets || typeof snippets !== 'object' || Array.isArray(snippets)
      || Object.entries(snippets).some(([trigger, template]) => !/^[^\s\\${}]+$/.test(trigger) || typeof template !== 'string')) {
    throw new Error('缩写应为触发词与 LaTeX 模板组成的 JSON 对象');
  }
}

export function expandFormulaTemplate(template, from = 0) {
  let text = '';
  let previous = 0;
  const slots = [];
  for (const match of template.matchAll(/\$\{(\d+):([^}]*)\}/g)) {
    text += template.slice(previous, match.index);
    const start = from + text.length;
    text += match[2];
    slots.push({ from:start, to:from + text.length, order:Number(match[1]) });
    previous = match.index + match[0].length;
  }
  text += template.slice(previous);
  return { text, slots:slots.sort((left,right) => left.order - right.order) };
}

export function matchingFormulaTrigger(prefix, replacements, automatic) {
  const triggers = Object.keys(replacements).sort((left,right) => right.length-left.length);
  const boundary = /\s$/.test(prefix);
  const suffix = boundary ? prefix.slice(0,-1) : prefix;
  for (const trigger of triggers) {
    const ambiguous = triggers.some(other => other !== trigger && other.startsWith(trigger));
    if (!suffix.endsWith(trigger) || (automatic && ambiguous && !boundary)) {
      continue;
    }
    const before = suffix.slice(0,-trigger.length);
    const extendsCommand = /^[A-Za-z]/.test(trigger) && /\\[A-Za-z]*$/.test(before);
    if (!extendsCommand) {
      return { trigger, length:trigger.length + (boundary ? 1 : 0) };
    }
  }
  return null;
}

