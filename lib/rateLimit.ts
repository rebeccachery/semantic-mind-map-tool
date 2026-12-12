import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { isDeployed } from "./access";

/**
 * Rate limits for AI requests and sign-in attempts.
 *
 * Counters live in Upstash Redis (UPSTASH_REDIS_REST_URL / _TOKEN) so every
 * serverless instance shares them. Without Upstash, an in-memory limiter is
 * used locally and in CI; on Vercel that fails closed instead.
 *
 * One memo makes two AI calls (transcribe + extract/merge), so per-memo
 * limits are enforced as twice as many calls.
 */

type Env = Record<string, string | undefined>;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const CALLS_PER_MEMO = 2;

export type Rule = {
  /** Stable name, used in Redis keys and logs. */
  name: string;
  /** Allowed calls per window. */
  limit: number;
  windowMs: number;
  /** Message for the user when this rule blocks them. */
  message: string;
};

export type LimitResult = { success: boolean; remaining: number; reset: number };

export interface Limiter {
  readonly kind: "upstash" | "memory";
  limit(rule: Rule, key: string): Promise<LimitResult>;
}

function positiveInt(env: Env, key: string, fallback: number): number {
  const n = Number(env[key]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Default limits ("moderate"); each can be overridden by env var. */
export function getRules(env: Env = process.env) {
  const perHour = positiveInt(env, "RATE_LIMIT_MEMOS_PER_HOUR", 20);
  const perDay = positiveInt(env, "RATE_LIMIT_MEMOS_PER_DAY", 60);
  const appPerDay = positiveInt(env, "RATE_LIMIT_APP_MEMOS_PER_DAY", 500);
  const signIns = positiveInt(env, "RATE_LIMIT_SIGNIN_PER_15_MIN", 10);

  return {
    ai: {
      session: [
        {
          name: "session-hour",
          limit: perHour * CALLS_PER_MEMO,
          windowMs: HOUR,
          message: `You've reached the limit of ${perHour} memos per hour.`,
        },
        {
          name: "session-day",
          limit: perDay * CALLS_PER_MEMO,
          windowMs: DAY,
          message: `You've reached the limit of ${perDay} memos per day.`,
        },
      ],
      // Looser than per-session (people can share an IP), but stops someone
      // signing in again and again to get fresh sessions.
      ip: [
        {
          name: "ip-hour",
          limit: perHour * CALLS_PER_MEMO * 2,
          windowMs: HOUR,
          message: "Too many memos from your network this hour.",
        },
        {
          name: "ip-day",
          limit: perDay * CALLS_PER_MEMO * 2,
          windowMs: DAY,
          message: "Too many memos from your network today.",
        },
      ],
      global: {
        name: "app-day",
        limit: appPerDay * CALLS_PER_MEMO,
        windowMs: DAY,
        message: "The app has reached its daily limit. Please try again tomorrow.",
      },
    },
    signIn: {
      name: "signin-15min",
      limit: signIns,
      windowMs: 15 * 60 * 1000,
      message: "Too many sign-in attempts. Please wait a few minutes and try again.",
    },
  } satisfies Record<string, unknown>;
}

/** Fixed-window counters in process memory. For local dev, CI and tests. */
export class MemoryLimiter implements Limiter {
  readonly kind = "memory";
  private windows = new Map<string, { count: number; reset: number }>();

  constructor(private now: () => number = Date.now) {}

  async limit(rule: Rule, key: string): Promise<LimitResult> {
    const id = `${rule.name}:${key}`;
    const now = this.now();
    let w = this.windows.get(id);
    if (!w || w.reset <= now) {
      w = { count: 0, reset: now + rule.windowMs };
      this.windows.set(id, w);
    }
    w.count++;
    return { success: w.count <= rule.limit, remaining: Math.max(0, rule.limit - w.count), reset: w.reset };
  }
}

/** Sliding windows in Upstash Redis, shared by all instances. */
export class UpstashLimiter implements Limiter {
  readonly kind = "upstash";
  private limiters = new Map<string, Ratelimit>();

  constructor(private redis: Redis) {}

  async limit(rule: Rule, key: string): Promise<LimitResult> {
    const cacheKey = `${rule.name}:${rule.limit}:${rule.windowMs}`;
    let limiter = this.limiters.get(cacheKey);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(rule.limit, `${Math.round(rule.windowMs / 1000)} s`),
        prefix: `sam:rl:${rule.name}`,
        // If Redis is unreachable, let requests through after 2 s rather
        // than taking the app down; the daily app cap still bounds cost.
        timeout: 2000,
      });
      this.limiters.set(cacheKey, limiter);
    }
    const { success, remaining, reset } = await limiter.limit(key);
    return { success, remaining, reset };
  }
}

export type LimiterSetup =
  | { state: "ok"; limiter: Limiter }
  | { state: "misconfigured"; reason: string };

let cached: { key: string; setup: LimiterSetup } | undefined;

export function getLimiter(env: Env = process.env): LimiterSetup {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const key = `${url ?? ""}\0${token ? "t" : ""}\0${isDeployed(env)}`;
  if (cached?.key === key) return cached.setup;

  let setup: LimiterSetup;
  if (url && token) {
    setup = { state: "ok", limiter: new UpstashLimiter(new Redis({ url, token })) };
  } else if (isDeployed(env)) {
    setup = {
      state: "misconfigured",
      reason: "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not set on this deployment.",
    };
  } else {
    setup = { state: "ok", limiter: new MemoryLimiter() };
  }
  cached = { key, setup };
  return setup;
}

/** For tests. */
export function resetLimiterCache(): void {
  cached = undefined;
}

export type LimitCheck =
  | { ok: true }
  | { ok: false; rule: string; message: string; retryAfterSeconds: number };

function blocked(rule: Rule, result: LimitResult, now: number): LimitCheck {
  const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - now) / 1000));
  const minutes = Math.ceil(retryAfterSeconds / 60);
  const wait =
    minutes >= 90 ? `${Math.round(minutes / 60)} hours` : `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return { ok: false, rule: rule.name, message: `${rule.message} Try again in about ${wait}.`, retryAfterSeconds };
}

/**
 * Counts one AI call against the caller's session, IP and the whole app.
 * Per-person rules are checked first, so one heavy user can't burn the app's
 * daily budget once they're over their own limit.
 */
export async function checkAiLimits(
  limiter: Limiter,
  who: { sessionId?: string; ip: string },
  rules = getRules(),
  now = Date.now()
): Promise<LimitCheck> {
  const personal: [Rule, string][] = [
    ...(who.sessionId ? rules.ai.session.map((r) => [r, `s:${who.sessionId}`] as [Rule, string]) : []),
    ...rules.ai.ip.map((r) => [r, `ip:${who.ip}`] as [Rule, string]),
  ];
  for (const [rule, key] of personal) {
    const result = await limiter.limit(rule, key);
    if (!result.success) return blocked(rule, result, now);
  }
  const global = await limiter.limit(rules.ai.global, "all");
  if (!global.success) return blocked(rules.ai.global, global, now);
  return { ok: true };
}

export async function checkSignInLimit(
  limiter: Limiter,
  ip: string,
  rules = getRules(),
  now = Date.now()
): Promise<LimitCheck> {
  const result = await limiter.limit(rules.signIn, `ip:${ip}`);
  return result.success ? { ok: true } : blocked(rules.signIn, result, now);
}
