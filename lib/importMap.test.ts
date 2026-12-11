import { describe, expect, it } from "vitest";
import { buildJsonExport } from "./export";
import { ImportError, parseImportedMap } from "./importMap";
import type { SavedMap } from "./types";

const saved: SavedMap = {
  transcript: "",
  memos: [
    { id: "m1", transcript: "Garden ideas.", addedAt: 1 },
    { id: "m2", transcript: "Watering too.", addedAt: 2 },
  ],
  nodes: [
    { id: "root", label: "Garden Plan", isRoot: true, x: 0, y: 0 },
    { id: "tomatoes", label: "Grow Tomatoes", x: 260, y: 0 },
  ],
  edges: [{ id: "e1", source: "root", target: "tomatoes", label: "includes" }],
  updatedAt: 3,
};

function importErrorOf(text: string): string {
  try {
    parseImportedMap(text);
    return "no error";
  } catch (e) {
    return e instanceof ImportError ? e.message : `unexpected: ${String(e)}`;
  }
}

describe("parseImportedMap", () => {
  it("round-trips this app's JSON export, memos included", () => {
    const text = JSON.stringify(buildJsonExport(saved, saved.memos, new Date(0)));
    const imported = parseImportedMap(text, 99);

    expect(imported.nodes).toEqual(saved.nodes.map((n) => ({ ...n, isRoot: n.id === "root" })));
    expect(imported.edges).toEqual(saved.edges);
    expect(imported.memos).toEqual(saved.memos);
    expect(imported.transcript).toBe("Garden ideas.\n\n---\n\nWatering too.");
    expect(imported.updatedAt).toBe(99);
  });

  it("accepts older exports without memos", () => {
    const text = JSON.stringify({ nodes: saved.nodes, edges: saved.edges, exportedAt: "x" });
    const imported = parseImportedMap(text);
    expect(imported.memos).toEqual([]);
    expect(imported.transcript).toBe("");
  });

  it("lays out nodes that have no positions", () => {
    const imported = parseImportedMap(
      JSON.stringify({
        nodes: [
          { id: "a", label: "A", isRoot: true },
          { id: "b", label: "B" },
        ],
        edges: [{ source: "a", target: "b" }],
      })
    );
    expect(imported.nodes.find((n) => n.id === "a")).toMatchObject({ x: 0, y: 0 });
    expect(imported.nodes.find((n) => n.id === "b")?.x).not.toBe(0);
    expect(imported.edges).toEqual([{ id: "e-a-b", source: "a", target: "b" }]);
  });

  it("repairs duplicates, roots and dangling edges", () => {
    const imported = parseImportedMap(
      JSON.stringify({
        nodes: [
          { id: "a", label: " A ", x: 0, y: 0 },
          { id: "a", label: "Dup", x: 1, y: 1 },
          { id: "b", label: "B", isRoot: true, x: 2, y: 2 },
          { id: "c", label: "C", isRoot: true, x: 3, y: 3 },
        ],
        edges: [
          { id: "e", source: "a", target: "b" },
          { id: "e", source: "b", target: "c" },
          { source: "a", target: "b" },
          { source: "a", target: "ghost" },
          { source: "c", target: "c" },
        ],
      })
    );
    expect(imported.nodes.map((n) => [n.id, n.label, n.isRoot])).toEqual([
      ["a", "A", false],
      ["b", "B", true],
      ["c", "C", false],
    ]);
    expect(imported.edges.map((e) => [e.id, e.source, e.target])).toEqual([
      ["e", "a", "b"],
      ["e-dup", "b", "c"],
    ]);
  });

  it("rejects files that aren't map exports with a readable message", () => {
    expect(importErrorOf("{nope")).toBe("That file isn't valid JSON.");
    expect(importErrorOf("[]")).toMatch(/isn't a mind map export/);
    expect(importErrorOf(JSON.stringify({ nodes: [], edges: [] }))).toMatch(/no nodes/);
    expect(
      importErrorOf(JSON.stringify({ nodes: [{ id: "a", label: 5 }], edges: [] }))
    ).toMatch(/at nodes\.0\.label/);
    expect(
      importErrorOf(
        JSON.stringify({
          nodes: Array.from({ length: 501 }, (_, i) => ({ id: `n${i}`, label: "x" })),
        })
      )
    ).toMatch(/at most 500 nodes/);
  });
});
