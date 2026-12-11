export function knowledgeReferenceTarget(value) {
  const separator = value.indexOf('|');
  return separator < 0 ? value : value.slice(0, separator).trim();
}

export function parseKnowledgeReference(value) {
  const separator = value.indexOf('|');
  const target = knowledgeReferenceTarget(value);
  const fragment = target.indexOf('#');
  return {
    reference: fragment < 0 ? target : target.slice(0, fragment).trim(),
    section: fragment < 0 ? '' : target.slice(fragment + 1).trim(),
    label: separator < 0 ? '' : value.slice(separator + 1).trim(),
  };
}

export function resolveKnowledgeReference(value, resolvePage) {
  const parsed = parseKnowledgeReference(value);
  const target = knowledgeReferenceTarget(value);
  // 已存在的整页名称和别名优先；例如 C# 不能被拆成 C 页的小节。
  const wholePage = resolvePage(target);
  if (wholePage) {
    return { ...parsed, reference: target, section: '', page: wholePage };
  }
  return { ...parsed, page: parsed.reference === target ? null : resolvePage(parsed.reference) };
}

export function sectionReference(title, occurrence = 1) {
  // 只转义与知识链接语法冲突的字符，中文标题仍可直接阅读。
  const encoded = title.replace(/[%#|\[\]~]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
  return encoded + (occurrence > 1 ? '~' + occurrence : '');
}

export function parseSectionReference(value) {
  const duplicate = value.match(/^(.*)~([1-9]\d*)$/);
  const encoded = duplicate ? duplicate[1] : value;
  const title = encoded.replace(/%(?:25|23|7C|5B|5D|7E)/gi, encoded => String.fromCharCode(parseInt(encoded.slice(1), 16)));
  return { title, occurrence: duplicate ? Number(duplicate[2]) : 1 };
}

export function knowledgeReferenceLabel(link, page) {
  if (link.label) {
    return link.label;
  }
  const title = page?.title || link.reference;
  return link.section ? title + ' › ' + parseSectionReference(link.section).title : title;
}
