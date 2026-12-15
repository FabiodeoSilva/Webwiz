// The constraint table of ADR-025, decision 4: the only legal combinations of the
// wizard's four dimensions, and timers that are plain, non-negative numbers. Test-only:
// test/support/setup.ts runs it after every step of every sim test.
import type { Contact, Locomotion, Posture, Wizard } from "../../src/world.js";

/** contact → posture → the locomotions allowed with it (hands: either, everywhere). */
const LEGAL: Readonly<Record<Contact["kind"], Partial<Record<Posture, readonly Locomotion[]>>>> = {
  ground: { stand: ["walk", "sprint"], crouch: ["walk", "slide"] },
  wall: { stand: ["walk"] },
  ledge: { stand: ["walk"] },
  air: { stand: ["walk", "sprint"] },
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
      if (!SIDES.has(c.side) || (c.surface.kind !== "solid" && c.surface.kind !== "platform") || !Number.isFinite(c.corner.x) || !Number.isFinite(c.corner.y)) return "malformed ledge";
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
