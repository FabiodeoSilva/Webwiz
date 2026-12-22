// Force fields (P2 A5): declarative data, no code (CLAUDE.md rule 7). The sim applies them
// (packages/sim/src/fields.ts). Every value is an acceleration, document px/s², so a field
// moves light and heavy matter alike, as gravity does. y grows down the page.

/** Where a field acts, document px: x ≤ px < x + w, y ≤ py < y + h. Absent: everywhere. */
export type FieldBox = { x: number; y: number; w: number; h: number };

/**
 * - uniform: the same pull everywhere (ax, ay). Gravity is the first: { ax: 0, ay: gravity }.
 * - radial: toward (x, y) with a constant strength (negative pushes away); nothing within
 *   `core` px of the point, where the direction is undefined.
 * - swirl: around (x, y), across the line to the point; positive turns clockwise on screen.
 *   Nothing within `core` px.
 */
export type ForceField =
  | { kind: "uniform"; ax: number; ay: number; box?: FieldBox }
  | { kind: "radial"; x: number; y: number; strength: number; core: number; box?: FieldBox }
  | { kind: "swirl"; x: number; y: number; strength: number; core: number; box?: FieldBox };
