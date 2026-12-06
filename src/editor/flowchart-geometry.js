export const portNames = ['top', 'right', 'bottom', 'left'];
const directions = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

export function nodeSize(node) {
  return { width: node.width ?? 160, height: node.height ?? 80 };
}

export function portPoint(node, side) {
  const { width, height } = nodeSize(node);
  const [horizontal, vertical] = directions[side];
  return {
    x: node.x + width / 2 + horizontal * width / 2,
    y: node.y + height / 2 + vertical * height / 2,
    side,
  };
}

function automaticPorts(source, target) {
  const sourceSize = nodeSize(source);
  const targetSize = nodeSize(target);
  const horizontal = target.x + targetSize.width / 2 - source.x - sourceSize.width / 2;
  const vertical = target.y + targetSize.height / 2 - source.y - sourceSize.height / 2;
  if (Math.abs(horizontal) > Math.abs(vertical)) {
    return horizontal >= 0 ? ['right', 'left'] : ['left', 'right'];
  }
  return vertical >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

function offsetPort(point, distance) {
  const [horizontal, vertical] = directions[point.side];
  return { x: point.x + horizontal * distance, y: point.y + vertical * distance };
}

export function connectionPath(start, end, route = 'orthogonal') {
  if (route === 'straight') {
    return { path: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, points: [start, end] };
  }
  const reach = Math.max(32, Math.min(160, Math.hypot(end.x - start.x, end.y - start.y) / 2));
  const first = offsetPort(start, route === 'curve' ? reach : 24);
  const last = offsetPort(end, route === 'curve' ? reach : 24);
  if (route === 'curve') {
    return {
      path: `M ${start.x} ${start.y} C ${first.x} ${first.y}, ${last.x} ${last.y}, ${end.x} ${end.y}`,
      points: [start, first, last, end],
    };
  }
  const startHorizontal = ['left', 'right'].includes(start.side);
  const endHorizontal = ['left', 'right'].includes(end.side);
  let corners;
  if (startHorizontal !== endHorizontal) {
    corners = [startHorizontal ? { x: last.x, y: first.y } : { x: first.x, y: last.y }];
  } else if (startHorizontal) {
    const middle = (first.x + last.x) / 2;
    corners = [{ x: middle, y: first.y }, { x: middle, y: last.y }];
  } else {
    const middle = (first.y + last.y) / 2;
    corners = [{ x: first.x, y: middle }, { x: last.x, y: middle }];
  }
  const points = [start, first, ...corners, last, end];
  return { path: points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' '), points };
}

export function edgeGeometry(edge, nodes) {
  const source = nodes.get(edge.from);
  const target = nodes.get(edge.to);
  const [fromSide, toSide] = automaticPorts(source, target);
  const start = portPoint(source, edge.fromPort || fromSide);
  const end = portPoint(target, edge.toPort || toSide);
  return connectionPath(start, end, edge.route);
}

export function edgeLabelPoint(points) {
  const middle = Math.floor(points.length / 2);
  return {
    x: (points[middle - 1].x + points[middle].x) / 2,
    y: (points[middle - 1].y + points[middle].y) / 2 - 10,
  };
}

export function graphBounds(graph, padding = 32) {
  if (!graph.nodes.length) {
    return { x: 0, y: 0, width: 400, height: 260 };
  }
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const points = graph.nodes.flatMap(node => {
    const { width, height } = nodeSize(node);
    return [{ x: node.x, y: node.y }, { x: node.x + width, y: node.y + height }];
  });
  for (const edge of graph.edges) {
    const geometry = edgeGeometry(edge, nodes);
    points.push(...geometry.points);
    if (edge.label) {
      const label = edgeLabelPoint(geometry.points);
      const halfWidth = [...edge.label].length * 6;
      points.push({ x: label.x - halfWidth, y: label.y - 16 }, { x: label.x + halfWidth, y: label.y + 4 });
    }
  }
  const left = Math.min(...points.map(point => point.x)) - padding;
  const top = Math.min(...points.map(point => point.y)) - padding;
  return {
    x: left,
    y: top,
    width: Math.max(...points.map(point => point.x)) - left + padding,
    height: Math.max(...points.map(point => point.y)) - top + padding,
  };
}

export function snapConnection(nodes, location, excluded, radius) {
  let nearest = null;
  let distance = radius;
  for (const node of nodes) {
    if (node.id === excluded) {
      continue;
    }
    const { width, height } = nodeSize(node);
    const inside = location.x >= node.x && location.x <= node.x + width
      && location.y >= node.y && location.y <= node.y + height;
    for (const side of portNames) {
      const port = portPoint(node, side);
      const candidateDistance = Math.hypot(port.x - location.x, port.y - location.y);
      if (candidateDistance < distance || (inside && !nearest)) {
        nearest = { node: node.id, ...port };
        distance = candidateDistance;
      }
    }
  }
  return nearest;
}

export function arrangeNodes(nodes, action) {
  if (nodes.length < 2) {
    return;
  }
  const bounds = graphBounds({ nodes, edges: [] }, 0);
  if (action.startsWith('distribute')) {
    const horizontal = action === 'distributeX';
    const axis = horizontal ? 'x' : 'y';
    const dimension = horizontal ? 'width' : 'height';
    const ordered = [...nodes].sort((left, right) => left[axis] - right[axis]);
    const total = ordered.reduce((sum, node) => sum + nodeSize(node)[dimension], 0);
    const gap = Math.max(24, (bounds[dimension] - total) / (nodes.length - 1));
    let position = bounds[axis];
    for (const node of ordered) {
      node[axis] = Math.round(position);
      position += nodeSize(node)[dimension] + gap;
    }
    return;
  }
  for (const node of nodes) {
    const { width, height } = nodeSize(node);
    if (action === 'left') {
      node.x = bounds.x;
    } else if (action === 'centerX') {
      node.x = Math.round(bounds.x + (bounds.width - width) / 2);
    } else if (action === 'right') {
      node.x = bounds.x + bounds.width - width;
    } else if (action === 'top') {
      node.y = bounds.y;
    } else if (action === 'centerY') {
      node.y = Math.round(bounds.y + (bounds.height - height) / 2);
    } else if (action === 'bottom') {
      node.y = bounds.y + bounds.height - height;
    }
  }
}
