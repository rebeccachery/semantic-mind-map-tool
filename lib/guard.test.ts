import { describe, expect, it } from "vitest";
import { ACCESS_COOKIE, codeId, createSessionToken } from "./access";
import { AppError } from "./errors";
import { guardAiRequest } from "./guard";
import { MemoryLimiter } from "./rateLimit";

const SECRET = "s".repeat(32);
const gated = { ACCESS_CODES: "alpha-123", ACCESS_SECRET: SECRET, RATE_LIMIT_MEMOS_PER_HOUR: "1" };

function request(cookie?: string) {
  return new Request("http://test/api/extract", {
    method: "POST",
    headers: { "x-real-ip": "9.9.9.9", ...(cookie ? { cookie: `${ACCESS_COOKIE}=${cookie}` } : {}) },
  });
}

async function failure(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof AppError ? { status: e.status, code: e.code, headers: e.headers } : e;
  }
}

describe("guardAiRequest", () => {
  it("lets requests through when the gate is off (local/CI)", async () => {
    const limiter = { state: "ok" as const, limiter: new MemoryLimiter() };
    await expect(guardAiRequest(request(), {}, limiter)).resolves.toEqual({ ip: "9.9.9.9" });
  });

  it("requires a valid session when the gate is on", async () => {
    const limiter = { state: "ok" as const, limiter: new MemoryLimiter() };
    expect(await failure(guardAiRequest(request(), gated, limiter))).toMatchObject({
      status: 401,
      code: "access_required",
    });
    expect(await failure(guardAiRequest(request("forged.token"), gated, limiter))).toMatchObject({
      status: 401,
    });

    const { token, session } = await createSessionToken(SECRET, await codeId("alpha-123"));
    await expect(guardAiRequest(request(token), gated, limiter)).resolves.toEqual({
      sessionId: session.sid,
      ip: "9.9.9.9",
    });
  });

  it("returns 429 with Retry-After once the session's limit is used", async () => {
    const limiter = { state: "ok" as const, limiter: new MemoryLimiter() };
    const { token } = await createSessionToken(SECRET, await codeId("alpha-123"));
    await guardAiRequest(request(token), gated, limiter);
    await guardAiRequest(request(token), gated, limiter);
    const result = await failure(guardAiRequest(request(token), gated, limiter));
    expect(result).toMatchObject({ status: 429, code: "rate_limited" });
    expect(Number((result as { headers: Record<string, string> }).headers["retry-after"])).toBeGreaterThan(0);
  });

  it("fails closed on a deployment missing its config", async () => {
    const memory = { state: "ok" as const, limiter: new MemoryLimiter() };
    expect(
      await failure(guardAiRequest(request(), { VERCEL_ENV: "production" }, memory))
    ).toMatchObject({ status: 503, code: "access_misconfigured" });

    const { token } = await createSessionToken(SECRET, await codeId("alpha-123"));
    expect(
      await failure(
        guardAiRequest(request(token), { ...gated, VERCEL_ENV: "production" }, {
          state: "misconfigured",
          reason: "no upstash",
        })
      )
    ).toMatchObject({ status: 503, code: "rate_limit_misconfigured" });
  });
});
