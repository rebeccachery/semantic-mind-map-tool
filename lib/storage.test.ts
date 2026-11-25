// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { clearMap, loadMap, saveMap } from "./storage";
import type { SavedMap } from "./types";

const KEY = "semantic-audio-mindmap:current";

function map(overrides: Partial<SavedMap> = {}): SavedMap {
  return {
    transcript: "",
    memos: [
      { id: "m1", transcript: "one", addedAt: 1 },
      { id: "m2", transcript: "two", addedAt: 2 },
    ],
    nodes: [{ id: "root", label: "Topic", isRoot: true, x: 0, y: 0 }],
    edges: [],
    updatedAt: 5,
    ...overrides,
  };
}

describe("storage", () => {
  beforeEach(() => localStorage.clear());

  it("round-trips a map and derives the joined transcript", () => {
    saveMap(map());
    const loaded = loadMap();

    expect(loaded?.nodes).toEqual(map().nodes);
    expect(loaded?.memos).toHaveLength(2);
    expect(loaded?.transcript).toBe("one\n\n---\n\ntwo");
  });

  it("returns null when nothing is saved or the data is corrupt", () => {
    expect(loadMap()).toBeNull();
    localStorage.setItem(KEY, "{not json");
    expect(loadMap()).toBeNull();
  });

  it("migrates a legacy single-transcript map into one memo", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...map(), memos: undefined, transcript: "old memo", updatedAt: 42 })
    );

    expect(loadMap()?.memos).toEqual([
      { id: "legacy", transcript: "old memo", addedAt: 42 },
    ]);
  });

  it("migrates a legacy map without a transcript to no memos", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...map(), memos: undefined, transcript: "  " })
    );

    expect(loadMap()?.memos).toEqual([]);
  });

  it("clears the saved map", () => {
    saveMap(map());
    clearMap();
    expect(loadMap()).toBeNull();
  });
});
