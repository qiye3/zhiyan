import { edgeLabelPoint, edgeGeometry, graphBounds, nodeSize, portNames, portPoint, connectionPath } from './flowchart-geometry.js';

const shapes = new Set(['process', 'decision', 'terminal']);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const validColor = value => /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(value);
const escapeXml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function optionalNumber(item, field, minimum, maximum) {
  return item[field] === undefined || (Number.isFinite(item[field]) && item[field] >= minimum && item[field] <= maximum);
}

function optionalChoice(item, field, choices) {
  return item[field] === undefined || choices.includes(item[field]);
}

function colorsValid(item, fields) {
  return fields.every(field => item[field] === undefined || (typeof item[field] === 'string' && validColor(item[field])));
}

export function validateFlowchart(graph) {
  if (!graph || graph.version !== 1 || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)
      || graph.nodes.length > 80 || graph.edges.length > 200) {
    throw new Error('流程图格式无效，最多 80 个节点和 200 条连线');
  }
  const nodeIds = new Set();
  for (const node of graph.nodes) {
    if (!validId(node.id) || nodeIds.has(node.id) || !shapes.has(node.shape)
        || typeof node.label !== 'string' || node.label.length > 200
        || !Number.isFinite(node.x) || !Number.isFinite(node.y)
        || Math.abs(node.x) > 20000 || Math.abs(node.y) > 20000
        || !optionalNumber(node, 'width', 100, 600) || !optionalNumber(node, 'height', 48, 400)
        || !optionalNumber(node, 'fontSize', 12, 32) || !optionalNumber(node, 'borderWidth', 1, 5)
        || (node.bold !== undefined && typeof node.bold !== 'boolean')
        || !colorsValid(node, ['fill', 'borderColor', 'textColor'])) {
      throw new Error('流程图节点无效');
    }
    nodeIds.add(node.id);
  }
  const edgeIds = new Set();
  for (const edge of graph.edges) {
    if (!validId(edge.id) || edgeIds.has(edge.id) || !nodeIds.has(edge.from)
        || !nodeIds.has(edge.to) || edge.from === edge.to
        || typeof edge.label !== 'string' || edge.label.length > 100
        || !optionalChoice(edge, 'route', ['orthogonal', 'straight', 'curve'])
        || !optionalChoice(edge, 'arrow', ['end', 'both', 'none'])
        || !optionalChoice(edge, 'fromPort', portNames) || !optionalChoice(edge, 'toPort', portNames)
        || !optionalNumber(edge, 'strokeWidth', 1, 5) || !colorsValid(edge, ['color'])) {
      throw new Error('流程图连线无效');
    }
    edgeIds.add(edge.id);
  }
  return graph;
}

export function parseFlowchart(source) {
  return validateFlowchart(JSON.parse(source));
}

export function initialFlowchart() {
  return {
    version: 1,
    nodes: [
      { id: 'start', label: '开始', shape: 'terminal', x: 200, y: 60 },
      { id: 'step', label: '处理步骤', shape: 'process', x: 200, y: 210 },
      { id: 'end', label: '结束', shape: 'terminal', x: 200, y: 360 },
    ],
    edges: [
      { id: 'edge_start', from: 'start', to: 'step', label: '' },
      { id: 'edge_end', from: 'step', to: 'end', label: '' },
    ],
  };
}

function nodeText(node, width, height) {
  const fontSize = node.fontSize ?? 14;
  const availableWidth = node.shape === 'decision' ? width * .52 : width - 28;
  const availableHeight = node.shape === 'decision' ? height * .55 : height - 16;
  const lines = [];
  for (const paragraph of node.label.split('\n')) {
    let line = '';
    let lineWidth = 0;
    for (const character of paragraph) {
      const characterWidth = fontSize * (/[^\x00-\xff]/u.test(character) ? 1 : .58);
      if (line && lineWidth + characterWidth > availableWidth) {
        lines.push(line);
        line = '';
        lineWidth = 0;
      }
      line += character;
      lineWidth += characterWidth;
    }
    lines.push(line);
  }
  const visibleLines = lines.slice(0, Math.max(1, Math.floor(availableHeight / (fontSize * 1.4))));
  // WebKit 不会将 text 的居中基线正确传给 tspan，每行需要明确指定。
  return visibleLines.map((line, index) => {
    const baseline = height / 2 + (index - (visibleLines.length - 1) / 2) * fontSize * 1.4;
    return `<tspan x="${width / 2}" y="${baseline}" dominant-baseline="central">${escapeXml(line)}</tspan>`;
  }).join('');
}

