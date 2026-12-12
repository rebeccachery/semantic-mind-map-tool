import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

test.beforeEach(async ({ page }) => signIn(page));

// All AI calls are mocked at the network layer, so no LLM_API_KEY is needed.
const TRANSCRIPTS = [
  "Planning a garden. Tomatoes need sun. Compost helps the soil.",
  "Also thinking about watering. A drip system saves time.",
];

const EXTRACTED = {
  nodes: [
    { id: "garden-plan", label: "Garden Plan", isRoot: true },
    { id: "tomatoes", label: "Grow Tomatoes", isRoot: false },
    { id: "compost", label: "Use Compost", isRoot: false },
  ],
  edges: [
    { source: "garden-plan", target: "tomatoes", label: "includes" },
    { source: "garden-plan", target: "compost", label: "" },
  ],
};

const MERGE_DELTA = {
  nodes: [{ id: "drip-system", label: "Drip Irrigation", isRoot: false }],
  edges: [{ source: "garden-plan", target: "drip-system", label: "needs" }],
};

async function mockApis(page: Page) {
  let transcribeCalls = 0;
  await page.route("**/api/transcribe", (route) =>
    route.fulfill({
      json: { text: TRANSCRIPTS[Math.min(transcribeCalls++, TRANSCRIPTS.length - 1)] },
    })
  );
  await page.route("**/api/extract", (route) => route.fulfill({ json: EXTRACTED }));
  // Slow enough that the test can edit the canvas while the merge is in flight.
  await page.route("**/api/merge", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ json: MERGE_DELTA });
  });
}

async function uploadMemo(page: Page) {
  await page.locator('input[type="file"][accept="audio/*"]').setInputFiles({
    name: "memo.webm",
    mimeType: "audio/webm",
    buffer: Buffer.from("fake audio"),
  });
}

function nodeByLabel(page: Page, label: string) {
  return page.locator(".react-flow__node", { hasText: label });
}

test("record → map → edit → grow → persist", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  await mockApis(page);
  await page.goto("/");
  await expect(page.getByText("No map yet")).toBeVisible();

  // First memo builds a fresh map.
  await uploadMemo(page);
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(nodeByLabel(page, "Garden Plan")).toBeVisible();

  // Selecting a node must stick (it was being wiped by a state-sync loop).
  const tomatoes = nodeByLabel(page, "Grow Tomatoes");
  await tomatoes.click();
  await expect(tomatoes).toHaveClass(/selected/);
  await page.waitForTimeout(500);
  await expect(tomatoes).toHaveClass(/selected/);

  // Rename via double-click.
  await tomatoes.dblclick();
  // While editing, the label lives in an <input>, so match the node by id.
  const input = page.locator('.react-flow__node[data-id="tomatoes"] input');
  await input.fill("Heirloom Tomatoes");
  await input.press("Enter");
  await expect(nodeByLabel(page, "Heirloom Tomatoes")).toBeVisible();

  // Drag a node; its new position should survive a reload.
  const compost = nodeByLabel(page, "Use Compost");
  const before = await compost.boundingBox();
  if (!before) throw new Error("compost node has no bounding box");
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 120, before.y + before.height / 2 + 80, {
    steps: 10,
  });
  await page.mouse.up();

  // Second memo merges into the existing map. Edits made while the merge
  // request is in flight (a rename and a delete) must survive it.
  await uploadMemo(page);
  await expect(page.getByText("Merging into map...")).toBeVisible();
  await nodeByLabel(page, "Use Compost").dblclick();
  const compostInput = page.locator('.react-flow__node[data-id="compost"] input');
  await compostInput.fill("Home Compost");
  await compostInput.press("Enter");
  await nodeByLabel(page, "Heirloom Tomatoes").click();
  await page.keyboard.press("Backspace");
  await expect(page.getByText("Merging into map...")).toBeVisible();
  await expect(nodeByLabel(page, "Drip Irrigation")).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(nodeByLabel(page, "Home Compost")).toBeVisible();
  await expect(nodeByLabel(page, "Heirloom Tomatoes")).toHaveCount(0);
  await expect(page.getByText("2 memos")).toBeVisible();

  // Delete a node with the keyboard.
  await nodeByLabel(page, "Drip Irrigation").click();
  await page.keyboard.press("Backspace");
  await expect(page.locator(".react-flow__node")).toHaveCount(2);

  // Everything above is persisted to localStorage.
  const saved = await page.evaluate(async () => {
    // Saves are debounced; give the last one time to land.
    await new Promise((r) => setTimeout(r, 1000));
    return JSON.parse(localStorage.getItem("semantic-audio-mindmap:current") ?? "null");
  });
  const savedCompost = saved.nodes.find((n: { id: string }) => n.id === "compost");

  await page.reload();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(nodeByLabel(page, "Garden Plan")).toBeVisible();
  await expect(nodeByLabel(page, "Home Compost")).toBeVisible();
  await expect(nodeByLabel(page, "Heirloom Tomatoes")).toHaveCount(0);
  await expect(nodeByLabel(page, "Drip Irrigation")).toHaveCount(0);
  expect(saved.memos).toHaveLength(2);
  expect(savedCompost.x).not.toBe(Math.round(Math.cos(Math.PI) * 260));

  expect(consoleErrors.filter((e) => /Maximum update depth/i.test(e))).toEqual([]);
  // The CSP in next.config.ts must not block anything the app needs.
  expect(consoleErrors.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
});
