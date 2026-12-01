/**
 * Validates every gold fixture in eval/fixtures.
 *
 *   npm run eval:validate                      # errors fail, warnings print
 *   npm run eval:validate -- --require-reviewed # unreviewed fixtures fail too
 *   npm run eval:validate -- --write-schema    # regenerate eval/fixture.schema.json
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureJsonSchema, validateFixture } from "../eval/fixture";

const EVAL_DIR = join(import.meta.dirname, "..", "eval");
const FIXTURES_DIR = join(EVAL_DIR, "fixtures");
const SCHEMA_PATH = join(EVAL_DIR, "fixture.schema.json");

const args = new Set(process.argv.slice(2));

if (args.has("--write-schema")) {
  writeFileSync(SCHEMA_PATH, JSON.stringify(fixtureJsonSchema(), null, 2) + "\n");
  console.log(`wrote ${SCHEMA_PATH}`);
}

const requireReviewed = args.has("--require-reviewed");
const files = readdirSync(FIXTURES_DIR)
  .filter((f) => f.endsWith(".json"))
  .sort();

let failed = 0;
let warned = 0;
const ids = new Map<string, string>();

for (const file of files) {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(join(FIXTURES_DIR, file), "utf8"));
  } catch (e) {
    console.log(`✗ ${file}\n    invalid JSON: ${(e as Error).message}`);
    failed++;
    continue;
  }

  const { fixture, errors, warnings } = validateFixture(value, file);
  if (fixture) {
    const prev = ids.get(fixture.id);
    if (prev) errors.push(`id "${fixture.id}" is also used by ${prev}`);
    ids.set(fixture.id, file);
    if (requireReviewed && !fixture.review) errors.push("not reviewed (--require-reviewed)");
  }

  if (errors.length) failed++;
  if (warnings.length) warned++;
  const mark = errors.length ? "✗" : warnings.length ? "!" : "✓";
  console.log(`${mark} ${file}`);
  for (const e of errors) console.log(`    error: ${e}`);
  for (const w of warnings) console.log(`    warn:  ${w}`);
}

console.log(
  `\n${files.length} fixture(s): ${files.length - failed} valid, ${failed} invalid, ${warned} with warnings`
);
process.exit(failed > 0 ? 1 : 0);
