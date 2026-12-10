import { markdownParser } from '../editor/markdown.js';

export function documentOutline(source) {
  const headings = [];
  markdownParser.parse(source).iterate({
    enter(node) {
      const heading = node.name.match(/^(?:ATX|Setext)Heading([1-6])$/);
      if (!heading) {
        return;
      }
      const title = source.slice(node.from, node.to).split(/\r?\n/)[0]
        .replace(/^\s*#{1,6}\s+/, '').replace(/\s+#+\s*$/, '').trim();
      headings.push({ from: node.from, level: Number(heading[1]), title });
    },
  });
  return headings;
}
