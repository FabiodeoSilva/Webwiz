// The lab's suggested verdicts (readings plan, part 3): what a check's reading says against what the
// settings in use say, or a count that must stay at zero, a floor, something that must happen. The
// owner still judges: a suggestion sits beside the check, never in its place. Pure.
//
// Part 4 (owner, 2026-12-29): each check reads its own target, a named specimen, not the room's
// totals; and a check never passes on a reading of 0, or on two identical readings it compares:
// it says it can't tell (inconclusive) instead.
import { DEFAULT_JAY_MATTER } from "@webwiz/content";
import { carryFactors } from "@webwiz/sim";
import type { ExpectId } from "./lab-chambers";
import type { Readings, Target } from "./lab-readings";

/** Specimens a check reads, by name (lib/lab-chambers.ts), with the locale key it is called by in the report. */
export type Group = { label: string; names: readonly string[] };

export type Rule =
  /** Within 5% of what the settings say. A jump reads every try (the closest one); a top speed, unless he went as fast as `unless`. */
  | { kind: "near"; reading: "jump" | "airJump" | "topSpeed"; expect: ExpectId; unless?: ExpectId }
  /** A count that must stay at zero (null until there's something to count: a landing, a drop's landing). */
  | { kind: "zero"; reading: "freed" | "landingFreed" | "dropFreed" }
  /** At least a value: a floor, or something that must have happened (none yet: no suggestion). */
  | { kind: "atLeast"; reading: "fpsLow" | "unhooked" | "refused" | "freed"; value: number }
  /** At most what the settings say (a hinge's stops); nothing turned yet: no suggestion. */
  | { kind: "atMost"; reading: "swing"; expect: ExpectId }
  /** It stays put while he pulls on it: none of `of` went farther than this, px. Nothing pulled yet: no suggestion. */
  | { kind: "still"; of: Group; within: number }
  /** The fastest piece of `of` is slower than the fastest of `than`. */
  | { kind: "less"; of: Group; than: Group }
  /** `of`'s first loose piece is nearer the end his boot was at than the other. */
  | { kind: "split"; of: Group }
  /** He ran into it and nothing came off it. */
  | { kind: "intact"; of: Group }
  /** Latin breaks into single letters. */
  | { kind: "letters" }
  /** Arabic and Japanese leave whole: no more pieces of each than it had words before the kick. */
  | { kind: "whole" }
  /** A push read steady: his speed changes from one step to the next by at most 5% of it (ADR-029 decision 6, amended). */
  | { kind: "steady" }
  /** Heavy E: carrying, his top speed or jump is his own times the factor the carried mass gives (ADR-029 point 10). */
  | { kind: "carry"; reading: "carrySpeed" | "carryJump" }
  /** Heavy E: a throw of `of` freed more page pieces than a throw of `than` (both thrown). */
  | { kind: "more"; of: Group; than: Group };

/** `inconclusive`: there is a reading, but it can't decide: a reading of 0, or two that are the same. */
export type Suggestion = { verdict: "y" | "n" | null; expected?: number; measured?: number; delta?: number; inconclusive?: "zero" | "same" };

/** How close is close enough to what the settings say. */
export const TOLERANCE = 0.05;
/** Two readings closer than this share of the larger are the same reading. */
export const SAME = 0.01;
const NONE: Suggestion = { verdict: null };
const CANT = (why: "zero" | "same", over: Partial<Suggestion> = {}): Suggestion => ({ verdict: null, inconclusive: why, ...over });

/** A group's specimens as they read: the farthest moved, the fastest, the pieces off them, touched at all, and the first split. */
export const groupOf = (r: Readings, g: Group) => {
  const ts = g.names.map((n) => r.targets[n]).filter((t): t is Target => t !== undefined);
  return {
    moved: Math.max(0, ...ts.map((t) => t.moved)),
    speed: Math.max(0, ...ts.map((t) => t.speed)),
    pieces: ts.reduce((n, t) => n + t.pieces, 0),
    touched: ts.some((t) => t.touched),
    split: ts.find((t) => t.split)?.split ?? null,
    /** The most a throw of it freed; null: none of it was thrown. */
    hitFreed: ts.some((t) => t.hitFreed !== null) ? Math.max(0, ...ts.map((t) => t.hitFreed ?? 0)) : null,
  };
};

