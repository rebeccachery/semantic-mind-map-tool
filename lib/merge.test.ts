import { describe, expect, it } from "vitest";
import { applyMergeDelta, mergeEdges, mergeLayout, prefixNodeIds } from "./merge";
import type { MergeDelta, SavedMap } from "./types";

function existingMap(): SavedMap {
  return {
    transcript: "first memo",
    memos: [{ id: "memo-1", transcript: "first memo", addedAt: 1 }],
    nodes: [
      { id: "root", label: "Topic", isRoot: true, x: 0, y: 0 },
      { id: "a", label: "Idea A", x: 260, y: 0 },
    ],
    edges: [{ id: "e-root-a", source: "root", target: "a", label: "has" }],
    updatedAt: 1,
  };
}

describe("prefixNodeIds", () => {
  it("namespaces new node ids and rewrites only edges that touch them", () => {
    const delta: MergeDelta = {
      nodes: [{ id: "b", label: "Idea B", isRoot: true }],
      edges: [
        { source: "a", target: "b" },
        { source: "root", target: "a" },
      ],
    };

    expect(prefixNodeIds(delta, "memo-2")).toEqual({
      nodes: [{ id: "memo-2-b", label: "Idea B", isRoot: false }],
      edges: [
        { source: "a", target: "memo-2-b", label: undefined },
        { source: "root", target: "a", label: undefined },
      ],
    });
  });
});

describe("mergeEdges", () => {
  const existing = existingMap().edges;
  const ids = new Set(["root", "a", "b"]);

  it("appends new edges with deterministic ids", () => {
    const edges = mergeEdges(existing, [{ source: "a", target: "b" }], ids, "memo-2");
    expect(edges).toHaveLength(2);
    expect(edges[1]).toEqual({
      id: "e-a-b-memo-2-0",
      source: "a",
      target: "b",
      label: undefined,
    });
  });

  it("skips edges already in the map or repeated within the delta", () => {
    const edges = mergeEdges(
      existing,
      [
        { source: "root", target: "a", label: "has" },
        { source: "a", target: "b" },
        { source: "a", target: "b" },
      ],
      ids,
      "memo-2"
    );
    expect(edges).toHaveLength(2);
  });

  it("keeps same endpoints with a different label", () => {
    const edges = mergeEdges(
      existing,
      [{ source: "root", target: "a", label: "blocks" }],
      ids,
      "memo-2"
    );
    expect(edges).toHaveLength(2);
  });

  it("drops edges whose endpoints aren't in the map", () => {
    const edges = mergeEdges(existing, [{ source: "a", target: "gone" }], ids, "memo-2");
    expect(edges).toEqual(existing);
  });
});

describe("mergeLayout", () => {
  it("returns existing nodes untouched when there is nothing new", () => {
    const nodes = existingMap().nodes;
    expect(mergeLayout(nodes, [], [], 1)).toBe(nodes);
  });

  it("places the new cluster outside the existing bounding box", () => {
    const existing = existingMap().nodes;
    const merged = mergeLayout(existing, [{ id: "b", label: "Idea B" }], [], 0);

    expect(merged.slice(0, 2)).toEqual(existing);
    const b = merged[2];
    // Box is x ∈ [0, 260], so the anchor sits past its right edge at angle 0.
    expect(b.x).toBeGreaterThan(260);
    expect(b.y).toBe(0);
  });

  it("rotates each memo's cluster to a different side", () => {
    const existing = existingMap().nodes;
    const first = mergeLayout(existing, [{ id: "b", label: "B" }], [], 0)[2];
    const second = mergeLayout(existing, [{ id: "b", label: "B" }], [], 1)[2];
    expect(second).not.toMatchObject({ x: first.x, y: first.y });
  });
});

describe("applyMergeDelta", () => {
  const memo = { id: "memo-2", transcript: "second memo", addedAt: 2 };

  it("adds prefixed nodes, connecting edges and the memo", () => {
    const next = applyMergeDelta(
      existingMap(),
      {
        nodes: [{ id: "b", label: "Idea B" }],
        edges: [{ source: "a", target: "b", label: "leads to" }],
      },
      memo
    );

    expect(next.nodes.map((n) => n.id)).toEqual(["root", "a", "memo-2-b"]);
    expect(next.edges.at(-1)).toMatchObject({
      source: "a",
      target: "memo-2-b",
      label: "leads to",
    });
    expect(next.memos.map((m) => m.id)).toEqual(["memo-1", "memo-2"]);
    expect(next.transcript).toBe("first memo\n\n---\n\nsecond memo");
    expect(next.updatedAt).toBe(2);
  });

  it("drops edges to nodes deleted while the merge was in flight", () => {
    const map = existingMap();
    map.nodes = map.nodes.filter((n) => n.id !== "a");
    map.edges = [];

    const next = applyMergeDelta(
      map,
      {
        nodes: [{ id: "b", label: "Idea B" }],
        edges: [
          { source: "a", target: "b" },
          { source: "root", target: "b" },
        ],
      },
      memo
    );

    expect(next.edges.map((e) => [e.source, e.target])).toEqual([
      ["root", "memo-2-b"],
    ]);
  });

  it("does not mutate the existing map", () => {
    const map = existingMap();
    const snapshot = structuredClone(map);
    applyMergeDelta(map, { nodes: [{ id: "b", label: "B" }], edges: [] }, memo);
    expect(map).toEqual(snapshot);
  });
});
