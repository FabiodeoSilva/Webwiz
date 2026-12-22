// ADR-031 (planes of existence), "Removed": no reference to `leftHands` remains, and no
// collision check reads `mode === "carried"`. A carried prop is in Near, and what touches
// what is the plane's alone; "carried" still means "in his hand" for the hand's own logic.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REMOVED = ["leftHands", "clearLeftHands", "bornInJay", "inJayColumn", "MASK_CARRIED", "maskOf"];

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "node_modules" || e.name.startsWith(".") ? [] : sourceFiles(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

const ROOTS = ["../../packages/sim/src", "../../packages/sim/test", "lib", "entrypoints", "test", "e2e"].map((d) => join(__dirname, "..", d));
const SELF = join(__dirname, "adr-031-removed.test.ts");
const PHYSICS = join(__dirname, "../../../packages/sim/src/physics");
/** The modules where Planck's contacts are made, filtered and judged (Jay's: his pre-solve). */
const COLLISION = ["contact.ts", "statics.ts", "admission.ts"].map((f) => readFileSync(join(PHYSICS, f), "utf8"));
const jay = readFileSync(join(PHYSICS, "jay.ts"), "utf8");
const preSolve = jay.slice(jay.indexOf("host.jayPreSolve ="), jay.indexOf("\n  };", jay.indexOf("host.jayPreSolve =")));

describe("ADR-031: the removed collision exceptions", () => {
  it("no source names leftHands, its helpers, or the carried mask", () => {
    const files = ROOTS.flatMap(sourceFiles).filter((f) => f !== SELF);
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((f) => {
      const text = readFileSync(f, "utf8");
      return REMOVED.filter((name) => new RegExp(`\\b${name}\\b`).test(text)).map((name) => `${name} in ${f}`);
    });
    expect(found).toEqual([]);
  });

  it("no collision module reads the carried mode: contact is by plane", () => {
    expect(preSolve.length).toBeGreaterThan(200);
    const found = [...COLLISION, preSolve].filter((text) => /mode\s*[!=]==\s*"carried"/.test(text)).map((t) => t.slice(0, 80));
    expect(found).toEqual([]);
  });
});
