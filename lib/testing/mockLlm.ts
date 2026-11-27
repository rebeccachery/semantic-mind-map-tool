import { APIError } from "openai";
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
} from "openai/resources/chat/completions";
import type { ChatClient } from "../llm";

/** A scripted reply: a string (message content), an object (JSON-encoded), or an error. */
export type MockReply = string | object | Error | null;

/**
 * A fake chat client that returns the given replies in order and records
 * every request. Shared by unit tests and, later, the eval harness tests.
 */
export function mockChatClient(replies: MockReply[]): ChatClient & {
  calls: ChatCompletionCreateParamsNonStreaming[];
} {
  const queue = [...replies];
  const calls: ChatCompletionCreateParamsNonStreaming[] = [];
  return {
    calls,
    chat: {
      completions: {
        async create(body) {
          calls.push(body);
          if (queue.length === 0) throw new Error("mockChatClient: no replies left");
          const next = queue.shift()!;
          if (next instanceof Error) throw next;
          const content =
            next === null || typeof next === "string" ? next : JSON.stringify(next);
          return {
            id: `mock-${calls.length}`,
            object: "chat.completion",
            created: 0,
            model: body.model,
            choices: [
              {
                index: 0,
                finish_reason: "stop",
                logprobs: null,
                message: { role: "assistant", content, refusal: null },
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          } satisfies ChatCompletion;
        },
      },
    },
  };
}

export function apiError(status: number, message: string, code?: string): APIError {
  return new APIError(
    status,
    { message, ...(code ? { code } : {}) },
    message,
    new Headers()
  );
}
