// The lab's suggested verdicts (readings plan, part 3): what a check's reading says against what the
// settings in use say, or a count that must stay at zero, a floor, something that must happen. The
// owner still judges: a suggestion sits beside the check, never in its place. Pure.
import type { ExpectId } from "./lab-chambers";
import type { Readings } from "./lab-readings";

export type Rule =
  /** Within 5% of what the settings say. A jump reads every try (the closest one); a top speed, unless he went as fast as `unless`. */
  | { kind: "near"; reading: "jump" | "topSpeed"; expect: ExpectId; unless?: ExpectId }
  /** A count that must stay at zero (null until there's something to count). */
  | { kind: "zero"; reading: "freed" | "landingFreed" }
  /** At least a value: a floor, or something that must have happened (none yet: no suggestion). */
  | { kind: "atLeast"; reading: "fpsLow" | "unhooked" | "refused" | "freed"; value: number }
  /** It stays put: no prop went farther than this, px (a quarter of his hand's reach). */
  | { kind: "still"; within: number }
  /** Latin breaks into single letters. */
  | { kind: "letters" }
  /** Arabic and Japanese leave whole (no single letters). */
  | { kind: "whole" };

export type Suggestion = { verdict: "y" | "n" | null; expected?: number; measured?: number; delta?: number };

/** How close is close enough to what the settings say. */
export const TOLERANCE = 0.05;
const NONE: Suggestion = { verdict: null };

export const suggest = (rule: Rule, r: Readings, want: Record<ExpectId, number>): Suggestion => {
  switch (rule.kind) {
    case "near": {
      const expected = want[rule.expect];
      const tries = rule.reading === "jump" ? (r.tries.jump.length ? r.tries.jump : r.jump === null ? [] : [r.jump]) : r.topSpeed > 0 ? [r.topSpeed] : [];
      if (!tries.length || !(expected > 0)) return NONE;
      const measured = tries.reduce((a, b) => (Math.abs(b - expected) < Math.abs(a - expected) ? b : a));
      // He went faster than the run, toward the sprint: this top speed isn't the run's.
      if (rule.unless !== undefined && measured > (expected + want[rule.unless]) / 2) return NONE;
      const delta = (measured - expected) / expected;
      return { verdict: Math.abs(delta) <= TOLERANCE ? "y" : "n", expected, measured, delta };
    }
    case "zero": {
      // Freed: anything is a fail; nothing is a pass only once the section was sampled at all.
      const n = rule.reading === "freed" ? (r.freed > 0 ? r.freed : r.fpsLow === null ? null : 0) : r.landingFreed;
      return n === null ? NONE : { verdict: n === 0 ? "y" : "n", measured: n };
    }
    case "atLeast": {
      const n = rule.reading === "fpsLow" ? r.fpsLow : r[rule.reading];
      if (n === null) return NONE;
      if (rule.reading !== "fpsLow" && n < rule.value) return NONE; // it hasn't happened yet
      return { verdict: n >= rule.value ? "y" : "n", measured: n, expected: rule.value };
    }
    case "still":
      if (r.fpsLow === null) return NONE; // never sampled
      return { verdict: r.moved <= rule.within ? "y" : "n", measured: r.moved, expected: rule.within };
    case "letters": {
      const l = r.scripts.latin;
      return l.n === 0 || l.min === null ? NONE : { verdict: l.min === 1 ? "y" : "n", measured: l.min };
    }
    case "whole": {
      const { arabic, cjk } = r.scripts;
      if (arabic.n === 0 || cjk.n === 0 || arabic.min === null || cjk.min === null) return NONE;
      return { verdict: arabic.min > 1 && cjk.min > 1 ? "y" : "n", measured: Math.min(arabic.min, cjk.min) };
    }
  }
};
