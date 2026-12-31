// P3 A2, L7 stage 2 (docs/plans/P3.md): a layout change reconciles only the regions it
// affects. A block is a region. If every one of its text lines is still there, covering the
// same characters at the same width, and all moved together, the block only shifted: its
// matter keeps its identity, its damage and its place, moved with it. Any other block reflowed,
// and its matter is restored, as a whole cohort or not at all. Pure: lines and pieces come in
// as data, and the plan goes out.

/** A text line of a level: its block (`fp:occ`), the characters it covers, and where it is, document px. */
export type LineRecord = { block: string; start: number; end: number; x0: number; x1: number; y: number };
export type Shift = { dx: number; dy: number };
type Box = { x: number; y: number; w: number; h: number };

/** Position and width agree within this, px (the scan's own rounding). */
export const RIGID_TOLERANCE_PX = 0.5;

/** The blocks that moved rigidly between two levels (or not at all), with their shift. */
export const rigidBlocks = (before: readonly LineRecord[], after: readonly LineRecord[], tol = RIGID_TOLERANCE_PX): Map<string, Shift> => {
  const group = (lines: readonly LineRecord[]) => {
    const m = new Map<string, Map<string, LineRecord>>();
    for (const l of lines) {
      const of = m.get(l.block) ?? new Map<string, LineRecord>();
      of.set(`${l.start}-${l.end}`, l);
      m.set(l.block, of);
    }
    return m;
  };
  const was = group(before);
  const now = group(after);
  const out = new Map<string, Shift>();
  for (const [block, lines] of was) {
    const next = now.get(block);
    if (!next || next.size !== lines.size) continue;
    let shift: Shift | null = null;
    let rigid = true;
    for (const [span, a] of lines) {
      const b = next.get(span);
      if (!b || Math.abs(b.x1 - b.x0 - (a.x1 - a.x0)) > tol) { rigid = false; break; }
      const s = { dx: b.x0 - a.x0, dy: b.y - a.y };
      if (shift && (Math.abs(s.dx - shift.dx) > tol || Math.abs(s.dy - shift.dy) > tol)) { rigid = false; break; }
      shift ??= s;
    }
    if (rigid && shift) out.set(block, shift);
  }
  return out;
};

/** Why a piece was restored rather than kept: the reset-reason counters. */
export type HealReason = "flying" | "not-text" | "source-reflowed" | "source-changed" | "no-support" | "support-reflowed" | "moved-apart" | "traps-jay" | "cohort";

/** A loose piece as the game sees it at the epoch. */
export type EpochPiece<K> = {
  key: K;
  /** Pieces that heal together (they share a source mask). */
  cohort: string;
  held: boolean;
  resting: boolean;
  /** The blocks of its words; null when any atom isn't a word (a rule, an image, a paint tile). */
  blocks: readonly string[] | null;
  /** Whether its words' text is still where it was read. */
  intact: boolean;
  /** The blocks of the lines it rests on, in the old level; empty when it rests on none. */
  support: readonly string[];
  /** The loose pieces it rests on, when it rests on no line: it moves with them, or is restored. */
  on?: readonly K[];
  box: Box;
};

export type EpochPlan<K> = { keep: Map<K, Shift>; heal: K[]; reasons: Partial<Record<HealReason, number>> };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const same = (a: Shift, b: Shift) => Math.abs(a.dx - b.dx) <= RIGID_TOLERANCE_PX && Math.abs(a.dy - b.dy) <= RIGID_TOLERANCE_PX;

/**
 * What the epoch does with each loose piece. Held pieces stay as they are. A resting piece
 * whose words and support are all in rigid blocks moving together moves with them, unless
 * that would put it inside Jay. Everything else is restored, and so is the rest of its cohort.
 */
export const planEpoch = <K>(pieces: readonly EpochPiece<K>[], rigid: ReadonlyMap<string, Shift>, jay: Box | null): EpochPlan<K> => {
  const reasons: Partial<Record<HealReason, number>> = {};
  const decided = new Map<K, Shift | HealReason>();
  for (const p of pieces) {
    if (p.held) continue;
    const why = ((): Shift | HealReason => {
      if (!p.resting) return "flying";
      if (p.blocks === null) return "not-text";
      if (p.blocks.some((b) => !rigid.has(b))) return "source-reflowed";
      if (!p.intact) return "source-changed";
      if (p.support.length === 0) return "no-support"; // unless it rests on pieces that move (below)
      if (p.support.some((b) => !rigid.has(b))) return "support-reflowed";
      const shift = rigid.get(p.support[0]!)!;
      if ([...p.blocks, ...p.support].some((b) => !same(rigid.get(b)!, shift))) return "moved-apart";
      if (jay && overlaps({ ...p.box, x: p.box.x + shift.dx, y: p.box.y + shift.dy }, jay)) return "traps-jay";
      return shift;
    })();
    decided.set(p.key, why);
  }
  // A piece resting only on other pieces moves with them when they all move the same way.
  for (let changed = true; changed;) {
    changed = false;
    for (const p of pieces) {
      if (decided.get(p.key) !== "no-support" || !p.on || p.on.length === 0 || p.support.length > 0) continue;
      const under = p.on.map((k) => decided.get(k));
      if (!under.every((d): d is Shift => typeof d === "object") || !under.every((d) => same(d, under[0]!))) continue;
      const shift = under[0]!;
      if (p.blocks!.some((b) => !rigid.has(b) || !same(rigid.get(b)!, shift))) continue;
      if (jay && overlaps({ ...p.box, x: p.box.x + shift.dx, y: p.box.y + shift.dy }, jay)) continue;
      decided.set(p.key, shift);
      changed = true;
    }
  }
  // A cohort heals together or not at all.
  const healingCohorts = new Set(pieces.filter((p) => typeof decided.get(p.key) === "string").map((p) => p.cohort));
  const keep = new Map<K, Shift>();
  const heal: K[] = [];
  for (const p of pieces) {
    const d = decided.get(p.key);
    if (d === undefined) continue;
    const reason: HealReason | null = typeof d === "string" ? d : healingCohorts.has(p.cohort) ? "cohort" : null;
    if (reason) {
      heal.push(p.key);
      reasons[reason] = (reasons[reason] ?? 0) + 1;
    } else keep.set(p.key, d as Shift);
  }
  return { keep, heal, reasons };
};

/** Whether damage recorded under this key (a word's, `fp:occ:offset`) belongs to a block that only shifted. */
export const keptKey = (key: string, rigid: ReadonlyMap<string, Shift>): boolean => {
  const i = key.lastIndexOf(":");
  return i > 0 && rigid.has(key.slice(0, i));
};
