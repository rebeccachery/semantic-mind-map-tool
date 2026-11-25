import { describe, expect, it } from "vitest";
import { buildMarkdown } from "./export";
import type { MapGraph } from "./types";

function node(id: string, label: string, isRoot?: boolean) {
  return { id, label, isRoot, x: 0, y: 0 };
}

function edge(source: string, target: string, label?: string) {
  return { id: `${source}-${target}`, source, target, label };
}

describe("buildMarkdown", () => {
  it("outlines the graph depth-first from the root with relation labels", () => {
    const graph: MapGraph = {
      nodes: [node("r", "Garden", true), node("t", "Tomatoes"), node("s", "Stakes")],
      edges: [edge("r", "t", "includes"), edge("t", "s")],
    };

    expect(buildMarkdown(graph)).toBe(
      "# Mind Map Outline\n\n" +
        "- Garden\n" +
        "  - Tomatoes *(relation: includes)*\n" +
        "    - Stakes\n"
    );
  });

  it("lists nodes unreachable from the root separately", () => {
    const graph: MapGraph = {
      nodes: [node("r", "Garden", true), node("x", "Stray Thought")],
      edges: [],
    };

    expect(buildMarkdown(graph)).toContain(
      "## Unconnected / Additional Ideas\n\n- Stray Thought\n"
    );
  });

  it("starts from nodes with no incoming edges when there is no root", () => {
    const graph: MapGraph = {
      nodes: [node("b", "Child"), node("a", "Parent")],
      edges: [edge("a", "b")],
    };

    expect(buildMarkdown(graph)).toBe("# Mind Map Outline\n\n- Parent\n  - Child\n");
  });

  it("visits each node once in a cycle", () => {
    const graph: MapGraph = {
      nodes: [node("a", "A"), node("b", "B")],
      edges: [edge("a", "b"), edge("b", "a")],
    };

    expect(buildMarkdown(graph)).toBe("# Mind Map Outline\n\n- A\n  - B\n");
  });
});
