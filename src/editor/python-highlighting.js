import python from '@shikijs/langs/python';

const identifier = '\\b([_[:alpha:]]\\w*)\\b';
const typeName = {
  match: '\\b(?:[A-Z][A-Za-z0-9_]*[a-z][A-Za-z0-9_]*|ndarray|'
    + '(?:u?int|float|complex)(?:8|16|32|64|128|256)|bool_|bfloat16)\\b',
  name: 'entity.name.type.class.python',
};

function importNames(rule) {
  return {
    ...rule,
    patterns: rule.patterns.flatMap(pattern => {
      if (pattern.include !== '#expression') {
        return [pattern];
      }
      return [
        { include: '#comments' },
        { match: identifier, name: 'entity.name.namespace.python' },
        pattern,
      ];
    }),
  };
}

function pythonGrammar(grammar) {
  const repository = { ...grammar.repository };
  // 沿用原语法的字符串、注释及嵌套状态，只补上缺失的名称分类。
  repository.expression = {
    patterns: [
      ...repository.expression.patterns.slice(0, -1),
      typeName,
      { match: identifier, name: 'variable.other.readwrite.python' },
    ],
  };
  repository['function-name'] = {
    patterns: [
      { include: '#builtin-possible-callables' },
      typeName,
      { match: '\\b(?:dtype|ufunc|matrix)\\b', name: 'entity.name.type.class.python' },
      { match: identifier, name: 'entity.name.function.python' },
    ],
  };
  repository['member-access-attribute'] = {
    patterns: [
      typeName,
      { match: identifier, name: 'variable.other.property.python' },
    ],
  };
  repository['special-names'] = {
    ...repository['special-names'],
    name: 'variable.other.constant.python',
  };
  repository.import = {
    patterns: repository.import.patterns.map(importNames),
  };
  return { ...grammar, repository };
}

export const scientificPython = python.map(pythonGrammar);
