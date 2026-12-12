import katex from 'katex';
import 'katex/contrib/mhchem';

export function renderMath(expression, displayMode, throwOnError = false) {
  return katex.renderToString(expression, {
    displayMode,
    throwOnError,
    strict: 'ignore',
    trust: false,
  });
}
