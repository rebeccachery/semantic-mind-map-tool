import { expect, test } from "@playwright/test";

test("the sample map opens without a code and never calls the AI routes", async ({ page }) => {
  const apiCalls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) apiCalls.push(r.url());
  });

  await page.goto("/access");
  await page.getByRole("link", { name: "Explore a sample map" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.locator(".react-flow__node")).toHaveCount(8);
  await expect(page.locator(".react-flow__edge")).toHaveCount(8);

  // Edits work, Reset undoes them, and nothing is written to the saved map.
  await page.locator(".react-flow__node", { hasText: "Email Waitlist" }).click();
  await page.keyboard.press("Backspace");
  await expect(page.locator(".react-flow__node")).toHaveCount(7);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(8);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(apiCalls).toEqual([]);

  // Recording still needs a code.
  await page.getByRole("link", { name: /Record your own/ }).click();
  await expect(page).toHaveURL(/\/access\?next=%2F$/);
});
