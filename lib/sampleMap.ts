import type { MemoEntry, SavedMap } from "./types";

/**
 * Hand-written sample for the public /demo page. It never calls the AI
 * routes, so it stays outside the invite gate and costs nothing to serve.
 * The canvas handles sit on the top and bottom of each node, so the sample is
 * laid out top-down to keep its edges readable.
 */
export const SAMPLE_MEMOS: MemoEntry[] = [
  {
    id: "sample-memo-1",
    transcript:
      "Okay, thinking about the product launch. I want to aim for March. We should start with a small beta group, and before that we need a landing page, which should collect an email waitlist.",
    addedAt: 0,
  },
  {
    id: "sample-memo-2",
    transcript:
      "One more thing on the launch. Pricing: let's do a free tier and a pro tier, and maybe offer a fourteen-day trial of pro. The beta group can give us testimonials for the landing page, too.",
    addedAt: 0,
  },
];

export const SAMPLE_NODES: SavedMap["nodes"] = [
  { id: "launch", label: "Product Launch Plan", isRoot: true, x: 0, y: 0 },
  { id: "march", label: "Launch In March", x: -390, y: 150 },
  { id: "landing", label: "Landing Page First", x: -130, y: 150 },
  { id: "beta", label: "Small Beta Group", x: 130, y: 150 },
  { id: "pricing", label: "Free And Pro Tiers", x: 390, y: 150 },
  { id: "waitlist", label: "Email Waitlist", x: -210, y: 300 },
  { id: "testimonials", label: "Testimonials", x: 60, y: 300 },
  { id: "trial", label: "Offer 14-Day Trial?", x: 390, y: 300 },
];

export const SAMPLE_EDGES: SavedMap["edges"] = [
  { id: "s1", source: "launch", target: "march", label: "target" },
  { id: "s2", source: "launch", target: "landing", label: "needs" },
  { id: "s3", source: "launch", target: "beta", label: "starts with" },
  { id: "s4", source: "launch", target: "pricing", label: "pricing" },
  { id: "s5", source: "landing", target: "waitlist", label: "collects" },
  { id: "s6", source: "landing", target: "testimonials", label: "features" },
  { id: "s7", source: "beta", target: "testimonials", label: "provides" },
  { id: "s8", source: "pricing", target: "trial", label: "may include" },
];
