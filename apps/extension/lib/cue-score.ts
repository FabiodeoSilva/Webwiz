// The grab cue's choice (cue step 1, architect 2026-12-29): a score for each candidate in reach, and
// stickiness, so the cue holds still while he walks and moves when something clearly better comes by.
// Pure: no DOM; time arrives as `now`.
import {
  CUE_BEHIND_PX, CUE_COST_FLOOR_PX, CUE_FUNCTION_PX, CUE_FUNCTION_WORDS, CUE_HAND_HEIGHT_PX, CUE_HOLD_MS, CUE_KIND_PX, CUE_KINDS,
  CUE_LOOKAHEAD_S, CUE_SWITCH_RATIO,
} from "@webwiz/content";

export type Box = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };
export type Candidate = Box & { key: string; kind: string; text: string | null };
/** Where his hands are, which way he faces, and how fast he moves (px/s). */
export type Reach = { hands: Point; facing: 1 | -1; vx: number; vy: number };

const FUNCTION = new Set(CUE_FUNCTION_WORDS);
const clean = (text: string) => text.trim().toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
export const isFunctionWord = (text: string | null) => text !== null && FUNCTION.has(clean(text));

/** Where his hands will be in CUE_LOOKAHEAD_S. */
export const ahead = (r: Reach): Point => ({ x: r.hands.x + r.vx * CUE_LOOKAHEAD_S, y: r.hands.y + r.vy * CUE_LOOKAHEAD_S });

/** A candidate's cost, px: lower is better. */
export const cueCost = (c: Candidate, r: Reach): number => {
  const p = ahead(r);
  const dx = Math.max(c.x - p.x, 0, p.x - (c.x + c.w)), dy = Math.max(c.y - p.y, 0, p.y - (c.y + c.h));
  let cost = Math.hypot(dx, dy);
  // Wholly behind his hands, against his facing.
  if (r.facing * (c.x + c.w / 2 - r.hands.x) < -c.w / 2) cost += CUE_BEHIND_PX;
  if (p.y >= c.y && p.y <= c.y + c.h) cost -= CUE_HAND_HEIGHT_PX;
  if (CUE_KINDS.includes(c.kind)) cost -= CUE_KIND_PX;
  else if (isFunctionWord(c.text)) cost += CUE_FUNCTION_PX;
  return Math.max(CUE_COST_FLOOR_PX, cost);
};

export type Held = { pick: Candidate; at: Point; since: number };

/**
 * The cue's target now. `current` is what it marks (null: nothing), or null when it is gone or
 * out of reach; `best` is the cheapest candidate. It moves at once from nothing, and otherwise only
 * when the best costs CUE_SWITCH_RATIO of the current or less, and the current was held CUE_HOLD_MS.
 */
export const choose = (current: (Held & { valid: boolean }) | null, best: { pick: Candidate; at: Point } | null, r: Reach, now: number): Held | null => {
  const kept = current && current.valid ? current : null;
  if (!best) return kept;
  if (!kept) return { ...best, since: now };
  if (best.pick.key === kept.pick.key) return { ...kept, pick: best.pick, at: best.at };
  if (now - kept.since < CUE_HOLD_MS) return kept;
  return cueCost(best.pick, r) <= CUE_SWITCH_RATIO * cueCost(kept.pick, r) ? { ...best, since: now } : kept;
};
