import { z } from "zod";

/**
 * One zod schema per payload. Model-output schemas double as the JSON Schema
 * sent for strict structured output (see lib/structured.ts), so the wire
 * contract and local validation can't drift apart.
 */

// ---- Limits ---------------------------------------------------------------

/** ~25 minutes of speech. Longer transcripts cost a lot and map poorly. */
export const MAX_TRANSCRIPT_CHARS = 20_000;
export const MAX_LABEL_CHARS = 200;
export const MAX_ID_CHARS = 200;
export const MAX_EXISTING_NODES = 500;
export const MAX_EXISTING_EDGES = 2_000;
/** Upper bound for JSON request bodies, checked before parsing. */
export const MAX_JSON_BODY_BYTES = 1_000_000;

// ---- Model output ---------------------------------------------------------

export const ModelNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  isRoot: z.boolean(),
});

export const ModelEdgeSchema = z.object({
  source: z.string(),
  target: z.string(),
  /** Empty string when the relationship isn't worth naming. */
  label: z.string(),
});

export const ModelMapSchema = z.object({
  nodes: z.array(ModelNodeSchema).min(2),
  edges: z.array(ModelEdgeSchema),
});

export const ModelDeltaSchema = z.object({
  nodes: z.array(ModelNodeSchema),
  edges: z.array(ModelEdgeSchema),
});

export type ModelNode = z.infer<typeof ModelNodeSchema>;
export type ModelEdge = z.infer<typeof ModelEdgeSchema>;
export type ModelMap = z.infer<typeof ModelMapSchema>;
export type ModelDelta = z.infer<typeof ModelDeltaSchema>;

// ---- Requests -------------------------------------------------------------

const TranscriptSchema = z
  .string({ error: "Missing 'text' in request body." })
  .trim()
  .min(1, "Missing 'text' in request body.")
  .max(
    MAX_TRANSCRIPT_CHARS,
    `Transcript is too long (max ${MAX_TRANSCRIPT_CHARS.toLocaleString("en-US")} characters).`
  );

export const ExtractRequestSchema = z.object({ text: TranscriptSchema });

export const ExistingNodeSchema = z.object({
  id: z.string().min(1).max(MAX_ID_CHARS),
  label: z.string().max(MAX_LABEL_CHARS),
  isRoot: z.boolean().optional(),
});

export const ExistingEdgeSchema = z.object({
  source: z.string().max(MAX_ID_CHARS),
  target: z.string().max(MAX_ID_CHARS),
  label: z.string().max(MAX_LABEL_CHARS).optional(),
});

export const MergeRequestSchema = z.object({
  text: TranscriptSchema,
  existing: z.object(
    {
      nodes: z
        .array(ExistingNodeSchema)
        .min(1, "Missing 'existing.nodes' — use /api/extract for the first memo.")
        .max(MAX_EXISTING_NODES, `Map is too large (max ${MAX_EXISTING_NODES} nodes).`),
      edges: z
        .array(ExistingEdgeSchema)
        .max(MAX_EXISTING_EDGES, `Map is too large (max ${MAX_EXISTING_EDGES} edges).`)
        .default([]),
    },
    { error: "Missing 'existing.nodes' — use /api/extract for the first memo." }
  ),
});

export type ExistingNode = z.infer<typeof ExistingNodeSchema>;
export type ExistingEdge = z.infer<typeof ExistingEdgeSchema>;
