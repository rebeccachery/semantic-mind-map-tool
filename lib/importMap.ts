import { z } from "zod";
import { radialLayout } from "./layout";
import { MAX_EXISTING_EDGES, MAX_EXISTING_NODES, MAX_LABEL_CHARS } from "./schemas";
import { joinTranscripts } from "./storage";
import type { SavedMap } from "./types";

/** Largest import file we'll read, to keep a bad file from freezing the tab. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const Id = z.string().trim().min(1).max(200);

const ImportSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: Id,
        label: z.string().max(MAX_LABEL_CHARS),
        isRoot: z.boolean().optional(),
        x: z.number().finite().optional(),
        y: z.number().finite().optional(),
      })
    )
    .min(1, "The file has no nodes.")
    .max(MAX_EXISTING_NODES, `Maps can have at most ${MAX_EXISTING_NODES} nodes.`),
  edges: z
    .array(
      z.object({
        id: Id.optional(),
        source: Id,
        target: Id,
        label: z.string().max(MAX_LABEL_CHARS).optional(),
      })
    )
    .max(MAX_EXISTING_EDGES, `Maps can have at most ${MAX_EXISTING_EDGES} edges.`)
    .default([]),
  memos: z
    .array(
      z.object({
        id: Id,
        transcript: z.string(),
        addedAt: z.number().finite(),
      })
    )
    .default([]),
});

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}

/**
 * Turns the text of a JSON export (this app's format, current or older) into
 * a map ready to load. Fixes what it safely can: duplicate node ids, missing
 * or multiple roots, dangling or duplicate edges, missing edge ids, missing
 * positions. Anything else is rejected with a readable ImportError.
 */
export function parseImportedMap(text: string, now = Date.now()): SavedMap {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ImportError("That file isn't valid JSON.");
  }

  const parsed = ImportSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.length ? ` (at ${issue.path.join(".")})` : "";
    throw new ImportError(`That file isn't a mind map export: ${issue.message}${where}`);
  }
  const data = parsed.data;

  // Unique nodes, first occurrence wins.
  const seen = new Set<string>();
  const nodes = data.nodes.filter((n) => {
    if (seen.has(n.id)) return false;
    seen.add(n.id);
    return true;
  });

  // Exactly one root: the first marked one, else the first node.
  const rootIndex = Math.max(0, nodes.findIndex((n) => n.isRoot));
  const cleanNodes = nodes.map((n, i) => ({ ...n, label: n.label.trim(), isRoot: i === rootIndex }));

  const edgeKeys = new Set<string>();
  const edgeIds = new Set<string>();
  const edges: SavedMap["edges"] = [];
  for (const e of data.edges) {
    if (!seen.has(e.source) || !seen.has(e.target) || e.source === e.target) continue;
    const key = `${e.source}\0${e.target}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    let id = e.id ?? `e-${e.source}-${e.target}`;
    while (edgeIds.has(id)) id = `${id}-dup`;
    edgeIds.add(id);
    const label = e.label?.trim();
    edges.push({ id, source: e.source, target: e.target, ...(label ? { label } : {}) });
  }

  // Use saved positions when every node has them; otherwise lay out afresh.
  const positioned = cleanNodes.every((n) => n.x !== undefined && n.y !== undefined);
  const laidOut = positioned
    ? {
        nodes: cleanNodes.map((n) => ({
          id: n.id,
          label: n.label,
          isRoot: n.isRoot,
          x: n.x as number,
          y: n.y as number,
        })),
        edges,
      }
    : (() => {
        const layout = radialLayout({
          nodes: cleanNodes.map(({ id, label, isRoot }) => ({ id, label, isRoot })),
          edges: edges.map(({ source, target, label }) => ({ source, target, label })),
        });
        // Keep our cleaned edge ids rather than the layout's generated ones.
        return { nodes: layout.nodes, edges };
      })();

  return {
    nodes: laidOut.nodes,
    edges: laidOut.edges,
    memos: data.memos,
    transcript: joinTranscripts(data.memos),
    updatedAt: now,
  };
}
