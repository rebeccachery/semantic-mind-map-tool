import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test.beforeEach(async ({ page }) => signIn(page));

const EXPORTED = {
  format: "semantic-audio-map",
  version: 1,
  exportedAt: "2026-12-14T00:00:00.000Z",
  nodes: [
    { id: "trip", label: "Kyoto Trip", isRoot: true, x: 0, y: 0 },
    { id: "temples", label: "Visit Temples", x: 260, y: 0 },
  ],
  edges: [{ id: "e1", source: "trip", target: "temples", label: "includes" }],
  memos: [{ id: "m1", transcript: "Planning a Kyoto trip.", addedAt: 1 }],
};

test("import restores an exported map, transcripts included", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("import-input").setInputFiles({
    name: "map.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(EXPORTED)),
  });

  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.getByText("Imported 2 ideas and 1 memo transcript(s).")).toBeVisible();
  await page.getByRole("button", { name: "Show transcript" }).click();
  await expect(page.getByText("Planning a Kyoto trip.")).toBeVisible();

  // It persists like any other map.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator(".react-flow__node", { hasText: "Visit Temples" })).toBeVisible();
});

test("import rejects a file that isn't a map", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("import-input").setInputFiles({
    name: "notes.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ hello: "world" })),
  });
  await expect(page.getByText(/isn't a mind map export/)).toBeVisible();
  await expect(page.getByText("No map yet")).toBeVisible();
});

test("oversized audio is rejected before upload", async ({ page }) => {
  let uploaded = false;
  await page.route("**/api/transcribe", (route) => {
    uploaded = true;
    return route.fulfill({ json: { text: "x" } });
  });
  await page.goto("/");
  await page.locator('input[type="file"][accept="audio/*"]').setInputFiles({
    name: "long.webm",
    mimeType: "audio/webm",
    buffer: Buffer.alloc(5 * 1024 * 1024),
  });
  await expect(page.getByText("That audio is 5 MB; the limit is 4 MB.", { exact: false })).toBeVisible();
  expect(uploaded).toBe(false);
});

test("a raw 413 from the host shows a friendly message", async ({ page }) => {
  await page.route("**/api/transcribe", (route) =>
    route.fulfill({ status: 413, body: "Request Entity Too Large", contentType: "text/plain" })
  );
  await page.goto("/");
  await page.locator('input[type="file"][accept="audio/*"]').setInputFiles({
    name: "memo.webm",
    mimeType: "audio/webm",
    buffer: Buffer.from("fake audio"),
  });
  await expect(page.getByText("That recording is too large to upload. Try a shorter one.")).toBeVisible();
});

test("privacy notice, page and security headers", async ({ page }) => {
  const res = await page.goto("/");
  const headers = res!.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["permissions-policy"]).toContain("microphone=(self)");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-powered-by"]).toBeUndefined();

  await expect(page.getByText(/Audio is sent to Groq/)).toBeVisible();
  await page.getByRole("link", { name: "Privacy" }).first().click();
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Groq's data policy" })).toHaveAttribute(
    "href",
    "https://console.groq.com/docs/your-data"
  );
});

test("warns when the map can't be saved in this browser", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await page.goto("/");
  await page.getByTestId("import-input").setInputFiles({
    name: "map.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(EXPORTED)),
  });
  await expect(page.getByRole("alert").filter({ hasText: "couldn't be saved" })).toBeVisible();
});
