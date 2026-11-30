import { cleanEdges, cleanNodes, EXTRACT_TEMPERATURE, labelKey, resolveRun, variantId, type RunMeta, type RunOptions } from "./extract";
import { getMergePrompt, type MergePrompt } from "./prompts";
import { ModelDeltaSchema, type ExistingEdge, type ExistingNode, type ModelDelta } from "./schemas";
import { completeStructured } from "./structured";
import type { MergeDelta } from "./types";

/** How many existing nodes are shown to the model as context. */
export const MAX_CONTEXT_NODES = 40;

export type ExistingMap = { nodes: ExistingNode[]; edges: ExistingEdge[] };

/**
 * Keeps the prompt small for big maps: the root plus the most connected
 * nodes, and only the edges between kept nodes.
 */
export function capExistingContext(
  nodes: ExistingNode[],
  edges: ExistingEdge[],
  limit = MAX_CONTEXT_NODES
): ExistingMap & { truncated: boolean } {
  if (nodes.length <= limit) {
    return { nodes, edges, truncated: false };
  }

  const root = nodes.find((n) => n.isRoot);
  const degree = new Map<string, number>();
  for (const n of nodes) degree.set(n.id, 0);
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }

  const ranked = [...nodes]
    .filter((n) => n.id !== root?.id)
    .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0));

  const kept = root ? [root, ...ranked.slice(0, limit - 1)] : ranked.slice(0, limit);
  const keptIds = new Set(kept.map((n) => n.id));
  const keptEdges = edges.filter((e) => keptIds.has(e.source) && keptIds.has(e.target));

  return { nodes: kept, edges: keptEdges, truncated: true };
}

/** Quotes a user-controlled label so it can't break out of its line. */
function quoteLabel(label: string): string {
  return JSON.stringify(label.replace(/\s+/g, " ").trim());
}

export function formatExistingMap(
  nodes: ExistingNode[],
  edges: ExistingEdge[],
  truncated: boolean
): string {
  const nodeLines = nodes
    .map((n) => `- id: ${n.id}, label: ${quoteLabel(n.label)}${n.isRoot ? " (ROOT)" : ""}`)
    .join("\n");
  const edgeLines =
    edges.length > 0
      ? edges
          .map((e) => {
            const label = e.label?.replace(/\s+/g, " ").trim();
            return `- ${e.source} -> ${e.target}${label ? ` (${label})` : ""}`;
          })
          .join("\n")
      : "(none)";

  const truncationNote = truncated
    ? "\n(Note: only the most connected nodes are shown; other nodes exist in the full map.)"
    : "";

  return `Existing nodes:\n${nodeLines}\n\nExisting edges:\n${edgeLines}${truncationNote}`;
}

/**
 * Turns raw model output into a safe delta: no roots, no reused existing ids,
 * no exact-label duplicates of existing nodes, unique ids, and only edges
 * between known nodes.
 */
export function normalizeMergeDelta(raw: ModelDelta, existing: ExistingMap): MergeDelta {
  const existingIds = new Set(existing.nodes.map((n) => n.id));
  const existingLabels = new Set(existing.nodes.map((n) => labelKey(n.label)));

  const candidates = raw.nodes.filter(
    (n) =>
      !n.isRoot &&
      !existingIds.has(n.id.trim()) &&
      !existingLabels.has(labelKey(n.label))
  );
  const { nodes, idMap } = cleanNodes(candidates, existingIds);
  const newIds = new Set(nodes.map((n) => n.id));

  const edges = cleanEdges(raw.edges, (id) => {
    if (existingIds.has(id)) return id;
    const mapped = idMap.get(id);
    return mapped && newIds.has(mapped) ? mapped : undefined;
  });

  return {
    nodes: nodes.map((n) => ({ id: n.id, label: n.label, isRoot: false })),
    edges,
  };
}

/** New transcript + existing map → delta of new nodes and edges. */
export async function extractMergeDelta(
  transcript: string,
  existing: ExistingMap,
  options: RunOptions & { prompt?: MergePrompt | string } = {}
): Promise<{ delta: MergeDelta; meta: RunMeta & { contextTruncated: boolean } }> {
  const prompt =
    typeof options.prompt === "object" ? options.prompt : getMergePrompt(options.prompt);
  const { client, config } = resolveRun(options);

  const capped = capExistingContext(existing.nodes, existing.edges);
  const summary = formatExistingMap(capped.nodes, capped.edges, capped.truncated);

  const { data, meta } = await completeStructured({
    client,
    model: config.model,
    name: "merge_delta",
    schema: ModelDeltaSchema,
    messages: prompt.messages(summary, transcript),
    temperature: options.temperature ?? EXTRACT_TEMPERATURE,
    reasoningEffort: config.reasoningEffort,
    mode: options.mode,
    capabilityKey: `${config.provider}:${config.model}`,
  });

  return {
    delta: normalizeMergeDelta(data, existing),
    meta: {
      ...meta,
      variant: variantId(prompt.id, config.provider, config.model),
      promptId: prompt.id,
      provider: config.provider,
      model: config.model,
      contextTruncated: capped.truncated,
    },
  };
}
