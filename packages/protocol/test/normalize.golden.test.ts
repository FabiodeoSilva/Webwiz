import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NORM_VERSION, blockRef, normalize } from "../src/index.js";
import { contentTree } from "./support/html.js";

// Golden harness for protocol/normalize (CLAUDE.md rule 9, CI gate "normalization
// goldens match normVersion").
//
// Each case is a pair of pages: <name>.legacy.html (the old parser's markup) and
// <name>.parsoid.html (the new engine's markup) for the same article. Both must
// produce identical blocks and hashes (ADR-001's cross-engine requirement), and
// the result must match <name>.golden.json.
//
// These cases are small synthetic pages written for the rules. Saved Wikipedia
// pages from tools/fixture-capture join them in packages/test-fixtures once
// capture runs (spikes S5 and S11).
//
// To regenerate after an intended rule change: bump NORM_VERSION, then run
// `pnpm --filter @webwiz/protocol golden:update`.

const dir = join(dirname(fileURLToPath(import.meta.url)), "golden");
const update = process.env["UPDATE_GOLDENS"] === "1";

type Golden = { normVersion: number; blocks: unknown[] };

const render = (html: string) =>
  normalize(contentTree(html)).map((b) => ({
    kind: b.kind,
    text: b.text,
    section: b.sectionPath.join(" > "),
    ref: blockRef(b),
  }));

const cases = readdirSync(dir)
  .filter((f) => f.endsWith(".legacy.html"))
  .map((f) => f.slice(0, -".legacy.html".length))
  .sort();

describe("normalization goldens", () => {
  it("has at least one case", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  describe.each(cases)("%s", (name) => {
    const legacy = render(readFileSync(join(dir, `${name}.legacy.html`), "utf8"));
    const parsoid = render(readFileSync(join(dir, `${name}.parsoid.html`), "utf8"));
    const goldenPath = join(dir, `${name}.golden.json`);

    it("produces identical blocks from both HTML engines", () => {
      expect(parsoid).toEqual(legacy);
    });

    it("matches the golden file for this normVersion", () => {
      if (update) {
        const golden: Golden = { normVersion: NORM_VERSION, blocks: legacy };
        writeFileSync(goldenPath, JSON.stringify(golden, null, 2) + "\n");
        return;
      }
      expect(existsSync(goldenPath), `missing ${name}.golden.json: run golden:update`).toBe(true);
      const golden = JSON.parse(readFileSync(goldenPath, "utf8")) as Golden;
      expect(
        golden.normVersion,
        `${name}.golden.json was made with normVersion ${golden.normVersion}, but NORM_VERSION is ${NORM_VERSION}: run golden:update`,
      ).toBe(NORM_VERSION);
      expect(
        legacy,
        `normalization output changed without a normVersion bump: if intended, bump NORM_VERSION and run golden:update`,
      ).toEqual(golden.blocks);
    });
  });
});
