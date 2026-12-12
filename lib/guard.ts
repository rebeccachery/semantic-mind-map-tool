import {
  ACCESS_COOKIE,
  clientIp,
  getAccessConfig,
  readCookie,
  verifySessionToken,
} from "./access";
import { AppError } from "./errors";
import { checkAiLimits, getLimiter, getRules, type LimiterSetup } from "./rateLimit";

type Env = Record<string, string | undefined>;

/**
 * Runs before every AI request: checks the invite-code session, then counts
 * the call against the rate limits. Throws an AppError (401, 429 or 503) to
 * stop the request. The proxy checks access too; this is the authoritative
 * check, so a matcher change can't leave the AI routes open.
 */
export async function guardAiRequest(
  req: Request,
  env: Env = process.env,
  limiterSetup: LimiterSetup = getLimiter(env)
): Promise<{ sessionId?: string; ip: string; rule?: string }> {
  const access = getAccessConfig(env);
  if (access.state === "misconfigured") {
    throw new AppError(503, "access_misconfigured", "The app isn't set up for visitors yet.", {
      cause: new Error(access.reason),
    });
  }

  let sessionId: string | undefined;
  if (access.state === "on") {
    const session = await verifySessionToken(
      readCookie(req.headers.get("cookie"), ACCESS_COOKIE),
      access
    );
    if (!session) {
      throw new AppError(401, "access_required", "Please enter your invite code to continue.");
    }
    sessionId = session.sid;
  }

  if (limiterSetup.state === "misconfigured") {
    throw new AppError(503, "rate_limit_misconfigured", "The app isn't set up for visitors yet.", {
      cause: new Error(limiterSetup.reason),
    });
  }

  const ip = clientIp(req.headers);
  const check = await checkAiLimits(limiterSetup.limiter, { sessionId, ip }, getRules(env));
  if (!check.ok) {
    throw new AppError(429, "rate_limited", check.message, {
      headers: { "retry-after": String(check.retryAfterSeconds) },
      cause: new Error(`rate limit ${check.rule}`),
    });
  }
  return { sessionId, ip };
}
