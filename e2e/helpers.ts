import { expect, type Page } from "@playwright/test";

/** Must match ACCESS_CODES in playwright.config.ts. */
export const E2E_INVITE_CODE = "e2e-invite-code";

/** Signs the browser context in, the same way the invite form does. */
export async function signIn(page: Page) {
  const res = await page.request.post("/api/access", { data: { code: E2E_INVITE_CODE } });
  expect(res.ok()).toBe(true);
}
