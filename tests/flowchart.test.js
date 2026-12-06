import test from 'node:test';
import assert from 'node:assert/strict';
import { initialFlowchart, validateFlowchart, parseFlowchart, renderFlowchart, flowchartMarkdown } from '../src/editor/flowchart.js';
import { renderMarkdown } from '../src/editor/markdown.js';

test('flowcharts preserve editable graph data and safely render labels', () => {
  const graph = initialFlowchart();
  graph.nodes[0].label = '<script>alert(1)</script>';
  const markdown = flowchartMarkdown(graph);
  const html = renderMarkdown(markdown);
  assert.match(html, /class="flowchart-svg"/);
  assert.match(html, /data-edit-flowchart="0"/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.deepEqual(parseFlowchart(JSON.stringify(graph)), graph);
  assert.equal((renderFlowchart(graph).match(/class="flow-node"/g) || []).length, 3);
});

test('invalid nodes and edges are rejected; invalid diagram documents remain readable source', () => {
  const invalid = initialFlowchart();
  invalid.edges[0].to = 'missing';
  assert.throws(() => validateFlowchart(invalid), /连线/);
  invalid.edges = [];
  invalid.nodes[0].x = Infinity;
  assert.throws(() => validateFlowchart(invalid), /节点/);
  assert.doesNotMatch(renderFlowchart({version: 1, nodes: [], edges: []}), /Infinity|NaN/);
  const html = renderMarkdown('```zhiyan-flowchart\n{"version":8}\n```');
  assert.match(html, /<pre[^>]*><code>/);
  assert.doesNotMatch(html, /flowchart-svg/);
});


test('styles and port geometry survive round trips without changing legacy defaults', async () => {
  const { graphBounds, edgeGeometry, snapConnection, arrangeNodes } = await import('../src/editor/flowchart-geometry.js');
  const graph = initialFlowchart();
  Object.assign(graph.nodes[0], { width: 240, height: 100, fontSize: 22, bold: true, fill: '#123456', textColor: '#ffffff', borderColor: '#aabbcc', borderWidth: 3 });
  Object.assign(graph.edges[0], { route: 'curve', arrow: 'both', color: '#eeaa33', strokeWidth: 3, fromPort: 'right', toPort: 'left' });
  const markup = renderFlowchart(parseFlowchart(JSON.stringify(graph)));
  assert.match(markup, /--flow-fill:#123456/);
  assert.match(markup, /--flow-font-size:22px/);
  assert.match(markup, /--flow-edge-width:3/);
  const bounds = graphBounds(graph);
  assert.ok(bounds.width < 600);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const geometry = edgeGeometry(graph.edges[0], nodes);
  assert.match(geometry.path, / C /);
  assert.equal(geometry.points[0].x, 440);
  assert.equal(snapConnection(graph.nodes, { x: 198, y: 250 }, 'start', 20).node, 'step');
  assert.equal(snapConnection(graph.nodes, { x: -100, y: -100 }, 'start', 20), null);
  graph.nodes[0].x = -40;
  graph.nodes[1].x = 300;
  graph.nodes[2].x = 700;
  arrangeNodes(graph.nodes, 'top');
  arrangeNodes(graph.nodes, 'distributeX');
  assert.equal(new Set(graph.nodes.map(node => node.y)).size, 1);
  const firstGap = graph.nodes[1].x - graph.nodes[0].x - 240;
  const secondGap = graph.nodes[2].x - graph.nodes[1].x - 160;
  assert.ok(Math.abs(firstGap - secondGap) <= 1);
  graph.nodes[0].fill = 'url(javascript:alert(1))';
  assert.throws(() => validateFlowchart(graph), /节点/);
});
