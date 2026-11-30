import { beforeEach, describe, expect, it } from "vitest";
import { StructuredOutputError } from "./errors";
import { extractMap, normalizeExtractedMap, slugify } from "./extract";
import { extractV1 } from "./prompts/extract.v1";
import { resetStructuredCapabilities } from "./structured";
import { mockChatClient } from "./testing/mockLlm";

const config = { model: "test-model", provider: "mock" };

beforeEach(() => resetStructuredCapabilities());

describe("normalizeExtractedMap", () => {
  it("drops dangling and self-referencing edges, blanks out empty labels", () => {
    const map = normalizeExtractedMap({
      nodes: [
        { id: "root", label: "Garden Plan", isRoot: true },
        { id: "tomatoes", label: "Grow Tomatoes", isRoot: false },
      ],
      edges: [
        { source: "root", target: "tomatoes", label: "" },
        { source: "root", target: "ghost", label: "x" },
        { source: "tomatoes", target: "tomatoes", label: "x" },
      ],
    });
    expect(map.edges).toEqual([{ source: "root", target: "tomatoes" }]);
  });

  it("falls back to the first node as root, and keeps only one root", () => {
    const none = normalizeExtractedMap({
      nodes: [
        { id: "a", label: "A", isRoot: false },
        { id: "b", label: "B", isRoot: false },
      ],
      edges: [],
    });
    expect(none.nodes.map((n) => n.isRoot)).toEqual([true, false]);

    const many = normalizeExtractedMap({
      nodes: [
        { id: "a", label: "A", isRoot: false },
        { id: "b", label: "B", isRoot: true },
        { id: "c", label: "C", isRoot: true },
      ],
      edges: [],
    });
    expect(many.nodes.map((n) => n.isRoot)).toEqual([false, true, false]);
  });

  it("de-duplicates ids and edges, trims labels, fills missing ids", () => {
    const map = normalizeExtractedMap({
      nodes: [
        { id: "root", label: "  Garden   Plan ", isRoot: true },
        { id: "root", label: "Duplicate Root", isRoot: false },
        { id: "", label: "Use Compost", isRoot: false },
        { id: "blank", label: "   ", isRoot: false },
      ],
      edges: [
        { source: "root", target: "blank", label: "" },
        { source: "root", target: "root", label: "" },
      ],
    });
    expect(map.nodes).toEqual([
      { id: "root", label: "Garden Plan", isRoot: true },
      { id: "use-compost", label: "Use Compost", isRoot: false },
    ]);
    expect(map.edges).toEqual([]);
  });

  it("collapses repeated source→target edges", () => {
    const map = normalizeExtractedMap({
      nodes: [
        { id: "a", label: "A", isRoot: true },
        { id: "b", label: "B", isRoot: false },
      ],
      edges: [
        { source: "a", target: "b", label: "supports" },
        { source: "a", target: "b", label: "helps" },
      ],
    });
    expect(map.edges).toEqual([{ source: "a", target: "b", label: "supports" }]);
  });

  it("rejects output with no usable nodes", () => {
    expect(() =>
      normalizeExtractedMap({
        nodes: [
          { id: "a", label: " ", isRoot: true },
          { id: "b", label: "", isRoot: false },
        ],
        edges: [],
      })
    ).toThrow(StructuredOutputError);
  });
});

describe("slugify", () => {
  it("makes short lowercase slugs", () => {
    expect(slugify("Café Plans & Ideas!")).toBe("cafe-plans-ideas");
    expect(slugify("!!!")).toBe("node");
  });
});

describe("extractMap", () => {
  const reply = {
    nodes: [
      { id: "garden-plan", label: "Garden Plan", isRoot: true },
      { id: "tomatoes", label: "Grow Tomatoes", isRoot: false },
    ],
    edges: [{ source: "garden-plan", target: "tomatoes", label: "includes" }],
  };

  it("runs the prompt and reports the variant", async () => {
    const client = mockChatClient([reply]);
    const { map, meta } = await extractMap("Planning a garden.", { client, config });

    expect(map.nodes).toHaveLength(2);
    expect(map.edges).toEqual([{ source: "garden-plan", target: "tomatoes", label: "includes" }]);
    expect(meta).toMatchObject({
      variant: "extract.v1@mock:test-model",
      promptId: "extract.v1",
      mode: "json_schema",
      fallbackUsed: false,
    });

    const call = client.calls[0];
    expect(call.model).toBe("test-model");
    expect(call.temperature).toBe(0.3);
    expect(call.messages).toEqual(extractV1.messages("Planning a garden."));
    expect(call.response_format).toMatchObject({ json_schema: { name: "mind_map" } });
  });

  it("accepts a prompt object for eval variants", async () => {
    const client = mockChatClient([reply]);
    const custom = { ...extractV1, id: "extract.test" };
    const { meta } = await extractMap("x", { client, config, prompt: custom });
    expect(meta.variant).toBe("extract.test@mock:test-model");
  });

  it("rejects unknown prompt ids", async () => {
    const client = mockChatClient([reply]);
    await expect(extractMap("x", { client, config, prompt: "extract.v999" })).rejects.toThrow(
      /Unknown extract prompt/
    );
  });
});
