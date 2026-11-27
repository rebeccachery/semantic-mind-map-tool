import { extractV1 } from "./extract.v1";
import { mergeV1 } from "./merge.v1";
import type { ExtractPrompt, MergePrompt } from "./types";

export type { ExtractPrompt, MergePrompt } from "./types";

export const EXTRACT_PROMPTS: Record<string, ExtractPrompt> = {
  [extractV1.id]: extractV1,
};

export const MERGE_PROMPTS: Record<string, MergePrompt> = {
  [mergeV1.id]: mergeV1,
};

/** Production defaults. Override with EXTRACT_PROMPT / MERGE_PROMPT. */
export const DEFAULT_EXTRACT_PROMPT = extractV1.id;
export const DEFAULT_MERGE_PROMPT = mergeV1.id;

function pick<T>(registry: Record<string, T>, id: string, kind: string): T {
  const prompt = registry[id];
  if (!prompt) {
    const known = Object.keys(registry).join(", ");
    throw new Error(`Unknown ${kind} prompt "${id}". Known: ${known}.`);
  }
  return prompt;
}

export function getExtractPrompt(
  id = process.env.EXTRACT_PROMPT?.trim() || DEFAULT_EXTRACT_PROMPT
): ExtractPrompt {
  return pick(EXTRACT_PROMPTS, id, "extract");
}

export function getMergePrompt(
  id = process.env.MERGE_PROMPT?.trim() || DEFAULT_MERGE_PROMPT
): MergePrompt {
  return pick(MERGE_PROMPTS, id, "merge");
}
