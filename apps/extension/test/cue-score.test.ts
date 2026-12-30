// The grab cue's choice (cue step 1): the score and the stickiness.
import { CUE_COST_FLOOR_PX, CUE_HOLD_MS } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import { choose, cueCost, isFunctionWord, type Candidate, type Reach } from "../lib/cue-score";

const word = (key: string, x: number, y = 100, text: string | null = key, kind = "word", w = 40, h = 20): Candidate => ({ key, x, y, w, h, kind, text });
const standing: Reach = { hands: { x: 100, y: 110 }, facing: 1, vx: 0, vy: 0 };
const walking: Reach = { ...standing, vx: 220 };
const at = { x: 0, y: 0 };

describe("the grab cue's score", () => {
  it("is the distance from his hands as they'll be in 0.1 s: walking, the word ahead wins", () => {
    const behind = word("behind", 30), ahead = word("ahead", 140);
    // Standing, both are 30 px away (the behind one also against his facing).
    expect(cueCost(behind, standing)).toBeGreaterThan(cueCost(ahead, standing));
    // Walking at 220 px/s his hands will be at 122: the ahead word is 18 px away, then the floor.
    expect(cueCost(ahead, walking)).toBe(Math.max(CUE_COST_FLOOR_PX, 18 - 10));
    expect(cueCost(behind, walking)).toBeGreaterThan(cueCost(behind, standing));
  });
  it("prefers the word at hand height, and headings, links and images over short function words", () => {
    const level = word("level", 100, 100), above = word("above", 100, 60);
    expect(cueCost(level, standing)).toBeLessThan(cueCost(above, standing));
    const far = (text: string, kind = "word") => cueCost(word(text, 160, 100, text, kind), standing);
    expect(far("the")).toBeGreaterThan(far("lamp"));
    expect(far("Atlas", "heading")).toBeLessThan(far("lamp"));
    expect(far("x", "image")).toBeLessThan(far("lamp"));
    expect(isFunctionWord("The,")).toBe(true);
    expect(isFunctionWord("theme")).toBe(false);
  });
  it("never goes under the floor, so a share of it means something", () => {
    expect(cueCost(word("inside", 90, 100, "inside", "heading"), standing)).toBe(CUE_COST_FLOOR_PX);
  });
});

describe("the grab cue's stickiness", () => {
  const r: Reach = { hands: { x: 100, y: 110 }, facing: 1, vx: 0, vy: 0 };
  const held = (pick: Candidate, since: number, valid = true) => ({ pick, at, since, valid });
  const cur = word("cur", 140); // 40 px away, at hand height: costs 30
  it("takes the best at once when it holds nothing, or what it held is gone", () => {
    expect(choose(null, { pick: cur, at }, r, 0)?.pick.key).toBe("cur");
    expect(choose(held(cur, 0, false), { pick: word("b", 150), at }, r, 10)?.pick.key).toBe("b");
  });
  it("keeps its target against a rival less than 25% better, however long it held", () => {
    const rival = word("rival", 134); // costs 24: 80% of it
    expect(choose(held(cur, 0), { pick: rival, at }, r, 10_000)?.pick.key).toBe("cur");
  });
  it("moves to a rival 25% better or more, but only once held 200 ms", () => {
    const rival = word("rival", 128); // costs 18: 60% of it
    expect(choose(held(cur, 0), { pick: rival, at }, r, CUE_HOLD_MS - 1)?.pick.key).toBe("cur");
    const moved = choose(held(cur, 0), { pick: rival, at }, r, CUE_HOLD_MS);
    expect(moved?.pick.key).toBe("rival");
    expect(moved?.since).toBe(CUE_HOLD_MS);
  });
  it("keeps the time it started holding when the best is itself", () => {
    expect(choose(held(cur, 5), { pick: cur, at }, r, 900)?.since).toBe(5);
  });
});
