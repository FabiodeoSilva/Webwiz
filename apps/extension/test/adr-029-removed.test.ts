// ADR-029 (Jay meets matter): the legacy contact paths are gone, not just unused. Jay meets
// props only through his kinematic body and the controller's contact reports (decisions 2–4);
// the centre push, its share and cap, and the preview's moving-support path left with it (decision 7).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REMOVED = ["PUSH_SHARE", "PUSH_MAX_PX_S", "unifiedPropContacts", "unifiedContacts", "landedOnProp", "landedOn", "host.push", "physics.push"];

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "node_modules" || e.name.startsWith(".") ? [] : sourceFiles(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

const ROOTS = ["../../packages/sim/src", "../../packages/sim/test", "lib", "entrypoints", "test", "e2e"].map((d) => join(__dirname, "..", d));
const SELF = join(__dirname, "adr-029-removed.test.ts");

describe("ADR-029: the removed contact paths", () => {
  it("no source names the centre push, its share or cap, or the old landing and moving-support paths", () => {
    const files = ROOTS.flatMap(sourceFiles).filter((f) => f !== SELF);
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((f) => {
      const text = readFileSync(f, "utf8");
      return REMOVED.filter((name) => new RegExp(`\\b${name.replace(".", "\\.")}\\b`).test(text)).map((name) => `${name} in ${f}`);
    });
    expect(found).toEqual([]);
  });
});
