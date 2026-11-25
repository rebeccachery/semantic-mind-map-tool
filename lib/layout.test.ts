import { describe, expect, it } from "vitest";
import { radialLayout } from "./layout";

function idea(i: number) {
  return { id: `n${i}`, label: `Idea ${i}` };
}

describe("radialLayout", () => {
  it("puts the root at the origin and ideas on the inner ring", () => {
    const { nodes } = radialLayout({
      nodes: [idea(1), { id: "root", label: "Topic", isRoot: true }, idea(2)],
      edges: [],
    });

    const root = nodes.find((n) => n.id === "root")!;
    expect(root).toMatchObject({ x: 0, y: 0 });
    for (const n of nodes.filter((n) => n.id !== "root")) {
      expect(Math.hypot(n.x, n.y)).toBeCloseTo(260, 0);
    }
  });

  it("falls back to the first node as root", () => {
    const { nodes } = radialLayout({ nodes: [idea(1), idea(2)], edges: [] });
    expect(nodes[0]).toMatchObject({ x: 0, y: 0 });
  });

  it("spills past eight ideas onto the outer ring", () => {
    const root = { id: "root", label: "Topic", isRoot: true };
    const ideas = Array.from({ length: 10 }, (_, i) => idea(i));
    const { nodes } = radialLayout({ nodes: [root, ...ideas], edges: [] });

    const radii = nodes.slice(1).map((n) => Math.round(Math.hypot(n.x, n.y)));
    expect(radii.filter((r) => Math.abs(r - 260) <= 1)).toHaveLength(8);
    expect(radii.filter((r) => Math.abs(r - 460) <= 1)).toHaveLength(2);
  });

  it("gives every edge an id and drops blank labels", () => {
    const { edges } = radialLayout({
      nodes: [idea(1), idea(2)],
      edges: [
        { source: "n1", target: "n2", label: "  " },
        { source: "n2", target: "n1", label: "supports" },
      ],
    });

    expect(edges.map((e) => e.id)).toEqual(["e-n1-n2-0", "e-n2-n1-1"]);
    expect(edges[0].label).toBeUndefined();
    expect(edges[1].label).toBe("supports");
  });
});
