import type { ExtractPrompt } from "./types";

/** The original prototype prompt, unchanged. */
const SYSTEM = `You turn a spoken voice memo transcript into a small semantic mind map.

Rules:
- Pick exactly one ROOT node that summarizes the overall topic in 2-5 words.
- Add 4 to 10 IDEA nodes for the most important concepts, plans, questions, or decisions in the memo.
- Each node label must be 2-5 words, in title case, with no trailing punctuation.
- Connect ideas to the root or to each other when they are clearly related; aim for a tree-like shape with a few cross-links allowed.
- Optional edge labels should be 1-3 words describing the relationship (e.g. "supports", "blocks", "example of"). Omit when not informative.
- Node ids must be short slugs (lowercase, hyphens). Edge sources/targets must reference existing node ids.
- Do not invent content not implied by the transcript.`;

export const extractV1: ExtractPrompt = {
  id: "extract.v1",
  kind: "extract",
  messages: (transcript) => [
    { role: "system", content: SYSTEM },
    { role: "user", content: `Transcript:\n"""\n${transcript}\n"""` },
  ],
};
