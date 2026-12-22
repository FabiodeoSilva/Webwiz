// The constraint table of ADR-025, decision 4: the only legal combinations of the
// wizard's four dimensions, and timers that are plain, non-negative numbers. Test-only:
// test/support/setup.ts runs it after every step of every sim test.
import type { Contact, Locomotion, Posture, Wizard, World } from "../../src/world.js";

/** contact → posture → the locomotions allowed with it (hands: either, everywhere). */
const LEGAL: Readonly<Record<Contact["kind"], Partial<Record<Posture, readonly Locomotion[]>>>> = {
  ground: { stand: ["walk", "sprint"], crouch: ["walk", "slide"] },
  wall: { stand: ["walk"] },
  ledge: { stand: ["walk"] },
  air: { stand: ["walk", "sprint"], crouch: ["walk"] }, // crouched only until there's room to stand (B4-02)
};

const SIDES = new Set([-1, 1]);
const GROUNDS = new Set(["platform", "solid", "prop", "floor"]);

export const illegal = (w: Wizard): string | null => {
  const c = w.contact;
  switch (c.kind) {
    case "ground":
      if (!GROUNDS.has(c.surface.kind)) return `ground on ${c.surface.kind}`;
      break;
    case "wall":
      if (!SIDES.has(c.side) || (c.surface.kind !== "solid" && c.surface.kind !== "edge")) return "malformed wall";
      break;
    case "ledge":
      if (!SIDES.has(c.side) || (c.surface.kind !== "solid" && c.surface.kind !== "platform" && !(c.surface.kind === "prop" && Number.isSafeInteger(c.surface.id) && !!c.surface.fixture)) || !Number.isFinite(c.corner.x) || !Number.isFinite(c.corner.y)) return "malformed ledge";
      if (w.vx !== 0 || w.vy !== 0) return "moving while hanging";
      break;
    case "air":
      break;
    default:
      return `unknown contact ${(c as { kind: string }).kind}`;
  }
  const allowed = LEGAL[c.kind][w.posture];
  if (!allowed?.includes(w.locomotion)) return `${c.kind} + ${w.posture} + ${w.locomotion}`;
  if (w.hands !== "empty" && w.hands !== "carrying") return `hands ${String(w.hands)}`;
  for (const k of ["coyote", "jumpBuffer", "runHeld", "wallCoyote", "wallLock", "ledgeLock"] as const) {
    if (typeof w[k] !== "number" || !Number.isFinite(w[k]) || w[k] < 0) return `${k} = ${String(w[k])}`;
  }
  if (!Number.isInteger(w.airJumpsLeft) || w.airJumpsLeft < 0) return `airJumpsLeft = ${w.airJumpsLeft}`;
  if (!SIDES.has(w.lastWall)) return `lastWall = ${String(w.lastWall)}`;
  if (w.anchor && !(c.kind === "ground" && c.surface.kind === "platform")) return `anchored while ${c.kind}`;
  return null;
};

/** Throws if the wizard's state is outside the constraint table. */
export const assertLegal = (w: Wizard): void => {
  const why = illegal(w);
  if (why) throw new Error(`illegal wizard state (ADR-025, decision 4): ${why}`);
};

/** Before a step: where his box was, to tell growth from movement. */
export type Before = { x: number; y: number; h: number; ground: boolean };
export const before = (world: World): Before => ({ x: world.wizard.x, y: world.wizard.y, h: world.wizard.h, ground: world.wizard.contact.kind === "ground" });

const EPS = 1e-4;

/** A line's piece across the band strictly between y0 and y1, over [x0, x1]. */
const lineAcross = (world: World, x0: number, x1: number, y0: number, y1: number): boolean =>
  world.level
    .platformsIn(x0, y0, x1, y1)
    .some((p) => p.y > y0 + EPS && p.y < y1 - EPS && p.id !== world.wizard.droppingThrough && world.level.piecesOf(p).some(([a, b]) => x0 < b - EPS && x1 > a + EPS));

/**
 * The structural invariant (B4-01, B4-02): after any step his box overlaps no solid,
 * and no line's underside: the part of his body that grew this step crosses no line
 * (lines are one-way: moving up through one is fine, growing into one isn't). Growth
 * happens where he was for a stand-up on the ground or a jump, where he is for one in
 * the air; a ground step without a jump is checked at both (it may be either).
 */
export const unclear = (world: World, b: Before, jumped: boolean): string | null => {
  const w = world.wizard;
  if (w.contact.kind === "ledge" && w.contact.surface.kind === "prop") {
    const c = w.contact;
    const surface = c.surface;
    const q = world.surfaces.find((q) => q.id === surface.id && q.fixture === ("fixture" in surface ? surface.fixture : undefined));
    const end = c.side === 1 ? q?.edge[0] : q?.edge.at(-1);
    if (!end || Math.abs(end[0]-c.corner.x)>EPS || Math.abs(end[1]-c.corner.y)>EPS ||
        Math.abs((c.side===1?w.x+w.w:w.x)-c.corner.x)>EPS || Math.abs(w.y-c.corner.y)>EPS) return "ledge lost its physical fixture";
  }
  const hit = world.level
    .solidsIn(w.x, w.y, w.x + w.w, w.y + w.h)
    .find((s) => s.x < w.x + w.w - EPS && s.x + s.w > w.x + EPS && s.y < w.y + w.h - EPS && s.y + s.h > w.y + EPS);
  if (hit) return `box overlaps solid ${hit.id}`;
  if (w.h <= b.h + EPS) return null;
  const grown = (x: number, feet: number) => lineAcross(world, x, x + w.w, feet - w.h, feet - b.h);
  const was = grown(b.x, b.y + b.h);
  const is = grown(w.x, w.y + w.h);
  if (jumped ? was : b.ground ? was && is : is) return "grew into a line's underside";
  return null;
};

export const assertClear = (world: World, b: Before, jumped: boolean): void => {
  const why = unclear(world, b, jumped);
  if (why) throw new Error(`wizard overlaps the level (B4-01/B4-02): ${why}`);
};
