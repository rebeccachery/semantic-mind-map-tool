import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  clearedSessionCookie,
  clientIp,
  createSessionToken,
  getAccessConfig,
  matchInviteCode,
  sessionCookie,
} from "@/lib/access";
import { AppError } from "@/lib/errors";
import { handleRoute, readJson } from "@/lib/http";
import { checkSignInLimit, getLimiter, getRules } from "@/lib/rateLimit";

export const runtime = "nodejs";

const SignInSchema = z.object({
  code: z.string({ error: "Enter your invite code." }).trim().min(1, "Enter your invite code.").max(200),
});

/** Cookies are Secure everywhere except plain-HTTP localhost. */
function secureCookies(req: NextRequest): boolean {
  return new URL(req.url).protocol === "https:" || process.env.VERCEL === "1";
}

/** POST { code } → sets the session cookie. */
export async function POST(req: NextRequest) {
  return handleRoute("access", async (log) => {
    const access = getAccessConfig();
    if (access.state === "misconfigured") {
      throw new AppError(503, "access_misconfigured", "The app isn't set up for visitors yet.", {
        cause: new Error(access.reason),
      });
    }
    if (access.state === "off") {
      return Response.json({ ok: true, gate: "off" });
    }

    const limiter = getLimiter();
    if (limiter.state === "misconfigured") {
      throw new AppError(503, "rate_limit_misconfigured", "The app isn't set up for visitors yet.", {
        cause: new Error(limiter.reason),
      });
    }
    const ip = clientIp(req.headers);
    const limit = await checkSignInLimit(limiter.limiter, ip, getRules());
    if (!limit.ok) {
      throw new AppError(429, "signin_rate_limited", limit.message, {
        headers: { "retry-after": String(limit.retryAfterSeconds) },
      });
    }

    const { code } = await readJson(req, SignInSchema, 4_096);
    const cid = await matchInviteCode(code, access.codes);
    if (!cid) {
      log({ result: "rejected" });
      throw new AppError(401, "invalid_code", "That invite code isn't valid.");
    }

    const { token, session } = await createSessionToken(access.secret, cid);
    log({ result: "accepted", session: session.sid.slice(0, 8) });
    return Response.json(
      { ok: true },
      { headers: { "set-cookie": sessionCookie(token, secureCookies(req)) } }
    );
  });
}

/** DELETE → signs out (clears the cookie). */
export async function DELETE(req: NextRequest) {
  return handleRoute("access", async () =>
    Response.json(
      { ok: true },
      { headers: { "set-cookie": clearedSessionCookie(secureCookies(req)) } }
    )
  );
}