function nodeMarkup(node, editing, state) {
  const { width, height } = nodeSize(node);
  const shape = node.shape === 'decision'
    ? `<polygon class="flow-node-shape" points="${width / 2},0 ${width},${height / 2} ${width / 2},${height} 0,${height / 2}"/>`
    : `<rect class="flow-node-shape" width="${width}" height="${height}" rx="${node.shape === 'terminal' ? height / 2 : 8}"/>`;
  const style = `--flow-fill:${node.fill || 'var(--paper)'};--flow-border:${node.borderColor || 'var(--accent)'};--flow-border-width:${node.borderWidth ?? 1.5};--flow-text:${node.textColor || 'var(--ink)'};--flow-font-size:${node.fontSize ?? 14}px;--flow-font-weight:${node.bold ? 700 : 450}`;
  const selected = state.selectedNodes?.has(node.id);
  const snapped = state.connection?.target?.node === node.id;
  let controls = '';
  if (editing) {
    controls = portNames.map(side => {
      const point = portPoint({ ...node, x: 0, y: 0 }, side);
      return `<g class="flow-port" data-flow-port="${side}" transform="translate(${point.x} ${point.y})"><circle class="flow-port-hit" r="13"/><circle r="4.5"/></g>`;
    }).join('');
    if (selected) {
      controls += `<rect class="flow-selection-outline" x="-5" y="-5" width="${width + 10}" height="${height + 10}" rx="10"/>`;
      if (state.selectedNodes.size === 1) {
        controls += `<rect class="flow-resize" data-flow-resize="true" x="${width - 5}" y="${height - 5}" width="10" height="10" rx="2"/>`;
      }
    }
  }
  return `<g class="flow-node${selected ? ' selected' : ''}${snapped ? ' snap-target' : ''}" data-flow-node="${node.id}" transform="translate(${node.x} ${node.y})" style="${style}"><title>${escapeXml(node.label)}</title>${shape}<text text-anchor="middle" dominant-baseline="central">${nodeText(node, width, height)}</text>${controls}</g>`;
}

function arrowMarkup(tip, previous, size) {
  const angle = Math.atan2(tip.y - previous.y, tip.x - previous.x);
  const baseX = tip.x - Math.cos(angle) * size;
  const baseY = tip.y - Math.sin(angle) * size;
  const wingX = Math.sin(angle) * size * .45;
  const wingY = Math.cos(angle) * size * .45;
  return `<polygon points="${tip.x},${tip.y} ${baseX + wingX},${baseY - wingY} ${baseX - wingX},${baseY + wingY}"/>`;
}

function edgeMarkup(edge, nodes, selected) {
  const { path, points } = edgeGeometry(edge, nodes);
  const label = edgeLabelPoint(points);
  const size = 8 + (edge.strokeWidth ?? 1.5);
  let arrows = '';
  if (edge.arrow !== 'none') {
    arrows = arrowMarkup(points.at(-1), points.at(-2), size);
  }
  if (edge.arrow === 'both') {
    arrows += arrowMarkup(points[0], points[1], size);
  }
  const style = `--flow-edge-color:${edge.color || 'var(--muted)'};--flow-edge-width:${edge.strokeWidth ?? 1.5}`;
  return `<g class="flow-edge${selected ? ' selected' : ''}" data-flow-edge="${edge.id}" style="${style}"><path class="flow-edge-hit" d="${path}"/><path class="flow-edge-line" d="${path}"/>${arrows}<text x="${label.x}" y="${label.y}" text-anchor="middle">${escapeXml(edge.label)}</text></g>`;
}

export function renderFlowchart(graph, editing = false, state = {}) {
  validateFlowchart(graph);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const bounds = state.viewport || graphBounds(graph);
  let overlay = '';
  if (state.connection) {
    const { start, target, location } = state.connection;
    const end = target || { ...location, side: 'top' };
    overlay += `<path class="flow-connection-preview" d="${connectionPath(start, end).path}"/>`;
  }
  if (state.marquee) {
    const { x, y, width, height } = state.marquee;
    overlay += `<rect class="flow-marquee" x="${x}" y="${y}" width="${width}" height="${height}"/>`;
  }
  return `<svg class="flowchart-svg${state.connection ? ' is-connecting' : ''}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}" role="img" aria-label="流程图">${graph.edges.map(edge => edgeMarkup(edge, nodes, state.selectedEdge === edge.id)).join('')}${graph.nodes.map(node => nodeMarkup(node, editing, state)).join('')}${overlay}</svg>`;
}

export function flowchartMarkdown(graph) {
  validateFlowchart(graph);
  return '```zhiyan-flowchart\n' + JSON.stringify(graph, null, 2) + '\n```';
}
