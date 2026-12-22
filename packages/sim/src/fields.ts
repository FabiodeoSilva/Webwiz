// Force fields (P2 A5): the content's declarative fields, applied. Pure: no DOM, no clocks.
//
// A uniform field with no box is gravity's kind: their sum is the solver's own gravity, so
// the default field (gravity alone) steps exactly as before. Every other field is an
// acceleration the physics gives each awake body before the step, in id order, and the
// controller gives Jay through his external velocity (ADR-029). Cost: one pass over the
// fields for each awake body; the page's size doesn't enter.
import type { FieldBox, ForceField } from "@webwiz/content";

/** At most this many fields at once (one pass over them for each awake body, each step). */
export const MAX_FIELDS = 8;

export type Accel = { ax: number; ay: number };

/** The game's one field until spells use the others: gravity, px/s² (the wizard's). */
export const gravityField = (gravity: number): ForceField => ({ kind: "uniform", ax: 0, ay: gravity });

const finite = (...v: unknown[]) => v.every((x) => typeof x === "number" && Number.isFinite(x));
const isBox = (b: unknown): b is FieldBox => {
  if (typeof b !== "object" || b === null) return false;
  const r = b as Record<string, unknown>;
  return finite(r.x, r.y, r.w, r.h) && (r.w as number) > 0 && (r.h as number) > 0;
};

/** A hand-written guard (Zod stays out of game.js): a field the sim can apply, or false. */
export const isForceField = (f: unknown): f is ForceField => {
  if (typeof f !== "object" || f === null) return false;
  const r = f as Record<string, unknown>;
  if (r.box !== undefined && !isBox(r.box)) return false;
  if (r.kind === "uniform") return finite(r.ax, r.ay);
  if (r.kind === "radial" || r.kind === "swirl") return finite(r.x, r.y, r.strength, r.core) && (r.core as number) >= 0;
  return false;
};

/** Fields the sim can take: at most MAX_FIELDS, each valid. */
export const validFields = (fields: readonly unknown[]): fields is readonly ForceField[] =>
  Array.isArray(fields) && fields.length <= MAX_FIELDS && fields.every(isForceField);

const isGravity = (f: ForceField) => f.kind === "uniform" && f.box === undefined;

/** The solver's gravity: the sum of the uniform fields with no box, px/s². */
export const gravityOf = (fields: readonly ForceField[]): Accel => {
  let ax = 0;
  let ay = 0;
  for (const f of fields) if (f.kind === "uniform" && isGravity(f)) { ax += f.ax; ay += f.ay; }
  return { ax, ay };
};

/** The fields the solver's gravity doesn't cover: given to each awake body. */
export const extraFields = (fields: readonly ForceField[]): ForceField[] => fields.filter((f) => !isGravity(f));

const inBox = (b: FieldBox | undefined, x: number, y: number) => !b || (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);

/** The acceleration the fields give a point, px/s², summed in their order. */
export const fieldAt = (fields: readonly ForceField[], x: number, y: number): Accel => {
  let ax = 0;
  let ay = 0;
  for (const f of fields) {
    if (!inBox(f.box, x, y)) continue;
    if (f.kind === "uniform") { ax += f.ax; ay += f.ay; continue; }
    const dx = f.x - x;
    const dy = f.y - y;
    const d = Math.hypot(dx, dy);
    if (d <= f.core || d === 0) continue;
    const ux = dx / d; // toward the point
    const uy = dy / d;
    if (f.kind === "radial") { ax += f.strength * ux; ay += f.strength * uy; }
    // Across: the outward direction (-ux, -uy) turned a quarter clockwise on screen (y down).
    else { ax += f.strength * uy; ay += f.strength * -ux; }
  }
  return { ax, ay };
};
