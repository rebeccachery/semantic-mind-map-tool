import { expect, test } from "@playwright/test";
import { E2E_INVITE_CODE } from "./helpers";

test("the app asks for an invite code, then lets you in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/access\?next=%2F$/);
  await expect(page.getByText("Enter your invite code to continue.")).toBeVisible();

  await page.getByLabel("Invite code").fill("wrong-code");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("That invite code isn't valid.")).toBeVisible();

  await page.getByLabel("Invite code").fill(E2E_INVITE_CODE);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("No map yet")).toBeVisible();

  // The session survives a reload.
  await page.reload();
  await expect(page.getByText("No map yet")).toBeVisible();
});

test("privacy page is public; AI routes are not", async ({ page, request }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();

  const res = await request.post("/api/extract", { data: { text: "hi" } });
  expect(res.status()).toBe(401);
  expect(await res.json()).toMatchObject({ code: "access_required" });
});

test("AI calls are rate limited per session", async ({ page }) => {
  await page.request.post("/api/access", { data: { code: E2E_INVITE_CODE } });
  // A unique IP keeps this test independent of other runs on the same server.
  const headers = { "x-real-ip": `10.0.${Math.floor(Math.random() * 250)}.${Date.now() % 250}` };

  // RATE_LIMIT_MEMOS_PER_HOUR=1 in playwright.config.ts → 2 calls per hour.
  // Empty bodies fail validation (400) after being counted, so no AI call is made.
  for (let i = 0; i < 2; i++) {
    const ok = await page.request.post("/api/extract", { data: {}, headers });
    expect(ok.status()).toBe(400);
  }
  const limited = await page.request.post("/api/extract", { data: {}, headers });
  expect(limited.status()).toBe(429);
  expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
  expect((await limited.json()).error).toMatch(/limit of 1 memos per hour/);
});
