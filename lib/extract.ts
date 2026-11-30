import { StructuredOutputError } from "./errors";
import { clientFor, getLlmConfig, type ChatClient, type LlmConfig } from "./llm";
import { getExtractPrompt, type ExtractPrompt } from "./prompts";
import { ModelMapSchema, type ModelEdge, type ModelMap, type ModelNode } from "./schemas";
import { completeStructured, type StructuredMeta, type StructuredMode } from "./structured";
import type { ExtractedMap, MindMapEdge, MindMapNode } from "./types";

/** Same sampling settings the prototype shipped with. */
export const EXTRACT_TEMPERATURE = 0.3;

export type RunOptions = {
  /** Defaults to a client built from env (lib/llm.ts). */
  client?: ChatClient;
  /** Defaults to env config. `provider` only labels the variant id. */
  config?: Pick<LlmConfig, "model" | "provider" | "reasoningEffort">;
  /** Force a structured-output mode (evals). */
  mode?: StructuredMode;
  temperature?: number;
};

export type RunMeta = StructuredMeta & {
  /** `<prompt>@<provider>:<model>`, e.g. `extract.v1@groq:openai/gpt-oss-120b`. */
  variant: string;
  promptId: string;
  provider: string;
  model: string;
};

export type ExtractResult = { map: ExtractedMap; meta: RunMeta };

export function variantId(promptId: string, provider: string, model: string): string {
  return `${promptId}@${provider}:${model}`;
}

/** Resolves client + model config from options, falling back to env. */
export function resolveRun(options: RunOptions): {
  client: ChatClient;
  config: NonNullable<RunOptions["config"]>;
} {
  if (options.client && options.config) {
    return { client: options.client, config: options.config };
  }
  const env = getLlmConfig();
  return {
    client: options.client ?? clientFor(env),
    config: options.config ?? env,
  };
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "node"
  );
}

/** Lowercased, whitespace-collapsed label for duplicate checks. */
export function labelKey(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Cleans model nodes: trims labels, drops empty ones, fills missing ids from
 * the label, and makes ids unique. Returns the kept nodes plus a map from each
 * original id to its final id (first occurrence wins for duplicate ids).
 */
export function cleanNodes(
  nodes: ModelNode[],
  reservedIds: Set<string> = new Set()
): { nodes: ModelNode[]; idMap: Map<string, string> } {
  const used = new Set(reservedIds);
  const idMap = new Map<string, string>();
  const out: ModelNode[] = [];

  for (const node of nodes) {
    const label = node.label.trim().replace(/\s+/g, " ");
    if (!label) continue;
    const originalId = node.id.trim();
    if (originalId && idMap.has(originalId)) continue; // duplicate id: keep first

    let id = originalId || slugify(label);
    if (used.has(id)) {
      let n = 2;
      while (used.has(`${id}-${n}`)) n++;
      id = `${id}-${n}`;
    }
    used.add(id);
    if (originalId) idMap.set(originalId, id);
    out.push({ id, label, isRoot: node.isRoot });
  }

  return { nodes: out, idMap };
}

/**
 * Keeps edges whose endpoints exist, drops self-loops and repeated
 * source→target pairs, and turns blank labels into undefined.
 */
export function cleanEdges(
  edges: ModelEdge[],
  resolveId: (id: string) => string | undefined
): MindMapEdge[] {
  const seen = new Set<string>();
  const out: MindMapEdge[] = [];
  for (const edge of edges) {
    const source = resolveId(edge.source.trim());
    const target = resolveId(edge.target.trim());
    if (!source || !target || source === target) continue;
    const key = `${source}\0${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = edge.label.trim();
    out.push({ source, target, ...(label ? { label } : {}) });
  }
  return out;
}

/** Turns raw model output into a well-formed map with exactly one root. */
export function normalizeExtractedMap(raw: ModelMap): ExtractedMap {
  const { nodes, idMap } = cleanNodes(raw.nodes);
  if (nodes.length === 0) {
    throw new StructuredOutputError("Model returned no usable nodes.", JSON.stringify(raw));
  }

  const rootIndex = Math.max(
    0,
    nodes.findIndex((n) => n.isRoot)
  );
  const finalNodes: MindMapNode[] = nodes.map((n, i) => ({
    id: n.id,
    label: n.label,
    isRoot: i === rootIndex,
  }));

  const ids = new Set(finalNodes.map((n) => n.id));
  const edges = cleanEdges(raw.edges, (id) => {
    const mapped = idMap.get(id);
    return mapped && ids.has(mapped) ? mapped : undefined;
  });

  return { nodes: finalNodes, edges };
}

/** Transcript → mind map. The one code path for the API route and evals. */
export async function extractMap(
  transcript: string,
  options: RunOptions & { prompt?: ExtractPrompt | string } = {}
): Promise<ExtractResult> {
  const prompt =
    typeof options.prompt === "object" ? options.prompt : getExtractPrompt(options.prompt);
  const { client, config } = resolveRun(options);

  const { data, meta } = await completeStructured({
    client,
    model: config.model,
    name: "mind_map",
    schema: ModelMapSchema,
    messages: prompt.messages(transcript),
    temperature: options.temperature ?? EXTRACT_TEMPERATURE,
    reasoningEffort: config.reasoningEffort,
    mode: options.mode,
    capabilityKey: `${config.provider}:${config.model}`,
  });

  return {
    map: normalizeExtractedMap(data),
    meta: {
      ...meta,
      variant: variantId(prompt.id, config.provider, config.model),
      promptId: prompt.id,
      provider: config.provider,
      model: config.model,
    },
  };
}
