// Slice 3f: the tunneling measurement (extension doc, Section 5.8). Props thrown at
// the speed cap down onto single text lines must never pass through them: thrown
// props are bullets, and a line is a one-way edge with no thickness.
//
// Runs Planck through sim's wrapper, in Node, on a Level the game scanned from a
// real page. For each line with room above it, it throws props from just above
// the line, at the cap, at a few angles. The independent geometric oracle checks
// sampled centre crossings from above and actual contact with row pieces.
// Starts inside solids are skipped; airborne timeouts never count as landings.
import { DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, type PropKind } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, type LevelInput, type Physics, type Platform } from "@webwiz/sim";
import { crossingOracle, touchesRow } from "./tunneling-oracle";

/** Props from a one-letter word to a heading, px. */
export const PROP_SIZES: readonly { kind: PropKind; w: number; h: number }[] = [
  { kind: "word", w: 10, h: 16 },
  { kind: "word", w: 60, h: 20 },
  { kind: "heading", w: 300, h: 32 },
];
/** Degrees off straight down, aimed anywhere on a line (plus ±60° aimed at its ends). */
export const ANGLES_DEG = [0, 30, 60] as const;
/** The most room above a line a throw starts from, px (lines are about 22 px apart). */
const MAX_DROP_PX = 64;
const MAX_STEPS = 60;
/** Lines at least this wide count toward the landing check: on narrower ones (table cells), a 60° throw from an end overshoots by design. */
export const WIDE_LINE_PX = 120;

type Size = (typeof PROP_SIZES)[number];
type Outcome = "through" | "landed" | "other" | "timeout";

export type TunnelingResult = {
  speedPx: number;
  lines: number;
  throws: number;
  passThroughs: number;
  landed: number;
  /** Bounced off, or slid past the end of the line and its pieces, before settling. */
  other: number;
  /** Still airborne at the step limit, not a confirmed landing. */
  timeout: number;
  /** Throws onto lines at least WIDE_LINE_PX wide, and how many of them landed (the landing check). */
  wideThrows: number;
  wideLanded: number;
  /** Throws not made: the start would overlap a solid. */
  skippedInSolid: number;
  examples: { platform: number; size: string; angle: number; y: number; start: { x: number; y: number }; throwIndex: number }[];
};

export const measureTunneling = (input: LevelInput, seed = 1): TunnelingResult => {
  const level = buildLevel(input);
  const rng = seededRng(seed);
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(seed + 1) });
  const speed = physics.speedCapPx;
  const r: TunnelingResult = { speedPx: speed, lines: 0, throws: 0, passThroughs: 0, landed: 0, other: 0, timeout: 0, wideThrows: 0, wideLanded: 0, skippedInSolid: 0, examples: [] };
  const covered = new Set<number>();
  // Geometry is immutable over the throws; cache each row and room once per line.
  const geometry = new Map<number, { room: number; row: Platform[] }>();

  for (const size of PROP_SIZES) {
    for (const p of level.platforms) {
      if (p.kind !== "line" || p.x1 - p.x0 < size.w + 2) continue;
      // The room above: up to the nearest platform above that overlaps this one.
      let cached = geometry.get(p.id);
      if (!cached) {
        const above = level.platformsIn(p.x0, p.y - MAX_DROP_PX, p.x1, p.y - 1).filter((q) => q.y < p.y - 1);
        cached = {
          room: Math.min(MAX_DROP_PX, ...above.map((q) => p.y - q.y)),
          row: level.platformsIn(-1e6, p.y - 1, 1e6, p.y + 1).filter((q) => q.kind === "line" && Math.abs(q.y - p.y) < 1),
        };
        geometry.set(p.id, cached);
      }
      const { room, row } = cached;
      if (room < size.h + 2) continue;
      // Aimed at a random point on the line at each angle, and at each end at 60° inward.
      const aims: { angle: number; tx: () => number }[] = [
        ...ANGLES_DEG.map((angle) => ({ angle, tx: () => p.x0 + size.w / 2 + rng() * (p.x1 - p.x0 - size.w) })),
        { angle: 60, tx: () => p.x0 + (rng() - 0.5) * size.w },
        { angle: -60, tx: () => p.x1 + (rng() - 0.5) * size.w },
      ];
      for (const { angle, tx: aim } of aims) {
        const a = (angle * Math.PI) / 180;
        const vx = Math.sin(a) * speed;
        const vy = Math.cos(a) * speed;
        // The bottom starts a random sub-pixel distance above the line.
        const drop = 1 + rng() * (room - size.h - 1);
        const cy = p.y - drop - size.h / 2;
        const tx = aim();
        const cx = tx - vx * (drop / vy);
        if (level.solidsIn(cx - size.w / 2, cy - size.h / 2, cx + size.w / 2, cy + size.h / 2).length > 0) {
          r.skippedInSolid++;
          continue;
        }
        covered.add(p.id);
        r.throws++;
        const outcome = throwAt(physics, p, row, size, cx, cy, vx, vy);
        const wide = p.x1 - p.x0 >= WIDE_LINE_PX;
        if (wide) r.wideThrows++;
        if (outcome === "landed") {
          r.landed++;
          if (wide) r.wideLanded++;
        }
        else if (outcome === "other") r.other++;
        else if (outcome === "timeout") r.timeout++;
        else {
          r.passThroughs++;
          if (r.examples.length < 10) r.examples.push({ platform: p.id, size: `${size.w}x${size.h}`, angle, y: p.y, start: { x: cx, y: cy }, throwIndex: r.throws });
        }
      }
    }
  }
  r.lines = covered.size;
  return r;
};

const throwAt = (physics: Physics, p: Platform, row: readonly Platform[], size: Size, cx: number, cy: number, vx: number, vy: number): Outcome => {
  const id = physics.addProp({ kind: size.kind, x: cx, y: cy, w: size.w, h: size.h });
  if (id === null) throw new Error("no room for a prop");
  try {
    physics.throwProp(id, vx, vy);
    const crossed = crossingOracle(physics.prop(id), p);
    for (let i = 0; i < MAX_STEPS; i++) {
      physics.step();
      const s = physics.prop(id);
      if (crossed(s)) return "through";
      if (s.y > p.y) return "other";
      if (s.sleeping) return touchesRow(s, row) ? "landed" : "other";
    }
    return touchesRow(physics.prop(id), row) ? "landed" : "timeout";
  } finally {
    physics.removeProp(id);
  }
};
