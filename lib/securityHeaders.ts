/**
 * Response headers applied to every route (see next.config.ts).
 *
 * The CSP follows Next's "without nonces" setup: 'unsafe-inline' scripts are
 * needed for Next's inline bootstrap scripts unless every page renders
 * dynamically with a nonce. Everything else is locked to this origin.
 */
export function securityHeaders(options: {
  dev: boolean;
  /** Only on HTTPS hosts; on http://localhost it breaks local `next start`. */
  upgradeInsecure: boolean;
}): { key: string; value: string }[] {
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${options.dev ? " 'unsafe-eval'" : ""}`,
    // React Flow and Tailwind set inline styles.
    "style-src 'self' 'unsafe-inline'",
    // PNG export renders to data: URLs; audio previews use blob: URLs.
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    // All AI calls go through this app's API routes. Dev needs websockets for HMR.
    `connect-src 'self'${options.dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(options.upgradeInsecure ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  return [
    { key: "Content-Security-Policy", value: csp },
    // The recorder needs the microphone on this origin only.
    {
      key: "Permissions-Policy",
      value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=()",
    },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    {
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    },
  ];
}
