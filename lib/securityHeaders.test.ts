import { describe, expect, it } from "vitest";
import { clientMaxAudioBytes, DEFAULT_MAX_AUDIO_BYTES, formatMegabytes } from "./limits";
import { securityHeaders } from "./securityHeaders";

function header(list: { key: string; value: string }[], key: string) {
  return list.find((h) => h.key === key)?.value;
}

describe("securityHeaders", () => {
  it("locks production down to this origin and allows the microphone here only", () => {
    const list = securityHeaders({ dev: false, upgradeInsecure: true });
    const csp = header(list, "Content-Security-Policy")!;

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
    expect(header(list, "Permissions-Policy")).toContain("microphone=(self)");
    expect(header(list, "X-Content-Type-Options")).toBe("nosniff");
    expect(header(list, "X-Frame-Options")).toBe("DENY");
  });

  it("relaxes only what dev tooling needs", () => {
    const csp = header(securityHeaders({ dev: true, upgradeInsecure: false }), "Content-Security-Policy")!;
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
});

describe("limits", () => {
  it("keeps the default audio limit under Vercel's 4.5 MB body cap", () => {
    expect(DEFAULT_MAX_AUDIO_BYTES).toBeLessThan(4.5 * 1024 * 1024);
    expect(clientMaxAudioBytes()).toBe(DEFAULT_MAX_AUDIO_BYTES);
  });

  it("formats sizes for messages", () => {
    expect(formatMegabytes(4 * 1024 * 1024)).toBe("4 MB");
    expect(formatMegabytes(5.25 * 1024 * 1024)).toBe("5.3 MB");
    expect(formatMegabytes(25 * 1024 * 1024)).toBe("25 MB");
  });
});
