// A2 (decision record, finding 2): destination-safe healing at the cap. The eight
// acceptance cases on the selection helper, one each.
import { describe, expect, it } from "vitest";
import { pickAtCap, type CapCandidate } from "../lib/piece-heal";

const JAY = { x: 0, y: 0, w: 40, h: 60 };
const idle = (key: string, over: Partial<CapCandidate<string>> = {}): CapCandidate<string> => ({
  key,
  looseSince: 10,
  box: { x: 500, y: 0, w: 30, h: 16 },
  held: false,
  stoodOn: false,
  supporting: false,
  touchingWizard: false,
  destinationBlocked: false,
  sourceCurrent: true,
  ...over,
});

describe("A2: which compound goes home at the cap", () => {
  it("1. the oldest eligible compound goes first", () => {
    expect(pickAtCap([idle("new", { looseSince: 20 }), idle("old", { looseSince: 5 })], JAY)).toBe("old");
  });

  it("2. among equals, the farthest from the wizard", () => {
    expect(pickAtCap([idle("near", { box: { x: 100, y: 0, w: 30, h: 16 } }), idle("far", { box: { x: 900, y: 0, w: 30, h: 16 } })], JAY)).toBe("far");
  });

  it("3. a held compound (or one in a grab awaiting its answer) stays", () => {
    expect(pickAtCap([idle("held", { looseSince: 1, held: true }), idle("free")], JAY)).toBe("free");
  });

  it("4. the one the wizard stands on stays", () => {
    expect(pickAtCap([idle("under", { looseSince: 1, stoodOn: true }), idle("free")], JAY)).toBe("free");
  });

  it("5. one holding a body up in the contact graph stays (the wizard on a prop on it included)", () => {
    expect(pickAtCap([idle("holding", { looseSince: 1, supporting: true }), idle("free")], JAY)).toBe("free");
  });

  it("6. one whose hole the wizard is in stays (the destination isn't clear)", () => {
    expect(pickAtCap([idle("jayInHole", { looseSince: 1, destinationBlocked: true }), idle("free")], JAY)).toBe("free");
  });

  it("7. one whose source changed under any atom stays: whole compound or nothing", () => {
    expect(pickAtCap([idle("stale", { looseSince: 1, sourceCurrent: false }), idle("free")], JAY)).toBe("free");
  });

  it("8. no eligible candidate: nothing heals (the cap reports no room)", () => {
    expect(
      pickAtCap(
        [idle("a", { held: true }), idle("b", { stoodOn: true }), idle("c", { touchingWizard: true }), idle("d", { destinationBlocked: true }), idle("e", { sourceCurrent: false })],
        JAY,
      ),
    ).toBeNull();
  });
});

describe("ADR-030, decision 5: dormant matter goes home first at a cap", () => {
  it("a dormant compound goes before an older awake one; among dormant ones, the oldest then the farthest", () => {
    expect(pickAtCap([idle("awake-old", { looseSince: 1 }), idle("dormant-new", { looseSince: 50, dormant: true })], JAY)).toBe("dormant-new");
    expect(pickAtCap([idle("d-new", { looseSince: 30, dormant: true }), idle("d-old", { looseSince: 20, dormant: true })], JAY)).toBe("d-old");
    expect(pickAtCap([idle("d-near", { dormant: true, box: { x: 100, y: 0, w: 30, h: 16 } }), idle("d-far", { dormant: true, box: { x: 900, y: 0, w: 30, h: 16 } })], JAY)).toBe("d-far");
  });
  it("a dormant one that may not go (it holds something up, or its home is blocked) doesn't", () => {
    expect(pickAtCap([idle("d", { dormant: true, supporting: true }), idle("awake")], JAY)).toBe("awake");
    expect(pickAtCap([idle("d", { dormant: true, destinationBlocked: true })], JAY)).toBeNull();
  });
});
