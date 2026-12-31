// Grab reach (owner's playtest, 12-30): in the air his hands reach from his drawn body,
// above his head too; a loose word near him wins over the page's word.
import { LOOSE_PREFERENCE_PX, TARGET_REACH_PX } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import { grabPointIn, handsFor, looseWins } from "../lib/reach-aim";

// His feet box (54 × 44) and the 220 px body drawn above it.
const feet = { x: 100, y: 400, w: 54, h: 44, facing: 1 as const };
const body = { x: 100, y: 224, w: 54, h: 220 };
const r = TARGET_REACH_PX;

describe("grab reach", () => {
  it("on the ground his hands stay in front of his feet box, as before", () => {
    expect(handsFor({ ...feet, airborne: false }, body, r, { x: 120, y: 150, w: 40, h: 20 })).toEqual({ x: 154, y: 400 + 44 * 0.4 });
  });

  // A tall target (a paragraph) beside him: the hand point decides which of its words he takes.
  it("in the air he takes the word level with his body, above his head too, not the one at his feet", () => {
    const high = { x: 160, y: 100, w: 300, h: 200 }; // a paragraph beside and above him: 100..300
    const air = grabPointIn({ ...feet, airborne: true }, body, r, high);
    const ground = grabPointIn({ ...feet, airborne: false }, body, r, high);
    expect(air.y).toBe(200); // its middle: within his reach, above his head (224)
    expect(air.y).toBeLessThan(body.y);
    expect(ground.y).toBe(299); // on the ground, the line nearest his feet box, as before
  });

  it("in the air beside a paragraph he takes the word at his chest", () => {
    const beside = { x: 160, y: 200, w: 300, h: 260 }; // 200..460, beside him
    const at = grabPointIn({ ...feet, airborne: true }, body, r, beside);
    expect(at.y).toBe(330); // the paragraph's middle, within his body
    expect(at.x).toBe(161);
  });

  it("a loose word in reach wins over the page's word he stands among; one past his reach doesn't", () => {
    expect(looseWins({ gap: 40 }, 0, LOOSE_PREFERENCE_PX)).toBe(true);
    expect(looseWins({ gap: r }, 0, LOOSE_PREFERENCE_PX)).toBe(true);
    expect(looseWins({ gap: 30 }, null, LOOSE_PREFERENCE_PX)).toBe(true);
    expect(looseWins({ gap: 40 }, 0, 0)).toBe(false); // without the preference the page's word would win
  });
});
