import { describe, expect, it } from "vitest";
import {
  clientIp,
  codeId,
  createSessionToken,
  getAccessConfig,
  matchInviteCode,
  readCookie,
  safeNextPath,
  sessionCookie,
  SESSION_TTL_SECONDS,
  verifySessionToken,
} from "./access";

const SECRET = "s".repeat(32);
const on = { state: "on" as const, codes: ["alpha-123", "beta-456"], secret: SECRET };

describe("getAccessConfig", () => {
  it("is off locally when no codes are set", () => {
    expect(getAccessConfig({})).toEqual({ state: "off" });
  });

  it("fails closed on Vercel production and preview without codes", () => {
    for (const VERCEL_ENV of ["production", "preview"]) {
      expect(getAccessConfig({ VERCEL_ENV }).state).toBe("misconfigured");
    }
    expect(getAccessConfig({ VERCEL_ENV: "development" }).state).toBe("off");
  });

  it("requires a long secret when codes are set", () => {
    expect(getAccessConfig({ ACCESS_CODES: "a", ACCESS_SECRET: "short" })).toMatchObject({
      state: "misconfigured",
      reason: expect.stringMatching(/ACCESS_SECRET/),
    });
  });

  it("parses comma-separated codes", () => {
    expect(getAccessConfig({ ACCESS_CODES: " a , b ,, ", ACCESS_SECRET: SECRET })).toEqual({
      state: "on",
      codes: ["a", "b"],
      secret: SECRET,
    });
  });
});

describe("matchInviteCode", () => {
  it("matches exact codes (trimmed) and returns the code's id", async () => {
    expect(await matchInviteCode(" beta-456 ", on.codes)).toBe(await codeId("beta-456"));
  });

  it("rejects wrong, empty, near-miss and oversized input", async () => {
    for (const input of ["", "beta-45", "BETA-456", "x".repeat(201)]) {
      expect(await matchInviteCode(input, on.codes)).toBeNull();
    }
  });
});

describe("session tokens", () => {
  it("round-trips", async () => {
    const cid = await codeId("alpha-123");
    const { token, session } = await createSessionToken(SECRET, cid, 1_000_000);
    expect(session.exp).toBe(1000 + SESSION_TTL_SECONDS);
    expect(await verifySessionToken(token, on, 1_000_000)).toEqual(session);
  });

  it("rejects tampered, foreign, expired and revoked tokens", async () => {
    const cid = await codeId("alpha-123");
    const { token } = await createSessionToken(SECRET, cid, 0);
    const [payload, sig] = token.split(".");

    // Tampered payload
    const forged = Buffer.from(JSON.stringify({ sid: "x", cid, exp: 9e9 })).toString("base64url");
    expect(await verifySessionToken(`${forged}.${sig}`, on, 0)).toBeNull();
    // Signed with another secret
    const other = await createSessionToken("o".repeat(32), cid, 0);
    expect(await verifySessionToken(other.token, on, 0)).toBeNull();
    // Garbage
    for (const bad of [undefined, "", "abc", `${payload}.${sig}.x`, `${payload}.!!!`]) {
      expect(await verifySessionToken(bad, on, 0)).toBeNull();
    }
    // Expired
    expect(await verifySessionToken(token, on, (SESSION_TTL_SECONDS + 1) * 1000)).toBeNull();
    // Its code was removed from ACCESS_CODES
    expect(await verifySessionToken(token, { ...on, codes: ["beta-456"] }, 0)).toBeNull();
  });
});

describe("helpers", () => {
  it("reads cookies", () => {
    expect(readCookie("a=1; sam_access=tok%2Ben; b=2", "sam_access")).toBe("tok+en");
    expect(readCookie("a=1", "sam_access")).toBeUndefined();
    expect(readCookie(null, "sam_access")).toBeUndefined();
  });

  it("builds a hardened cookie", () => {
    const cookie = sessionCookie("t", true);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(sessionCookie("t", false)).not.toContain("Secure");
  });

  it("picks the client IP", () => {
    expect(clientIp(new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(clientIp(new Headers({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" }))).toBe("2.2.2.2");
    expect(clientIp(new Headers())).toBe("unknown");
  });

  it("only allows same-site redirect targets", () => {
    expect(safeNextPath("/")).toBe("/");
    expect(safeNextPath("/privacy?x=1")).toBe("/privacy?x=1");
    for (const bad of [null, "", "https://evil.com", "//evil.com", "/\\evil.com", "evil"]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
});
