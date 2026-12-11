import { documentOutline } from './outline.js';
import { normalizeTerm } from './terms.js';
import { parseSectionReference, sectionReference } from '../editor/knowledge-reference.js';

export function documentSections(source) {
  const headings = documentOutline(source).map(heading => ({ ...heading, to: source.length }));
  const parents = [];
  const occurrences = new Map();
  for (const heading of headings) {
    while (parents.length && parents.at(-1).level >= heading.level) {
      parents.pop().to = heading.from;
    }
    const name = normalizeTerm(heading.title);
    const occurrence = (occurrences.get(name) || 0) + 1;
    occurrences.set(name, occurrence);
    heading.occurrence = occurrence;
    heading.section = sectionReference(heading.title, occurrence);
    heading.path = parents.map(parent => parent.title).join(' / ');
    parents.push(heading);
  }
  return headings;
}

export function findDocumentSection(source, reference) {
  const { title, occurrence } = parseSectionReference(reference);
  const normalizedTitle = normalizeTerm(title);
  return documentSections(source).find(heading => normalizeTerm(heading.title) === normalizedTitle
    && heading.occurrence === occurrence) || null;
}
