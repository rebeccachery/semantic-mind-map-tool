import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { StructuredOutputError } from "./errors";
import {
  completeStructured,
  extractJson,
  isJsonSchemaRejection,
  resetStructuredCapabilities,
  toStrictJsonSchema,
} from "./structured";
import { apiError, mockChatClient } from "./testing/mockLlm";

const Schema = z.object({ items: z.array(z.string()).min(1) });
const valid = { items: ["a", "b"] };

function run(client: ReturnType<typeof mockChatClient>, extra: object = {}) {
  return completeStructured({
    client,
    model: "test-model",
    name: "items",
    schema: Schema,
    messages: [{ role: "user", content: "list things" }],
    temperature: 0.3,
    ...extra,
  });
}

beforeEach(() => resetStructuredCapabilities());

describe("toStrictJsonSchema", () => {
  it("emits a strict-mode-compatible schema", () => {
    const json = toStrictJsonSchema(Schema);
    expect(json.$schema).toBeUndefined();
    expect(json).toMatchObject({
      type: "object",
      required: ["items"],
      additionalProperties: false,
    });
  });
});

describe("extractJson", () => {
  it("parses plain, fenced and prose-wrapped JSON", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":1} hope that helps')).toEqual({ a: 1 });
  });

  it("throws when there is no JSON", () => {
    expect(() => extractJson("nope")).toThrow();
  });
});

describe("isJsonSchemaRejection", () => {
  it("recognizes unsupported-format and provider validation 400s", () => {
    expect(
      isJsonSchemaRejection(
        apiError(400, "This model does not support response format `json_schema`.")
      )
    ).toBe(true);
    expect(
      isJsonSchemaRejection(
        apiError(400, "Generated JSON does not match the expected schema.", "json_validate_failed")
      )
    ).toBe(true);
  });

  it("ignores other errors", () => {
    expect(isJsonSchemaRejection(apiError(429, "rate limited"))).toBe(false);
    expect(isJsonSchemaRejection(apiError(400, "messages is required"))).toBe(false);
    expect(isJsonSchemaRejection(new Error("json_schema"))).toBe(false);
  });
});

describe("completeStructured", () => {
  it("uses strict json_schema when it works", async () => {
    const client = mockChatClient([valid]);
    const { data, meta } = await run(client);

    expect(data).toEqual(valid);
    expect(meta).toMatchObject({ mode: "json_schema", fallbackUsed: false, repaired: false });
    expect(meta.usage).toEqual({ promptTokens: 10, completionTokens: 5 });
    expect(client.calls[0].response_format).toMatchObject({
      type: "json_schema",
      json_schema: { name: "items", strict: true },
    });
    expect(client.calls[0].temperature).toBe(0.3);
  });

  it("falls back to json_object when json_schema is rejected, and remembers it", async () => {
    const client = mockChatClient([
      apiError(400, "This model does not support response format `json_schema`."),
      valid,
      valid,
    ]);

    const first = await run(client);
    expect(first.meta).toMatchObject({ mode: "json_object", fallbackUsed: true });
    expect(client.calls).toHaveLength(2);
    expect(client.calls[1].response_format).toEqual({ type: "json_object" });
    const instruction = client.calls[1].messages.at(-1);
    expect(instruction?.role).toBe("system");
    expect(String(instruction?.content)).toContain('"additionalProperties":false');

    // Second call skips the doomed json_schema attempt.
    const second = await run(client);
    expect(second.meta).toMatchObject({ mode: "json_object", fallbackUsed: true });
    expect(client.calls).toHaveLength(3);
    expect(client.calls[2].response_format).toEqual({ type: "json_object" });
  });

  it("falls back when the provider's own schema validation fails", async () => {
    const client = mockChatClient([
      apiError(400, "Generated JSON does not match the expected schema.", "json_validate_failed"),
      valid,
    ]);
    const { meta } = await run(client);
    expect(meta.mode).toBe("json_object");
  });

  it("repairs invalid output once, showing the model its mistake", async () => {
    const client = mockChatClient([{ items: [] }, valid]);
    const { data, meta } = await run(client);

    expect(data).toEqual(valid);
    expect(meta).toMatchObject({ mode: "json_schema", repaired: true });
    expect(meta.usage).toEqual({ promptTokens: 20, completionTokens: 10 });
    const repair = client.calls[1].messages;
    expect(repair.at(-2)).toEqual({ role: "assistant", content: '{"items":[]}' });
    expect(String(repair.at(-1)?.content)).toContain("did not match the schema");
  });

  it("repairs non-JSON replies in json_object mode", async () => {
    const client = mockChatClient(["Sure! Here are things.", "```json\n" + JSON.stringify(valid) + "\n```"]);
    const { data, meta } = await run(client, { mode: "json_object" });
    expect(data).toEqual(valid);
    expect(meta).toMatchObject({ mode: "json_object", fallbackUsed: false, repaired: true });
  });

  it("throws StructuredOutputError when the repair is invalid too", async () => {
    const client = mockChatClient([null, "still not json"]);
    await expect(run(client)).rejects.toBeInstanceOf(StructuredOutputError);
    expect(client.calls).toHaveLength(2);
  });

  it("rethrows non-schema API errors without retrying", async () => {
    const client = mockChatClient([apiError(429, "rate limited")]);
    await expect(run(client)).rejects.toMatchObject({ status: 429 });
    expect(client.calls).toHaveLength(1);
  });

  it("does not fall back when json_schema mode is forced", async () => {
    const client = mockChatClient([
      apiError(400, "This model does not support response format `json_schema`."),
    ]);
    await expect(run(client, { mode: "json_schema" })).rejects.toMatchObject({ status: 400 });
  });

  it("passes reasoning effort through when set", async () => {
    const client = mockChatClient([valid]);
    await run(client, { reasoningEffort: "low" });
    expect(client.calls[0]).toMatchObject({ reasoning_effort: "low" });
  });
});
