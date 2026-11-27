import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

/**
 * A named, versioned prompt. Never edit a published version in place: copy it
 * to a new id (extract.v2, ...) so eval baselines and prod logs stay
 * comparable. Variant ids look like `<prompt>@<provider>:<model>`.
 */
export type ExtractPrompt = {
  id: string;
  kind: "extract";
  messages(transcript: string): ChatCompletionMessageParam[];
};

export type MergePrompt = {
  id: string;
  kind: "merge";
  messages(existingSummary: string, transcript: string): ChatCompletionMessageParam[];
};
