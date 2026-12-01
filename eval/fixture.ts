import { z } from "zod";

/**
 * Gold fixture format for the eval harness (eval/fixtures/<id>.json).
 *
 * - Gold node ids are local to the fixture. The root is referenced as "root".
 * - `importance: "required"` nodes count toward recall; "optional" nodes
 *   neither reward nor penalize a prediction that includes them.
 * - `forbidden` lists hallucination traps: ideas a careless model might add
 *   that the transcript does not support.
 * - Merge fixtures carry the map that exists before the new memo; their gold
 *   `nodes` are the ideas the merge should ADD, and `duplicates` names the
 *   existing nodes the memo re-mentions (which must not be re-added).
 */

export const ROOT_ID = "root";

/** The coverage matrix from the eval plan. Add tags here, not ad hoc. */
export const FIXTURE_TAGS = [
  "single-topic",
  "multi-topic",
  "rambling",
  "very-short",
  "long",
  "enumerated-list",
  "decisions-questions",
  "self-correction",
  "asr-noise",
  "off-topic",
  "merge",
] as const;

const Id = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ids must be lowercase slugs (a-z, 0-9, hyphens)");
const Label = z.string().trim().min(1).max(80);
const Importance = z.enum(["required", "optional"]);

export const GoldRootSchema = z.strictObject({
  label: Label,
  aliases: z.array(Label).default([]),
});

export const GoldNodeSchema = z.strictObject({
  id: Id,
  label: Label,
  aliases: z.array(Label).default([]),
  importance: Importance,
});

export const GoldEdgeSchema = z.strictObject({
  source: Id,
  target: Id,
  /** false: either direction counts as a match. */
  directed: z.boolean().default(false),
  importance: Importance,
});

export const ReviewSchema = z.strictObject({
  by: z.string().trim().min(1),
  /** ISO date, e.g. 2026-11-20. */
  on: z.iso.date(),
});

const Common = {
  $schema: z.string().optional(),
  id: Id,
  tags: z.array(z.enum(FIXTURE_TAGS)).min(1),
  transcript: z.string().trim().min(1),
  nodes: z.array(GoldNodeSchema),
  edges: z.array(GoldEdgeSchema).default([]),
  forbidden: z.array(Label).default([]),
  notes: z.string().optional(),
  /** Owner sign-off. Unreviewed gold only measures agreement with its drafter. */
  review: ReviewSchema.nullable().default(null),
};

export const ExtractFixtureSchema = z.strictObject({
  ...Common,
  kind: z.literal("extract"),
  root: GoldRootSchema,
});

export const MergeFixtureSchema = z.strictObject({
  ...Common,
  kind: z.literal("merge"),
  existing: z.strictObject({
    nodes: z
      .array(z.strictObject({ id: Id, label: Label, isRoot: z.boolean().default(false) }))
      .min(1),
    edges: z.array(z.strictObject({ source: Id, target: Id, label: z.string().optional() })).default([]),
  }),
  duplicates: z.array(Id).default([]),
});

export const FixtureSchema = z.discriminatedUnion("kind", [
  ExtractFixtureSchema,
  MergeFixtureSchema,
]);

export type Fixture = z.infer<typeof FixtureSchema>;
export type ExtractFixture = z.infer<typeof ExtractFixtureSchema>;
export type MergeFixture = z.infer<typeof MergeFixtureSchema>;

/** JSON Schema for editors (`"$schema": "../fixture.schema.json"`). */
export function fixtureJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(FixtureSchema, { target: "draft-7", io: "input" }) as Record<
    string,
    unknown
  >;
}

export type ValidationResult = {
  fixture?: Fixture;
  errors: string[];
  warnings: string[];
};

