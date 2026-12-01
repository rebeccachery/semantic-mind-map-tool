import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fixtureJsonSchema, validateFixture } from "./fixture";

const base = {
  id: "sample",
  kind: "extract",
  tags: ["single-topic"],
  transcript: "Planning a garden. Tomatoes need sun.",
  root: { label: "Garden Plan" },
  nodes: [
    { id: "tomatoes", label: "Grow Tomatoes", importance: "required" },
    { id: "sun", label: "Full Sun", importance: "optional" },
  ],
  edges: [
    { source: "root", target: "tomatoes", importance: "required" },
    { source: "tomatoes", target: "sun", importance: "optional" },
  ],
  forbidden: ["Raised Beds"],
  review: { by: "rebecca", on: "2026-11-20" },
};

const withChanges = (changes: object) => ({ ...base, ...changes });

describe("validateFixture", () => {
  it("accepts a valid extract fixture and applies defaults", () => {
    const result = validateFixture(base, "sample.json");
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.fixture?.edges[0].directed).toBe(false);
  });

  it("reports shape errors with paths", () => {
    const { errors } = validateFixture(
      withChanges({ tags: ["made-up"], nodes: [{ id: "Bad Id", label: "", importance: "maybe" }] })
    );
    expect(errors.join("\n")).toMatch(/tags\.0/);
    expect(errors.join("\n")).toMatch(/nodes\.0\.id/);
    expect(errors.join("\n")).toMatch(/nodes\.0\.importance/);
  });

  it("rejects unknown keys (typos in gold shouldn't pass silently)", () => {
    const { errors } = validateFixture(withChanges({ forbiden: [] }));
    expect(errors.join("\n")).toMatch(/forbiden/);
  });

  it("catches semantic mistakes", () => {
    const { errors } = validateFixture(
      withChanges({
        nodes: [
          { id: "tomatoes", label: "Grow Tomatoes", importance: "required" },
          { id: "tomatoes", label: "Tomato Plan", aliases: ["garden plan"], importance: "required" },
          { id: "root", label: "Oops", importance: "optional" },
        ],
        edges: [
          { source: "root", target: "ghost", importance: "required" },
          { source: "tomatoes", target: "tomatoes", importance: "optional" },
          { source: "root", target: "tomatoes", importance: "required" },
          { source: "tomatoes", target: "root", importance: "required" },
        ],
        forbidden: ["grow  tomatoes"],
      }),
      "other-name.json"
    );
    const text = errors.join("\n");
    expect(text).toMatch(/must match the file name/);
    expect(text).toMatch(/duplicate id "tomatoes"/);
    expect(text).toMatch(/"root" is reserved/);
    expect(text).toMatch(/"garden plan" is used by both root and tomatoes/);
    expect(text).toMatch(/unknown target/);
    expect(text).toMatch(/self-loop/);
    expect(text).toMatch(/root -> tomatoes is listed twice|tomatoes -> root is listed twice/);
    expect(text).toMatch(/forbidden "grow  tomatoes" matches gold tomatoes/);
  });

  it("treats directed edges in opposite directions as distinct", () => {
    const { errors } = validateFixture(
      withChanges({
        edges: [
          { source: "root", target: "tomatoes", directed: true, importance: "required" },
          { source: "tomatoes", target: "root", directed: true, importance: "optional" },
        ],
      })
    );
    expect(errors).toEqual([]);
  });

  it("warns about unreviewed or recall-less gold", () => {
    const { errors, warnings } = validateFixture(
      withChanges({
        review: null,
        nodes: [{ id: "tomatoes", label: "Grow Tomatoes", importance: "optional" }],
        edges: [],
      })
    );
    expect(errors).toEqual([]);
    expect(warnings.join("\n")).toMatch(/not reviewed/);
    expect(warnings.join("\n")).toMatch(/no required nodes/);
  });

  it("validates merge fixtures against the existing map", () => {
    const merge = {
      id: "merge-sample",
      kind: "merge",
      tags: ["merge"],
      transcript: "Also thinking about watering, and compost again.",
      existing: {
        nodes: [
          { id: "garden", label: "Garden Plan", isRoot: true },
          { id: "compost", label: "Use Compost" },
        ],
        edges: [{ source: "garden", target: "compost" }],
      },
      nodes: [{ id: "drip", label: "Drip Irrigation", importance: "required" }],
      edges: [{ source: "garden", target: "drip", importance: "required" }],
      duplicates: ["compost"],
      review: null,
    };
    expect(validateFixture(merge, "merge-sample.json").errors).toEqual([]);

    const broken = validateFixture({
      ...merge,
      nodes: [
        { id: "compost", label: "Use Compost", importance: "required" },
        { id: "rain", label: "Rain Barrel", importance: "optional" },
      ],
      edges: [{ source: "root", target: "rain", importance: "optional" }],
      duplicates: ["nope"],
    });
    const text = broken.errors.join("\n");
    expect(text).toMatch(/clashes with an existing node id/);
    expect(text).toMatch(/already exists in the map/);
    expect(text).toMatch(/"nope" is not an existing node id/);
    expect(text).toMatch(/root -> rain has unknown source/);
  });
});

describe("committed fixtures", () => {
  const dir = join(import.meta.dirname, "fixtures");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));

  it.each(files)("%s is valid", (file) => {
    const value = JSON.parse(readFileSync(join(dir, file), "utf8"));
    expect(validateFixture(value, file).errors).toEqual([]);
  });

  it("fixture.schema.json is up to date (run npm run eval:validate -- --write-schema)", () => {
    const committed = JSON.parse(
      readFileSync(join(import.meta.dirname, "fixture.schema.json"), "utf8")
    );
    expect(committed).toEqual(fixtureJsonSchema());
  });
});
