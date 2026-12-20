import { describe, expect, it } from "vitest";
import { fractureCensus, type CensusBody, type CensusEvent } from "./support/fracture-census.js";

const originals = ["left", "right", "other"];
const bodies: CensusBody[] = [
  { id: 1, loose: true, atoms: ["left"] },
  { id: 2, loose: true, atoms: ["right"] },
  { id: 3, loose: false, atoms: ["other"] },
];
const holes = ["left", "right"];
const events: CensusEvent[] = [
  { kind: "loose", id: 1, atoms: ["left", "right"] },
  { kind: "split", from: 1, id: 2, atoms: ["right"] },
];

describe("fracture conservation oracle (planted corruption)", () => {
  it("accepts the exact identities, masks and split ownership", () => {
    expect(fractureCensus(originals, bodies, holes, events)).toEqual([]);
  });
  it("rejects a counterfeit replacement with identical cardinality", () => {
    const bad = [{ ...bodies[0]!, atoms: ["counterfeit"] }, ...bodies.slice(1)];
    expect(fractureCensus(originals, bad, holes, events)).toContain("unknown atom counterfeit");
    expect(fractureCensus(originals, bad, holes, events)).toContain("missing atom left");
  });
  it("rejects duplicate atoms even if the body sizes match", () => {
    expect(fractureCensus(originals, [bodies[0]!, { ...bodies[1]!, atoms: ["left"] }, bodies[2]!], holes, events)).toContain("duplicate atom left");
  });
  it("requires a mask for every loose identity, not only that existing masks belong to debris", () => {
    expect(fractureCensus(originals, bodies, ["left"], events)).toContain("loose atom without mask right");
  });
  it("rejects a same-count mask on the wrong source", () => {
    expect(fractureCensus(originals, bodies, ["left", "other"], events)).toContain("mask without loose atom other");
  });
  it("rejects two masks for a single source", () => {
    expect(fractureCensus(originals, bodies, ["left", "left"], events)).toContain("duplicate mask left");
  });
  it("rejects swapping the parent and child without changing any word or mask count", () => {
    const bad = [{ ...bodies[0]!, atoms: ["right"] }, { ...bodies[1]!, atoms: ["left"] }, bodies[2]!];
    expect(fractureCensus(originals, bad, holes, events)).toContain("event/body ownership mismatch 1");
  });
  it("rejects an orphan split and an empty parent", () => {
    expect(fractureCensus(originals, bodies, holes, [events[1]!])).toContain("split without parent 1");
    expect(fractureCensus(originals, bodies, holes, [events[0]!, { kind: "split", from: 1, id: 2, atoms: holes }])).toContain("split emptied parent 1");
  });
  it("rejects spurious atoms in the split event even if the rendered census is right", () => {
    expect(fractureCensus(originals, bodies, holes, [events[0]!, { kind: "split", from: 1, id: 2, atoms: ["other"] }])).toContain("split of absent atom other");
  });
  it("rejects a repeated loose event", () => {
    expect(fractureCensus(originals, bodies, holes, [...events, { kind: "loose", id: 4, atoms: ["left"] }])).toContain("atom freed twice left");
  });
});
