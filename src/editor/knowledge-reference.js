export function parseKnowledgeReference(value) {
  const separator = value.indexOf('|');
  if (separator < 0) {
    return { reference: value, label: '' };
  }
  return {
    reference: value.slice(0, separator).trim(),
    label: value.slice(separator + 1).trim(),
  };
}
