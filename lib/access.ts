/**
 * Invite-code access gate.
 *
 * - ACCESS_CODES: comma-separated invite codes. Remove a code to revoke every
 *   session that signed in with it.
 * - ACCESS_SECRET: random string (32+ chars) used to sign session cookies.
 *   Rotating it signs everyone out.
 *
 * With no codes set, the gate is off, which is convenient locally and in CI.
 * On Vercel (production and preview) a missing or weak config fails closed,
 * so a forgotten env var can't leave the app open.
 *
 * Uses Web Crypto only, so it runs in the proxy and in route handlers alike.
 */

export const ACCESS_COOKIE = "sam_access";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MIN_SECRET_LENGTH = 32;

type Env = Record<string, string | undefined>;

export type AccessConfig =
  | { state: "off" }
  | { state: "misconfigured"; reason: string }
  | { state: "on"; codes: string[]; secret: string };

export type Session = {
  /** Random id per sign-in; rate limits are keyed on it. */
  sid: string;
  /** Short hash of the invite code used, so revoking a code ends its sessions. */
  cid: string;
  /** Expiry, seconds since epoch. */
  exp: number;
};

/** True on Vercel production and preview deployments. */
export function isDeployed(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview";
}

export function getAccessConfig(env: Env = process.env): AccessConfig {
  const codes = (env.ACCESS_CODES ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  const secret = env.ACCESS_SECRET?.trim() ?? "";

  if (codes.length === 0) {
    return isDeployed(env)
      ? { state: "misconfigured", reason: "ACCESS_CODES is not set on this deployment." }
      : { state: "off" };
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      state: "misconfigured",
      reason: `ACCESS_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`,
    };
  }
  return { state: "on", codes, secret };
}

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Short, non-reversible id for an invite code. */
export async function codeId(code: string): Promise<string> {
  return (await sha256Hex(`invite:${code}`)).slice(0, 16);
}

/**
 * Returns the matching code's id, or null. Compares hashes in constant time
 * and checks every code, so timing doesn't reveal near misses.
 */
export async function matchInviteCode(input: string, codes: string[]): Promise<string | null> {
  const candidate = input.trim();
  if (!candidate || candidate.length > 200) return null;
  const want = encoder.encode(await sha256Hex(candidate));
  let match: string | null = null;
  for (const code of codes) {
    const have = encoder.encode(await sha256Hex(code));
    if (equalBytes(want, have) && match === null) match = code;
  }
  return match === null ? null : codeId(match);
}

export async function createSessionToken(
  secret: string,
  cid: string,
  now = Date.now()
): Promise<{ token: string; session: Session }> {
  const session: Session = {
    sid: crypto.randomUUID(),
    cid,
    exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS,
  };
  const payload = toBase64Url(encoder.encode(JSON.stringify(session)));
  const signature = toBase64Url(await hmac(secret, payload));
  return { token: `${payload}.${signature}`, session };
}

/** Returns the session if the token is authentic, unexpired and its code still valid. */
export async function verifySessionToken(
  token: string | undefined,
  config: Extract<AccessConfig, { state: "on" }>,
  now = Date.now()
): Promise<Session | null> {
  if (!token || token.length > 1000) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  let given: Uint8Array;
  try {
    given = fromBase64Url(signature);
  } catch {
    return null;
  }
  if (!equalBytes(given, await hmac(config.secret, payload))) return null;

  let session: Session;
  try {
    session = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
  } catch {
    return null;
  }
  if (
    typeof session?.sid !== "string" ||
    typeof session.cid !== "string" ||
    typeof session.exp !== "number" ||
    session.exp * 1000 <= now
  ) {
    return null;
  }

  const validIds = await Promise.all(config.codes.map(codeId));
  return validIds.includes(session.cid) ? session : null;
}

/** Reads one cookie from a Cookie header. */
export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean): string {
  return [
    `${ACCESS_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function clearedSessionCookie(secure: boolean): string {
  return [
    `${ACCESS_COOKIE}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** Best-effort client IP. Vercel sets these headers itself. */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Only allow same-site relative paths as post-sign-in destinations. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return "/";
  }
  return next;
}
