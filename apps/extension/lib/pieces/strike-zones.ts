// P3 A1, matter everywhere (docs/plans/P3.md): the live zone is where bodies wake, not the edge
// of the world. Beside Jay's own zone, every body moving fast enough brings a small zone of its
// own, so a blow anywhere on the page meets attached words as a blow beside him does. Pure: the
// bodies come in as data, and the zones go out as boxes, document px.
import type { StrikeZoneTuning } from "@webwiz/content";

export type Box = { x: number; y: number; w: number; h: number };
/** A body as the solver reports it: its centre, size and velocity, px and px/s. */
export type Mover = { id: number; x: number; y: number; w: number; h: number; vx: number; vy: number };
/** A strike zone: its body, and the box whose words are read for it. */
export type StrikeZone = { body: number; read: Box };

type Tuning = Omit<StrikeZoneTuning, "strikePieces">;

/**
 * The most attached atoms awake at once: his zone's cap and every strike zone's. The solver's
 * capacity (its `maxPieces`) is this, so the cap grows with the bodies moving, never with the page.
 */
export const awakeCapacity = (zoneCap: number, t: StrikeZoneTuning): number => zoneCap + t.strikeZones * t.strikePieces;

/** The box a body sweeps in `t` seconds from now, grown by `margin` on every side. */
const swept = (m: Mover, t: number, margin: number): Box => {
  const x0 = Math.min(m.x, m.x + m.vx * t) - m.w / 2 - margin;
  const y0 = Math.min(m.y, m.y + m.vy * t) - m.h / 2 - margin;
  const x1 = Math.max(m.x, m.x + m.vx * t) + m.w / 2 + margin;
  const y1 = Math.max(m.y, m.y + m.vy * t) + m.h / 2 + margin;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

const inside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/**
 * The strike zones for these bodies, the fastest first: at most `strikeZones`, none for a body
 * slower than `strikeSpeedMin`, and none whose sweep lies inside Jay's own zone (his zone reads
 * those words already). Ties are broken by body id, so the same bodies give the same zones.
 */
export const strikeZones = (movers: readonly Mover[], jayZone: Box | null, t: Tuning): StrikeZone[] => {
  const fast = movers
    .map((m) => ({ m, speed: Math.hypot(m.vx, m.vy) }))
    .filter(({ speed }) => speed >= t.strikeSpeedMin)
    .sort((a, b) => b.speed - a.speed || a.m.id - b.m.id);
  const out: StrikeZone[] = [];
  for (const { m } of fast) {
    if (out.length >= t.strikeZones) break;
    const read = swept(m, t.strikeLookaheadS, t.strikeMarginPx);
    if (jayZone && inside(read, jayZone)) continue;
    out.push({ body: m.id, read });
  }
  return out;
};

/**
 * Whether the zones read last still cover these bodies: each fast body's sweep over a third of
 * the lookahead lies inside the zone read for it. A body new to the list, or one about to leave
 * its zone, needs a read.
 */
export const strikeZonesDue = (movers: readonly Mover[], jayZone: Box | null, read: readonly StrikeZone[], t: Tuning): boolean => {
  for (const z of strikeZones(movers, jayZone, t)) {
    const was = read.find((r) => r.body === z.body);
    const m = movers.find((x) => x.id === z.body)!;
    if (!was || !inside(swept(m, t.strikeLookaheadS / 3, t.strikeMarginPx), was.read)) return true;
  }
  return false;
};
