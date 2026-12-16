// When a live word that broke off goes home (docs/plans/physics.md, L7 and L8). Pure:
// boxes in document px, time in simulation seconds.
//
// L8: a piece in use is never taken away. In use: held, stood on, touching the wizard or
// a prop, holding another piece up, or inside the live zone. Its idle clock runs only
// while none of that is true, and it heals once the clock reaches healAfter and it's
// out of view. L7: on a new layout epoch, loose pieces nobody holds that are outside the
// live zone heal at once; held ones stay.

export type Box = { x: number; y: number; w: number; h: number };

/** Boxes meeting, or within `slack` px of each other. */
export const near = (a: Box, b: Box, slack = 0): boolean =>
  a.x - slack < b.x + b.w && a.x + a.w + slack > b.x && a.y - slack < b.y + b.h && a.y + a.h + slack > b.y;

/** How close counts as touching, px. */
export const TOUCH_SLACK_PX = 1;
/** How far under another piece's bottom a piece may be and still hold it up, px. */
const SUPPORT_SLACK_PX = 3;

export type PieceUse = { held: boolean; stoodOn: boolean; touchingWizard: boolean; touchingProp: boolean; supporting: boolean; inZone: boolean };

/** What a loose piece is doing now, from where things are. */
export const useOf = (o: {
  box: Box;
  held: boolean;
  /** The wizard stands on this piece (his ground is its body). */
  stoodOn: boolean;
  wizard: Box;
  /** Every other prop in the simulation (pieces too). */
  others: readonly Box[];
  zone: Box;
}): PieceUse => ({
  held: o.held,
  stoodOn: o.stoodOn,
  touchingWizard: near(o.box, o.wizard, TOUCH_SLACK_PX),
  touchingProp: o.others.some((b) => near(o.box, b, TOUCH_SLACK_PX)),
  supporting: o.others.some((b) => b.x < o.box.x + o.box.w && b.x + b.w > o.box.x && Math.abs(b.y + b.h - o.box.y) <= SUPPORT_SLACK_PX),
  inZone: near(o.box, o.zone),
});

export const inUse = (u: PieceUse): boolean => u.held || u.stoodOn || u.touchingWizard || u.touchingProp || u.supporting || u.inZone;

/** A piece's idle clock after one step of `dt` s: back to zero whenever it's in use. */
export const idleAfter = (idle: number, use: PieceUse, dt: number): number => (inUse(use) ? 0 : idle + dt);

/** Whether a piece heals now: idle for healAfter, and out of view. */
export const healsNow = (idle: number, healAfterS: number, inView: boolean): boolean => idle >= healAfterS && !inView;

/** On a new layout epoch (L7): the pieces that heal at once, nobody holding them and outside the live zone. */
export const healOnEpoch = <K>(pieces: readonly { key: K; held: boolean; box: Box }[], zone: Box): K[] =>
  pieces.filter((p) => !p.held && !near(p.box, zone)).map((p) => p.key);
