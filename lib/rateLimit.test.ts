import { afterEach, describe, expect, it } from "vitest";
import {
  checkAiLimits,
  checkSignInLimit,
  getLimiter,
  getRules,
  MemoryLimiter,
  resetLimiterCache,
} from "./rateLimit";

afterEach(() => resetLimiterCache());

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("getRules", () => {
  it("defaults to moderate limits, counted as 2 calls per memo", () => {
    const rules = getRules({});
    expect(rules.ai.session.map((r) => r.limit)).toEqual([40, 120]);
    expect(rules.ai.ip.map((r) => r.limit)).toEqual([80, 240]);
    expect(rules.ai.global.limit).toBe(1000);
    expect(rules.signIn.limit).toBe(10);
    expect(rules.ai.session[0].message).toBe("You've reached the limit of 20 memos per hour.");
  });

  it("honours env overrides and ignores junk", () => {
    const rules = getRules({
      RATE_LIMIT_MEMOS_PER_HOUR: "5",
      RATE_LIMIT_MEMOS_PER_DAY: "nope",
      RATE_LIMIT_APP_MEMOS_PER_DAY: "100",
      RATE_LIMIT_SIGNIN_PER_15_MIN: "-3",
    });
    expect(rules.ai.session.map((r) => r.limit)).toEqual([10, 120]);
    expect(rules.ai.global.limit).toBe(200);
    expect(rules.signIn.limit).toBe(10);
  });
});

describe("MemoryLimiter", () => {
  it("counts per key within a fixed window and resets after it", async () => {
    const c = clock();
    const limiter = new MemoryLimiter(c.now);
    const rule = { name: "r", limit: 2, windowMs: 1000, message: "m" };

    expect((await limiter.limit(rule, "a")).success).toBe(true);
    expect((await limiter.limit(rule, "a")).success).toBe(true);
    expect(await limiter.limit(rule, "a")).toEqual({ success: false, remaining: 0, reset: 1000 });
    expect((await limiter.limit(rule, "b")).success).toBe(true);

    c.advance(1000);
    expect((await limiter.limit(rule, "a")).success).toBe(true);
  });
});

describe("checkAiLimits", () => {
  const rules = getRules({ RATE_LIMIT_MEMOS_PER_HOUR: "1", RATE_LIMIT_APP_MEMOS_PER_DAY: "3" });

  it("blocks a session after its hourly limit, with a retry time", async () => {
    const c = clock();
    const limiter = new MemoryLimiter(c.now);
    const who = { sessionId: "s1", ip: "1.1.1.1" };

    expect(await checkAiLimits(limiter, who, rules, c.now())).toEqual({ ok: true });
    expect(await checkAiLimits(limiter, who, rules, c.now())).toEqual({ ok: true });
    c.advance(30 * 60 * 1000);
    expect(await checkAiLimits(limiter, who, rules, c.now())).toEqual({
      ok: false,
      rule: "session-hour",
      message: "You've reached the limit of 1 memos per hour. Try again in about 30 minutes.",
      retryAfterSeconds: 1800,
    });
  });

  it("limits by IP when there's no session (gate off)", async () => {
    const limiter = new MemoryLimiter(() => 0);
    const who = { ip: "1.1.1.1" };
    for (let i = 0; i < 4; i++) expect((await checkAiLimits(limiter, who, rules, 0)).ok).toBe(true);
    expect(await checkAiLimits(limiter, who, rules, 0)).toMatchObject({ ok: false, rule: "ip-hour" });
  });

  it("caps the whole app per day across everyone", async () => {
    const limiter = new MemoryLimiter(() => 0);
    for (let i = 0; i < 6; i++) {
      expect((await checkAiLimits(limiter, { sessionId: `s${i}`, ip: `ip${i}` }, rules, 0)).ok).toBe(true);
    }
    expect(await checkAiLimits(limiter, { sessionId: "new", ip: "new" }, rules, 0)).toMatchObject({
      ok: false,
      rule: "app-day",
      message: expect.stringMatching(/daily limit.*about 24 hours/),
    });
  });
});

describe("checkSignInLimit", () => {
  it("allows 10 attempts per IP per 15 minutes", async () => {
    const limiter = new MemoryLimiter(() => 0);
    const rules = getRules({});
    for (let i = 0; i < 10; i++) expect((await checkSignInLimit(limiter, "ip", rules, 0)).ok).toBe(true);
    expect(await checkSignInLimit(limiter, "ip", rules, 0)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/Too many sign-in attempts/),
      retryAfterSeconds: 900,
    });
  });
});

describe("getLimiter", () => {
  it("uses Upstash when configured, memory locally, and fails closed on Vercel", () => {
    const upstash = getLimiter({
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "t",
    });
    expect(upstash.state === "ok" && upstash.limiter.kind).toBe("upstash");

    const local = getLimiter({});
    expect(local.state === "ok" && local.limiter.kind).toBe("memory");

    expect(getLimiter({ VERCEL_ENV: "production" })).toMatchObject({
      state: "misconfigured",
      reason: expect.stringMatching(/UPSTASH_REDIS_REST_URL/),
    });
  });

  it("reuses the same in-memory limiter across calls", () => {
    expect(getLimiter({})).toBe(getLimiter({}));
  });
});
