import { APIError } from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { z } from "zod";
import { StructuredOutputError } from "./errors";
import type { ChatClient, ReasoningEffort } from "./llm";

/**
 * Structured JSON output that works across OpenAI-compatible providers.
 *
 * 1. Ask for strict `json_schema` output.
 * 2. If the provider/model rejects that (unsupported, or its own schema
 *    validation fails), switch to `json_object` mode with the schema spelled
 *    out in the prompt.
 * 3. Always validate locally with the same zod schema. If the reply is
 *    invalid, send one repair request with the validation errors.
 *
 * Models known to reject `json_schema` are remembered for the process
 * lifetime, so later calls skip the wasted request.
 */

export type StructuredMode = "json_schema" | "json_object";

export type StructuredRequest<T> = {
  client: ChatClient;
  model: string;
  /** Used as the json_schema name. Letters, digits, _ and - only. */
  name: string;
  schema: z.ZodType<T>;
  messages: ChatCompletionMessageParam[];
  temperature?: number;
  reasoningEffort?: ReasoningEffort;
  /** Force a mode, e.g. to test json_object behaviour in evals. */
  mode?: StructuredMode;
  /** Cache key for the capability memory. Defaults to the model name. */
  capabilityKey?: string;
};

export type StructuredMeta = {
  mode: StructuredMode;
  /** True when strict json_schema was attempted and abandoned. */
  fallbackUsed: boolean;
  /** True when a repair request was needed to get valid output. */
  repaired: boolean;
  usage: { promptTokens: number; completionTokens: number };
};

export type StructuredResult<T> = { data: T; meta: StructuredMeta };

const unsupportedJsonSchema = new Set<string>();

/** For tests. */
export function resetStructuredCapabilities(): void {
  unsupportedJsonSchema.clear();
}

/** JSON Schema for a zod schema, in the shape strict mode expects. */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, {
    target: "draft-7",
    io: "output",
  }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/**
 * Whether an API error means "this model can't do strict json_schema" rather
 * than a real failure. Covers unsupported-feature 400s and provider-side
 * schema validation failures (e.g. Groq's `json_validate_failed`).
 */
export function isJsonSchemaRejection(e: unknown): boolean {
  if (!(e instanceof APIError) || e.status !== 400) return false;
  const text = `${e.message} ${e.code ?? ""} ${JSON.stringify(e.error ?? "")}`
    .toLowerCase();
  return (
    text.includes("json_schema") ||
    text.includes("response_format") ||
    text.includes("json_validate_failed") ||
    text.includes("does not match the expected schema") ||
    text.includes("structured output")
  );
}

function jsonObjectInstruction(schema: Record<string, unknown>): string {
  return [
    "Respond with a single JSON object and nothing else: no prose, no code fences.",
    "The JSON must match this JSON Schema exactly (every listed property is required):",
    JSON.stringify(schema),
  ].join("\n");
}

/** Pulls a JSON object out of a reply that may be wrapped in fences or prose. */
export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      // fall through
    }
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return JSON.parse(trimmed.slice(start, end + 1));
  }
  throw new SyntaxError("No JSON object found in model output.");
}

type Attempt<T> =
  | { ok: true; data: T; raw: string }
  | { ok: false; raw: string; problem: string };

function check<T>(raw: string | null | undefined, schema: z.ZodType<T>): Attempt<T> {
  if (!raw || !raw.trim()) {
    return { ok: false, raw: raw ?? "", problem: "The response was empty." };
  }
  let value: unknown;
  try {
    value = extractJson(raw);
  } catch {
    return { ok: false, raw, problem: "The response was not valid JSON." };
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      raw,
      problem: `The JSON did not match the schema:\n${z.prettifyError(parsed.error)}`,
    };
  }
  return { ok: true, data: parsed.data, raw };
}

export async function completeStructured<T>(
  req: StructuredRequest<T>
): Promise<StructuredResult<T>> {
  const jsonSchema = toStrictJsonSchema(req.schema);
  const capabilityKey = req.capabilityKey ?? req.model;
  const usage = { promptTokens: 0, completionTokens: 0 };

  let mode: StructuredMode =
    req.mode ??
    (unsupportedJsonSchema.has(capabilityKey) ? "json_object" : "json_schema");
  // A cached "unsupported" verdict still counts as a fallback for reporting.
  let fellBack = mode === "json_object" && req.mode !== "json_object";

  const baseMessages = (): ChatCompletionMessageParam[] =>
    mode === "json_object"
      ? [
          ...req.messages,
          { role: "system", content: jsonObjectInstruction(jsonSchema) },
        ]
      : [...req.messages];

  async function call(messages: ChatCompletionMessageParam[]) {
    const completion = await req.client.chat.completions.create({
      model: req.model,
      messages,
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      ...(req.reasoningEffort ? { reasoning_effort: req.reasoningEffort } : {}),
      response_format:
        mode === "json_schema"
          ? {
              type: "json_schema",
              json_schema: { name: req.name, strict: true, schema: jsonSchema },
            }
          : { type: "json_object" },
    });
    usage.promptTokens += completion.usage?.prompt_tokens ?? 0;
    usage.completionTokens += completion.usage?.completion_tokens ?? 0;
    return completion.choices[0]?.message?.content;
  }

  let messages = baseMessages();
  let raw: string | null | undefined;
  try {
    raw = await call(messages);
  } catch (e) {
    if (mode !== "json_schema" || req.mode === "json_schema" || !isJsonSchemaRejection(e)) {
      throw e;
    }
    unsupportedJsonSchema.add(capabilityKey);
    mode = "json_object";
    fellBack = true;
    messages = baseMessages();
    raw = await call(messages);
  }

  const first = check(raw, req.schema);
  if (first.ok) {
    return {
      data: first.data,
      meta: { mode, fallbackUsed: fellBack, repaired: false, usage },
    };
  }

  // One repair attempt: show the model its reply and what was wrong with it.
  const repairMessages: ChatCompletionMessageParam[] = [
    ...messages,
    { role: "assistant", content: first.raw || "(empty)" },
    {
      role: "user",
      content: `${first.problem}\n\nReturn only the corrected JSON object.`,
    },
  ];
  let repairedRaw: string | null | undefined;
  try {
    repairedRaw = await call(repairMessages);
  } catch (e) {
    if (isJsonSchemaRejection(e)) {
      throw new StructuredOutputError(first.problem, first.raw);
    }
    throw e;
  }
  const second = check(repairedRaw, req.schema);
  if (!second.ok) {
    throw new StructuredOutputError(second.problem, second.raw);
  }
  return {
    data: second.data,
    meta: { mode, fallbackUsed: fellBack, repaired: true, usage },
  };
}