function norm(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Validates shape, then the rules JSON Schema can't express: unique ids,
 * edges between known nodes, no label collisions, traps that don't collide
 * with gold, and the file name matching the id.
 */
export function validateFixture(value: unknown, fileName?: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parsed = FixtureSchema.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.length ? issue.path.join(".") : "(root)";
      errors.push(`${path}: ${issue.message}`);
    }
    return { errors, warnings };
  }
  const f = parsed.data;

  if (fileName && fileName.replace(/\.json$/, "") !== f.id) {
    errors.push(`id "${f.id}" must match the file name "${fileName}"`);
  }

  // Node ids: unique, not the reserved root id, not clashing with existing ids.
  const existingIds = new Set(f.kind === "merge" ? f.existing.nodes.map((n) => n.id) : []);
  const goldIds = new Set<string>();
  for (const n of f.nodes) {
    if (n.id === ROOT_ID) errors.push(`nodes: "${ROOT_ID}" is reserved for the root`);
    if (goldIds.has(n.id)) errors.push(`nodes: duplicate id "${n.id}"`);
    if (existingIds.has(n.id)) errors.push(`nodes: "${n.id}" clashes with an existing node id`);
    goldIds.add(n.id);
  }

  // Labels + aliases must be unambiguous across gold nodes (and the root).
  const owner = new Map<string, string>();
  const claim = (label: string, who: string) => {
    const key = norm(label);
    const prev = owner.get(key);
    if (prev && prev !== who) errors.push(`label "${label}" is used by both ${prev} and ${who}`);
    else owner.set(key, who);
  };
  if (f.kind === "extract") {
    claim(f.root.label, ROOT_ID);
    f.root.aliases.forEach((a) => claim(a, ROOT_ID));
  }
  for (const n of f.nodes) {
    claim(n.label, n.id);
    n.aliases.forEach((a) => claim(a, n.id));
  }

  for (const trap of f.forbidden) {
    const who = owner.get(norm(trap));
    if (who) errors.push(`forbidden "${trap}" matches gold ${who}`);
  }

  if (f.kind === "merge") {
    const existingLabels = new Set(f.existing.nodes.map((n) => norm(n.label)));
    for (const n of f.nodes) {
      if (existingLabels.has(norm(n.label))) {
        errors.push(`nodes: "${n.label}" already exists in the map; list it under duplicates`);
      }
    }
    for (const d of f.duplicates) {
      if (!existingIds.has(d)) errors.push(`duplicates: "${d}" is not an existing node id`);
    }
    const roots = f.existing.nodes.filter((n) => n.isRoot);
    if (roots.length !== 1) errors.push(`existing: needs exactly one root, found ${roots.length}`);
    for (const e of f.existing.edges) {
      if (!existingIds.has(e.source) || !existingIds.has(e.target)) {
        errors.push(`existing.edges: ${e.source} -> ${e.target} references an unknown node`);
      }
    }
  }

  // Edges: known endpoints, no self-loops, no duplicates.
  const known = new Set([...goldIds, ...existingIds, ...(f.kind === "extract" ? [ROOT_ID] : [])]);
  const seen = new Set<string>();
  for (const e of f.edges) {
    const label = `${e.source} -> ${e.target}`;
    if (!known.has(e.source)) errors.push(`edges: ${label} has unknown source`);
    if (!known.has(e.target)) errors.push(`edges: ${label} has unknown target`);
    if (e.source === e.target) errors.push(`edges: ${label} is a self-loop`);
    const key = e.directed ? `${e.source}>${e.target}` : [e.source, e.target].sort().join("~");
    if (seen.has(key)) errors.push(`edges: ${label} is listed twice`);
    seen.add(key);
  }

  // Soft checks.
  if (f.kind === "extract") {
    const required = f.nodes.filter((n) => n.importance === "required").length;
    if (required === 0) warnings.push("no required nodes: recall will be undefined");
    if (f.nodes.length > 10) {
      warnings.push(`${f.nodes.length} gold nodes; the prompt asks for 4-10 ideas`);
    }
  }
  if (f.kind === "merge" && !f.tags.includes("merge")) {
    warnings.push('merge fixtures should carry the "merge" tag');
  }
  if (!f.review) warnings.push("not reviewed yet (review.by / review.on)");

  return { fixture: f, errors, warnings };
}
