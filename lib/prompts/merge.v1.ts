import type { MergePrompt } from "./types";

/** The original prototype prompt, unchanged. */
const SYSTEM = `You merge a new spoken voice memo into an existing semantic mind map.

Rules:
- The existing map already has a ROOT node. Do NOT create a new root or duplicate existing ideas.
- Add ONLY new IDEA nodes for concepts in the new transcript that are not already represented in the existing map (minor wording differences count as duplicates).
- Return new nodes only in the "nodes" array. Edge sources/targets may reference existing node ids OR new node ids.
- Prefer connecting new ideas to the most related existing node when appropriate; also connect new nodes to each other when clearly related.
- Each new node label must be 2-5 words, title case, no trailing punctuation.
- New node ids must be short slugs (lowercase, hyphens). Do not reuse existing node ids.
- Optional edge labels should be 1-3 words describing the relationship. Omit when not informative.
- Do not invent content not implied by the new transcript.
- If the new transcript adds no genuinely new ideas, return empty nodes and edges arrays.`;

export const mergeV1: MergePrompt = {
  id: "merge.v1",
  kind: "merge",
  messages: (existingSummary, transcript) => [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `${existingSummary}\n\nNew transcript:\n"""\n${transcript}\n"""`,
    },
  ],
};