export const suggest = (rule: Rule, r: Readings, want: Record<ExpectId, number>): Suggestion => {
  switch (rule.kind) {
    case "near": {
      const expected = want[rule.expect];
      const tries = rule.reading === "jump" ? (r.tries.jump.length ? r.tries.jump : r.jump === null ? [] : [r.jump])
        : rule.reading === "airJump" ? (r.tries.airJump.length ? r.tries.airJump : r.airJump === null ? [] : [r.airJump])
        : r.topSpeed > 0 ? [r.topSpeed] : [];
      if (!tries.length || !(expected > 0)) return NONE;
      const measured = tries.reduce((a, b) => (Math.abs(b - expected) < Math.abs(a - expected) ? b : a));
      if (!(measured > 0)) return CANT("zero", { measured });
      // He went faster than the run, toward the sprint: this top speed isn't the run's.
      if (rule.unless !== undefined && measured > (expected + want[rule.unless]) / 2) return NONE;
      const delta = (measured - expected) / expected;
      return { verdict: Math.abs(delta) <= TOLERANCE ? "y" : "n", expected, measured, delta };
    }
    case "zero": {
      // Freed: anything is a fail; nothing is a pass only once the section was sampled at all.
      const n = rule.reading === "freed" ? (r.freed > 0 ? r.freed : r.fpsLow === null ? null : 0) : r[rule.reading];
      return n === null ? NONE : { verdict: n === 0 ? "y" : "n", measured: n };
    }
    case "atLeast": {
      const n = rule.reading === "fpsLow" ? r.fpsLow : r[rule.reading];
      if (n === null) return NONE;
      if (rule.reading !== "fpsLow" && n < rule.value) return NONE; // it hasn't happened yet
      return { verdict: n >= rule.value ? "y" : "n", measured: n, expected: rule.value };
    }
    case "atMost": {
      const expected = want[rule.expect], n = r[rule.reading];
      if (!(expected > 0)) return NONE;
      if (!(n > 0)) return r.unhooked > 0 || r.settle !== null ? CANT("zero", { measured: 0, expected }) : NONE;
      // A hundredth of a radian of slack: the solver's own give at a stop.
      return { verdict: n <= expected + 0.01 ? "y" : "n", measured: n, expected };
    }
    case "steady": {
      if (r.pushSpeed === null || r.pushJitter === null) return NONE;
      if (!(r.pushSpeed > 0)) return CANT("zero", { measured: r.pushJitter, expected: 0 });
      const expected = TOLERANCE * r.pushSpeed;
      return { verdict: r.pushJitter <= expected ? "y" : "n", measured: r.pushJitter, expected };
    }
    case "still": {
      if (r.strained === 0) return NONE; // he hasn't pulled on it yet: a 0 here would be no test at all
      const g = groupOf(r, rule.of);
      return { verdict: g.moved <= rule.within ? "y" : "n", measured: g.moved, expected: rule.within };
    }
    case "less": {
      const a = groupOf(r, rule.of).speed, b = groupOf(r, rule.than).speed;
      if (a === 0 && b === 0) return NONE;
      if (a === 0 || b === 0) return CANT("zero", { measured: a, expected: b });
      if (Math.abs(a - b) <= SAME * Math.max(a, b)) return CANT("same", { measured: a, expected: b });
      return { verdict: a < b ? "y" : "n", measured: a, expected: b };
    }
    case "split": {
      const s = groupOf(r, rule.of).split;
      if (!s) return NONE;
      const bootEnd = s.boot < 0.5 ? 0 : s.boot > 0.5 ? 1 : null;
      if (bootEnd === null) return CANT("same", { measured: s.at }); // his boot at its middle: no near end
      const near = Math.abs(s.at - bootEnd), far = Math.abs(s.at - (1 - bootEnd));
      if (Math.abs(near - far) <= SAME) return CANT("same", { measured: s.at }); // the whole word came off: no end split first
      return { verdict: near < far ? "y" : "n", measured: s.at, expected: bootEnd };
    }
    case "intact": {
      const g = groupOf(r, rule.of);
      if (!g.touched) return NONE;
      return { verdict: g.pieces === 0 ? "y" : "n", measured: g.pieces };
    }
    case "letters": {
      const l = r.scripts.latin;
      return l.n === 0 || l.min === null ? NONE : { verdict: l.min === 1 ? "y" : "n", measured: l.min };
    }
    case "carry": {
      // His own speed or jump in the same room, with nothing in hand, times the mass's factor (the shipped matter).
      const measured = rule.reading === "carrySpeed" ? r.carrySpeed : r.carryJump;
      const own = rule.reading === "carrySpeed" ? r.topSpeed : r.jump;
      if (r.carryKg === null || !measured || !own) return NONE;
      const f = carryFactors(r.carryKg, DEFAULT_JAY_MATTER);
      const expected = own * (rule.reading === "carrySpeed" ? f.run : f.jump);
      const delta = (measured - expected) / expected;
      return { verdict: Math.abs(delta) <= TOLERANCE ? "y" : "n", expected, measured, delta };
    }
    case "more": {
      const a = groupOf(r, rule.of).hitFreed, b = groupOf(r, rule.than).hitFreed;
      if (a === null || b === null) return NONE; // both must be thrown
      return { verdict: a > b ? "y" : "n", measured: a, expected: b };
    }
    case "whole": {
      // Owner, 2026-12-29: pieces against the words there were before the kick, not the smallest piece's letters.
      const { arabic, cjk } = r.scripts, w = r.words;
      if (!w || arabic.n === 0 || cjk.n === 0) return NONE;
      if (!(w.arabic > 0 && w.cjk > 0)) return CANT("zero");
      const over = Math.max(arabic.n - w.arabic, cjk.n - w.cjk);
      return { verdict: over <= 0 ? "y" : "n", measured: arabic.n + cjk.n, expected: w.arabic + w.cjk };
    }
  }
};
