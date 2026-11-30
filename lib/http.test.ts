import { APIConnectionTimeoutError } from "openai";
import { describe, expect, it, vi } from "vitest";
import { AppError, StructuredOutputError, toPublicError } from "./errors";
import { handleRoute, readJson } from "./http";
import { ConfigError } from "./llm";
import { ExtractRequestSchema, MAX_TRANSCRIPT_CHARS, MergeRequestSchema } from "./schemas";
import { apiError } from "./testing/mockLlm";

function jsonRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://test/api", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function statusOf(promise: Promise<unknown>) {
  try {
    await promise;
    return "ok";
  } catch (e) {
    return e instanceof AppError ? `${e.status} ${e.code}` : String(e);
  }
}

describe("readJson", () => {
  it("parses and trims valid input", async () => {
    await expect(readJson(jsonRequest({ text: "  hi  " }), ExtractRequestSchema)).resolves.toEqual({
      text: "hi",
    });
  });

  it("rejects bad input with 4xx codes", async () => {
    expect(await statusOf(readJson(jsonRequest("{nope"), ExtractRequestSchema))).toBe(
      "400 invalid_json"
    );
    expect(await statusOf(readJson(jsonRequest({}), ExtractRequestSchema))).toBe(
      "400 invalid_request"
    );
    expect(await statusOf(readJson(jsonRequest({ text: "   " }), ExtractRequestSchema))).toBe(
      "400 invalid_request"
    );
    expect(
      await statusOf(
        readJson(jsonRequest({ text: "x".repeat(MAX_TRANSCRIPT_CHARS + 1) }), ExtractRequestSchema)
      )
    ).toBe("413 input_too_large");
    expect(
      await statusOf(
        readJson(jsonRequest({ text: "hi" }, { "content-length": "99999999" }), ExtractRequestSchema)
      )
    ).toBe("413 body_too_large");
    expect(await statusOf(readJson(jsonRequest({ text: "hi" }), ExtractRequestSchema, 5))).toBe(
      "413 body_too_large"
    );
  });

  it("keeps the prototype's message for merges without an existing map", async () => {
    for (const body of [{ text: "hi" }, { text: "hi", existing: { nodes: [] } }]) {
      await expect(readJson(jsonRequest(body), MergeRequestSchema)).rejects.toThrow(
        /use \/api\/extract for the first memo/
      );
    }
  });

  it("defaults missing existing edges", async () => {
    const parsed = await readJson(
      jsonRequest({ text: "hi", existing: { nodes: [{ id: "a", label: "A" }] } }),
      MergeRequestSchema
    );
    expect(parsed.existing.edges).toEqual([]);
  });
});

describe("toPublicError", () => {
  it.each([
    [new ConfigError("LLM_API_KEY is not set"), 500, "server_misconfigured"],
    [new StructuredOutputError("bad", "{}"), 502, "invalid_model_output"],
    [new APIConnectionTimeoutError(), 504, "upstream_timeout"],
    [apiError(429, "slow down"), 429, "upstream_rate_limited"],
    [apiError(401, "Invalid API Key gsk_secret"), 502, "upstream_error"],
    [new Error("boom"), 500, "internal_error"],
  ])("maps %s", (error, status, code) => {
    const mapped = toPublicError(error);
    expect(mapped.status).toBe(status);
    expect(mapped.code).toBe(code);
    expect(mapped.publicMessage).not.toMatch(/gsk_|API_KEY|boom/);
  });
});

describe("handleRoute", () => {
  const logger = () => ({ info: vi.fn(), error: vi.fn() });

  it("adds a request id and logs one line", async () => {
    const log = logger();
    const res = await handleRoute(
      "test",
      async (add) => {
        add({ chars: 3 });
        return Response.json({ ok: true });
      },
      log
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toMatch(/[0-9a-f-]{36}/);
    expect(JSON.parse(log.info.mock.calls[0][0])).toMatchObject({
      route: "test",
      status: 200,
      chars: 3,
    });
  });

  it("returns safe errors and logs upstream details server-side", async () => {
    const log = logger();
    const res = await handleRoute(
      "test",
      async () => {
        throw apiError(401, "Invalid API Key gsk_secret");
      },
      log
    );
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toMatchObject({ code: "upstream_error" });
    expect(body.requestId).toBe(res.headers.get("x-request-id"));
    expect(JSON.stringify(body)).not.toContain("gsk_secret");
    expect(log.error.mock.calls[0][0]).toContain("Invalid API Key");
  });

  it("passes 4xx AppErrors through without error-level logs", async () => {
    const log = logger();
    const res = await handleRoute(
      "test",
      async () => {
        throw new AppError(400, "invalid_request", "Missing 'text' in request body.");
      },
      log
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Missing 'text' in request body." });
    expect(log.error).not.toHaveBeenCalled();
  });
});
