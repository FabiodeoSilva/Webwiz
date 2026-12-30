// Where his hands reach for a target (owner's playtest, 12-30): pure, no layout. On the
// ground, in front of him at his feet box, as before; in the air, from where his drawn
// body is, grown by his reach, so above his head as he jumps. A loose word near him
// (resting on a prop beside him, on top of a big heading) counts as `preferPx` nearer than the
// page's word the outline would show (content's LOOSE_PREFERENCE_PX: the whole reach).
type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };
type Him = Box & { facing: 1 | -1; airborne: boolean };

/** The point in a box nearest to `p`, nudged 1 px inside so a hit test lands in it. */
export const nearestIn = (b: Box, p: Point): Point => ({
  x: Math.min(Math.max(p.x, b.x + 1), b.x + b.w - 1),
  y: Math.min(Math.max(p.y, b.y + 1), b.y + b.h - 1),
});

/**
 * Where his hands go for `target`: in front of him, and in the air level with the target's middle,
 * within his drawn `body` grown by `reachPx` (above his head too). On the ground, at his feet box.
 */
export const handsFor = (him: Him, body: Box, reachPx: number, target: Box): Point =>
  him.airborne
    ? { x: him.x + him.w / 2 + him.facing * (him.w / 2), y: Math.min(Math.max(target.y + target.h / 2, body.y - reachPx), body.y + body.h + reachPx) }
    : { x: him.x + him.w / 2 + him.facing * (him.w / 2), y: him.y + him.h * 0.4 };

/** The point E grabs in `target`. */
export const grabPointIn = (him: Him, body: Box, reachPx: number, target: Box): Point => nearestIn(target, handsFor(him, body, reachPx, target));

/** Whether the loose prop is taken over the page's word, `page` px from his body (null: none), counting it `preferPx` nearer. */
export const looseWins = (loose: { gap: number }, page: number | null, preferPx: number): boolean => page === null || loose.gap - preferPx <= page;
