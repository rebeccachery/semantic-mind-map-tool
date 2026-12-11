import type { MapGraph, MemoEntry } from "./types";

/** Bumped if the JSON export format changes incompatibly. */
export const EXPORT_FORMAT_VERSION = 1;

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);

  const downloadAnchor = document.createElement("a");
  downloadAnchor.href = url;
  downloadAnchor.download = filename;
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();

  document.body.removeChild(downloadAnchor);
  URL.revokeObjectURL(url);
}

/** The JSON export: graph plus memo transcripts, so an import restores everything. */
export function buildJsonExport(
  { nodes, edges }: MapGraph,
  memos: MemoEntry[] = [],
  exportedAt = new Date()
) {
  return {
    format: "semantic-audio-map",
    version: EXPORT_FORMAT_VERSION,
    exportedAt: exportedAt.toISOString(),
    nodes,
    edges,
    memos,
  };
}

/**
 * Exports the mind map data (and its memo transcripts) to a JSON file that
 * "Import" can load back.
 */
export function exportToJSON(graph: MapGraph, memos: MemoEntry[] = []) {
  const data = buildJsonExport(graph, memos);

  downloadBlob(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    `mind-map-${Date.now()}.json`
  );
}

/**
 * Renders the mind map as a nested Markdown outline, walking depth-first from
 * the root (or from nodes with no incoming edges when there is no root).
 */
export function buildMarkdown({ nodes, edges }: MapGraph): string {
  // Build adjacency list for traversal: source -> target with edge label
  const adj = new Map<string, Array<{ target: string; label?: string }>>();
  const inDegree = new Map<string, number>();

  // Initialize inDegrees
  nodes.forEach((n) => inDegree.set(n.id, 0));

  edges.forEach((e) => {
    if (!adj.has(e.source)) {
      adj.set(e.source, []);
    }
    adj.get(e.source)!.push({ target: e.target, label: e.label });
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  });

  // Find starting/root nodes (explicit roots, or nodes with no incoming edges)
  const rootNodes = nodes.filter((n) => n.isRoot);
  const entryNodes = rootNodes.length > 0
    ? rootNodes
    : nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0);

  // If everything is in a cycle or we have no nodes with 0 in-degree, default to the first node
  const starters = entryNodes.length > 0 ? entryNodes : (nodes.length > 0 ? [nodes[0]] : []);

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visited = new Set<string>();
  let markdown = "# Mind Map Outline\n\n";

  function traverse(nodeId: string, depth: number, edgeLabel?: string) {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);

    const node = byId.get(nodeId);
    if (!node) return;

    const indent = "  ".repeat(depth);
    const relation = edgeLabel ? ` *(relation: ${edgeLabel})*` : "";
    markdown += `${indent}- ${node.label}${relation}\n`;

    const children = adj.get(nodeId) ?? [];
    children.forEach((child) => {
      traverse(child.target, depth + 1, child.label);
    });
  }

  // Traverse hierarchy
  starters.forEach((s) => {
    traverse(s.id, 0);
  });

  // Include any orphaned/unconnected nodes
  const orphans = nodes.filter((n) => !visited.has(n.id));
  if (orphans.length > 0) {
    markdown += "\n## Unconnected / Additional Ideas\n\n";
    orphans.forEach((o) => {
      markdown += `- ${o.label}\n`;
    });
  }

  return markdown;
}

/**
 * Exports the mind map to a structured Markdown outline.
 */
export function exportToMarkdown(graph: MapGraph) {
  downloadBlob(
    new Blob([buildMarkdown(graph)], { type: "text/markdown" }),
    `mind-map-${Date.now()}.md`
  );
}
