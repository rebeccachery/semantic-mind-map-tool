import { radialLayout } from "./layout";
import { joinTranscripts } from "./storage";
import type { MemoEntry, MergeDelta, SavedMap } from "./types";

function rewriteEndpoint(id: string, memoId: string, newIds: Set<string>): string {
  return newIds.has(id) ? `${memoId}-${id}` : id;
}

export function prefixNodeIds(delta: MergeDelta, memoId: string): MergeDelta {
  const newIds = new Set(delta.nodes.map((n) => n.id));

  return {
    nodes: delta.nodes.map((n) => ({
      ...n,
      id: `${memoId}-${n.id}`,
      isRoot: false,
    })),
    edges: delta.edges.map((e) => ({
      source: rewriteEndpoint(e.source, memoId, newIds),
      target: rewriteEndpoint(e.target, memoId, newIds),
      label: e.label,
    })),
  };
}

function edgeKey(
  source: string,
  target: string,
  label?: string
): string {
  return `${source}\0${target}\0${label ?? ""}`;
}

/**
 * Appends delta edges to the existing ones, skipping duplicates and any edge
 * whose endpoints aren't in `nodeIds` (e.g. a node deleted while the merge
 * request was in flight).
 */
export function mergeEdges(
  existingEdges: SavedMap["edges"],
  deltaEdges: MergeDelta["edges"],
  nodeIds: Set<string>,
  idSuffix: string
): SavedMap["edges"] {
  const seen = new Set(
    existingEdges.map((e) => edgeKey(e.source, e.target, e.label))
  );

  const newEdges: SavedMap["edges"] = [];
  deltaEdges.forEach((e, i) => {
    const key = edgeKey(e.source, e.target, e.label);
    if (seen.has(key)) return;
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) return;
    seen.add(key);
    newEdges.push({
      id: `e-${e.source}-${e.target}-${idSuffix}-${i}`,
      source: e.source,
      target: e.target,
      label: e.label,
    });
  });

  return [...existingEdges, ...newEdges];
}

function boundingBox(nodes: SavedMap["nodes"]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  if (nodes.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y);
  }

  return { minX, maxX, minY, maxY };
}

export function mergeLayout(
  existingNodes: SavedMap["nodes"],
  newNodes: MergeDelta["nodes"],
  newEdges: MergeDelta["edges"],
  memoIndex: number
): SavedMap["nodes"] {
  if (newNodes.length === 0) {
    return existingNodes;
  }

  const laidOut = radialLayout({ nodes: newNodes, edges: newEdges });
  const box = boundingBox(existingNodes);
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  const centerX = (box.minX + box.maxX) / 2;
  const centerY = (box.minY + box.maxY) / 2;
  const radius = Math.max(width, height) / 2 + 320;
  const angle = ((memoIndex * 72) % 360) * (Math.PI / 180);
  const anchorX = Math.round(centerX + Math.cos(angle) * radius);
  const anchorY = Math.round(centerY + Math.sin(angle) * radius);

  const positionedNew = laidOut.nodes.map((n) => ({
    ...n,
    x: n.x + anchorX,
    y: n.y + anchorY,
  }));

  return [...existingNodes, ...positionedNew];
}

/**
 * Applies a merge delta from /api/merge to an existing map: namespaces the new
 * node ids by memo, lays the new cluster out beside the existing map, merges
 * edges, and records the memo.
 */
export function applyMergeDelta(
  existing: SavedMap,
  delta: MergeDelta,
  memo: MemoEntry
): SavedMap {
  const prefixed = prefixNodeIds(delta, memo.id);
  const memoIndex = existing.memos.length;
  const nodes = mergeLayout(
    existing.nodes,
    prefixed.nodes,
    prefixed.edges,
    memoIndex
  );
  const edges = mergeEdges(
    existing.edges,
    prefixed.edges,
    new Set(nodes.map((n) => n.id)),
    memo.id
  );
  const memos = [...existing.memos, memo];

  return {
    transcript: joinTranscripts(memos),
    memos,
    nodes,
    edges,
    updatedAt: memo.addedAt,
  };
}
