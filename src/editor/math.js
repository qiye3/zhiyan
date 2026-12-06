import katex from 'katex';
import 'katex/contrib/mhchem';

export function renderMath(expression, displayMode) {
  return katex.renderToString(expression, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
    trust: false,
  });
}
