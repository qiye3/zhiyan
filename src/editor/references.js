const citationPattern = /^\[(\^[A-Za-z0-9_-]+|\d+)\]/;
const definitionPattern = /^\[(\^[A-Za-z0-9_-]+|\d+)\](?::[ \t]*|[ \t]+)/;

export const referenceExtension = {
  defineNodes: ['Citation'],
  parseInline: [{
    name: 'Citation',
    before: 'Link',
    parse(context, character, position) {
      if (character !== 91 || context.char(position - 1) === 91) {
        return -1;
      }
      const match = context.slice(position, context.end).match(citationPattern);
      if (!match || context.char(position + match[0].length) === 40) {
        return -1;
      }
      return context.addElement(context.elt('Citation', position, position + match[0].length));
    },
  }],
};

function bibliographyRanges(source, tree) {
  const headings = [];
  tree.iterate({
    enter(reference) {
      if (/^(?:ATX|Setext)Heading[1-6]$/.test(reference.name)) {
        headings.push(reference.node);
      }
    },
  });
  const ranges = [];
  for (const [index, heading] of headings.entries()) {
    const title = source.slice(heading.from, heading.to).replace(/^#{1,6}\s*/, '').trim();
    if (!/^(?:\d+[.、\s]*)?(?:资料来源|参考资料|参考文献|脚注|References|Sources|Footnotes)\s*#*$/i.test(title)) {
      continue;
    }
    const next = headings.slice(index + 1).find(candidate => candidate.name.at(-1) <= heading.name.at(-1));
    ranges.push({ from: heading.to, to: next?.from ?? source.length });
  }
  return ranges;
}

export function documentReferences(source, tree) {
  const definitions = new Map();
  const byPosition = new Map();
  const citations = [];
  const bibliography = bibliographyRanges(source, tree);
  tree.iterate({
    enter(reference) {
      const node = reference.node;
      if (node.name === 'Citation') {
        citations.push({ key: source.slice(node.from + 1, node.to - 1), from: node.from });
      }
      let key;
      let contentFrom;
      if (node.name === 'Paragraph' || node.name === 'LinkReference') {
        const prefix = source.slice(node.from, node.to).match(definitionPattern);
        if (!prefix) {
          return;
        }
        key = prefix[1];
        contentFrom = node.from + prefix[0].length;
      } else if (node.name === 'ListItem' && node.parent.name === 'OrderedList'
          && bibliography.some(range => node.from >= range.from && node.to <= range.to)) {
        const marker = node.getChild('ListMark');
        key = source.slice(marker.from, marker.to).match(/^\d+/)[0];
        contentFrom = marker.to;
      } else {
        return;
      }
      if (!definitions.has(key)) {
        const label = key.startsWith('^') ? String(definitions.size + 1) : key;
        const definition = { key, label, from: node.from, contentFrom, references: [] };
        definitions.set(key, definition);
        byPosition.set(node.from, definition);
      }
    },
  });
  for (const citation of citations) {
    const definition = definitions.get(citation.key);
    if (definition && citation.from !== definition.from) {
      definition.references.push(citation.from);
    }
  }
  return { definitions, byPosition };
}
