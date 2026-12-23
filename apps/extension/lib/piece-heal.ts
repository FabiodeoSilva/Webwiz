// When a live word that broke off goes home (docs/plans/physics.md, L7 and L8, the
// owner's ruling of 2026-12-17). Pure: boxes in document px.
//
// L8: pieces never heal just because the cap is full. The host may select safe
// cohorts only in response to an actual capacity-blocked wizard fracture;
// the oldest idle piece first, farthest from the wizard among equals.
// Never one in use: held, stood on, touching the wizard or a prop, or holding another
// piece up. L7: dismissing, leaving the page and a real layout change restore every
// loose piece nobody holds.

export type Box = { x: number; y: number; w: number; h: number };

/** Boxes meeting, or within `slack` px of each other. */
export const near = (a: Box, b: Box, slack = 0): boolean =>
  a.x - slack < b.x + b.w && a.x + a.w + slack > b.x && a.y - slack < b.y + b.h && a.y + a.h + slack > b.y;

/** How close counts as touching, px. */
export const TOUCH_SLACK_PX = 1;
/** How far under another piece's bottom a piece may be and still hold it up, px. */
const SUPPORT_SLACK_PX = 3;

export type PieceUse = { held: boolean; stoodOn: boolean; touchingWizard: boolean; touchingProp: boolean; supporting: boolean };

/** What a loose piece is doing now, from where things are. */
export const useOf = (o: {
  box: Box;
  held: boolean;
  /** The wizard stands on this piece (his ground is its body). */
  stoodOn: boolean;
  wizard: Box;
  /** Every other prop in the simulation (pieces too). */
  others: readonly Box[];
}): PieceUse => ({
  held: o.held,
  stoodOn: o.stoodOn,
  touchingWizard: near(o.box, o.wizard, TOUCH_SLACK_PX),
  touchingProp: o.others.some((b) => near(o.box, b, TOUCH_SLACK_PX)),
  supporting: o.others.some((b) => b.x < o.box.x + o.box.w && b.x + b.w > o.box.x && Math.abs(b.y + b.h - o.box.y) <= SUPPORT_SLACK_PX),
});

export const inUse = (u: PieceUse): boolean => u.held || u.stoodOn || u.touchingWizard || u.touchingProp || u.supporting;

const centreDistance2 = (a: Box, b: Box) => (a.x + a.w / 2 - (b.x + b.w / 2)) ** 2 + (a.y + a.h / 2 - (b.y + b.h / 2)) ** 2;

/**
 * At the body cap, the piece that heals to make room (L8): the oldest of those not in
 * use (loose since the earliest step), the farthest from the wizard among equals. Null
 * when the cap isn't reached or every piece is in use.
 */
export const healAtCap = <K>(o: {
  atCap: boolean;
  pieces: readonly { key: K; use: PieceUse; looseSince: number; box: Box }[];
  wizard: Box;
}): K | null => {
  if (!o.atCap) return null;
  let best: { key: K; since: number; d2: number } | null = null;
  for (const p of o.pieces) {
    if (inUse(p.use)) continue;
    const d2 = centreDistance2(p.box, o.wizard);
    if (!best || p.looseSince < best.since || (p.looseSince === best.since && d2 > best.d2)) best = { key: p.key, since: p.looseSince, d2 };
  }
  return best?.key ?? null;
};

/**
 * A2 (decision record, finding 2): what a loose compound must be for the cap to send it
 * home. All five, for the whole compound:
 * 1. idle: sleeping and resting, not held, flying, or awaiting the authority's answer;
 * 2. holding nothing up: the wizard doesn't stand on it, and no body rests on it in the
 *    engine's contact graph (so the wizard on a prop resting on it protects it too);
 * 3. not touching the wizard;
 * 4. a clear destination: no atom's hole is blocked by the wizard or any retained prop
 *    (`holes.blocked`, with the engine's fixture bounds);
 * 5. every atom's source current (its record and the geometry generation).
 */
export type CapCandidate<K> = {
  key: K;
  /** The step it came loose. */
  looseSince: number;
  box: Box;
  held: boolean;
  stoodOn: boolean;
  /** Some body rests on it (a contact normal pointing up into that body). */
  supporting: boolean;
  touchingWizard: boolean;
  destinationBlocked: boolean;
  sourceCurrent: boolean;
  /** ADR-030: dormant (no body). At a cap, dormant matter goes home first (decision 5). */
  dormant?: boolean;
};

export const capEligible = <K>(c: CapCandidate<K>): boolean =>
  !c.held && !c.stoodOn && !c.supporting && !c.touchingWizard && !c.destinationBlocked && c.sourceCurrent;

/**
 * At the cap, the compound that goes home to make room: of the eligible ones, the oldest,
 * then the farthest from the wizard. Null when none is eligible: the cap then has no room,
 * and a break resolves as solid.
 */
export const pickAtCap = <K>(candidates: readonly CapCandidate<K>[], wizard: Box): K | null => {
  let best: { key: K; dormant: boolean; since: number; d2: number } | null = null;
  for (const c of candidates) {
    if (!capEligible(c)) continue;
    const d2 = centreDistance2(c.box, wizard);
    const dormant = c.dormant === true;
    const better = !best || (dormant !== best.dormant ? dormant
      : c.looseSince < best.since || (c.looseSince === best.since && d2 > best.d2));
    if (better) best = { key: c.key, dormant, since: c.looseSince, d2 };
  }
  return best?.key ?? null;
};

/** On a real layout change (L7): every loose piece nobody holds heals. */
export const healOnEpoch = <K>(pieces: readonly { key: K; held: boolean }[]): K[] => pieces.filter((p) => !p.held).map((p) => p.key);
