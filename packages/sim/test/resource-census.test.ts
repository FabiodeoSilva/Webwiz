import { describe, expect, it } from "vitest";
import { resourceErrors, type SolverBody, type SolverExpectation } from "./support/resource-census.js";

const walls: SolverBody = { fixtures: [0, 1, 2].map((id) => ({ kind: "wall", id })) };
const bodies: SolverBody[] = [walls,
  { fixtures: [{ kind: "platform", id: 2 }, { kind: "platform", id: 2 }] },
  { fixtures: [{ prop: 7 }] },
  { fixtures: [{ piece: 8, atom: "a" }, { piece: 8, atom: "b" }] },
];
const expected: SolverExpectation = { statics: 1, staticFixtures: new Map([["platform:2", 2]]), props: [{ id: 7, fixtures: 1 }], attached: [{ id: 8, atoms: ["a", "b"] }], pockets: [] };

describe("resource census (planted solver corruption)", () => {
  it("counts a pocket behind the page, and finds one left after its matter is gone (ADR-031)", () => {
    const pocket: SolverBody = { fixtures: [0, 1, 2].map(() => ({ pocket: 4 })) };
    expect(resourceErrors([...bodies, pocket], { ...expected, pockets: [4] })).toEqual([]);
    expect(resourceErrors([...bodies, pocket], expected)).toContain("orphan solver body pocket:4");
  });
  it("accepts an ordinary prop, attached compound, split platform and walls", () => {
    expect(resourceErrors(bodies, expected)).toEqual([]);
  });
  it("detects a body forgotten by wrapper bookkeeping", () => {
    expect(resourceErrors([...bodies, { fixtures: [{ prop: 99 }] }], expected)).toContain("orphan solver body prop:99");
  });
  it("detects an equal-count replacement", () => {
    expect(resourceErrors([walls, bodies[1]!, { fixtures: [{ prop: 99 }] }, bodies[3]!], expected)).toContain("missing solver body prop:7");
  });
  it("detects an old wall left alive on reflow", () => {
    expect(resourceErrors([...bodies, walls], expected)).toContain("duplicate solver body wall");
  });
  it("detects a fixture left after rebuilding a compound", () => {
    const wrong: SolverBody = { fixtures: [{ piece: 8, atom: "a" }, { piece: 8, atom: "b" }, { piece: 8, atom: "b" }] };
    expect(resourceErrors([...bodies.slice(0, 3), wrong], expected)).toContain("fixture count for piece:8: 3 instead of 2");
  });
  it("detects a same-count stale fixture", () => {
    const wrong: SolverBody = { fixtures: [{ piece: 8, atom: "a" }, { piece: 8, atom: "old" }] };
    expect(resourceErrors([...bodies.slice(0, 3), wrong], expected)).toContain("wrong attached fixture identities in piece:8");
  });
  it("detects reused or mixed fixture ownership", () => {
    const wrong: SolverBody = { fixtures: [{ piece: 8, atom: "a" }, { piece: 9, atom: "b" }] };
    expect(resourceErrors([...bodies.slice(0, 3), wrong], expected)).toContain("mixed fixture identities in piece:8");
  });
  it("detects stale static fixtures after a hole changes geometry", () => {
    const changed = { ...expected, staticFixtures: new Map([["platform:2", 1]]) };
    expect(resourceErrors(bodies, changed)).toContain("fixture count for platform:2: 2 instead of 1");
  });
  it("detects a retained static from an old level", () => {
    const changed = { ...expected, staticFixtures: new Map([["platform:3", 2]]) };
    expect(resourceErrors(bodies, changed)).toContain("obsolete static body platform:2");
  });
  it("detects bodies with no fixtures", () => {
    expect(resourceErrors([...bodies, { fixtures: [] }], expected)).toContain("empty or untagged solver body");
  });
  it("accepts only the three-fixture wall when returned to idle", () => {
    const empty = { statics: 0, staticFixtures: new Map<string, number>(), props: [], attached: [], pockets: [] };
    expect(resourceErrors([walls], empty)).toEqual([]);
    expect(resourceErrors([walls, bodies[1]!], empty)).toContain("static body count 1 instead of 0");
  });
});
