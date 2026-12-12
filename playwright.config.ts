import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Playwright's bundled Chromium doesn't support older macOS; locally,
        // PW_CHANNEL=chrome runs against the installed Google Chrome instead.
        channel: process.env.PW_CHANNEL,
      },
    },
  ],
  webServer: {
    // CI builds first (see .github/workflows/ci.yml), so serve the production build there.
    command: isCI ? `npm run start -- --port ${PORT}` : `npm run dev -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
    // Turn the invite gate on (with test-only values) so e2e covers it.
    // Tight AI limits let a test hit 429 quickly; sign-ins are generous
    // because every test signs in.
    env: {
      ACCESS_CODES: "e2e-invite-code",
      ACCESS_SECRET: "e2e-only-secret-not-used-anywhere-else-0123456789",
      RATE_LIMIT_MEMOS_PER_HOUR: "1",
      RATE_LIMIT_SIGNIN_PER_15_MIN: "500",
    },
  },
});
