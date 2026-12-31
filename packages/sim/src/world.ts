// The engine step (extension doc, Section 5.6) and the wizard movement controller
// (Section 5.7). No DOM, no I/O, no clocks, no randomness: the same level, tuning
// and commands always give the same result on the same runtime.
//
// Controller rules: an axis-aligned box, not a physics body; coyote time, jump
// buffering and variable jump height; heavier gravity falling than rising; a run-up
// from walk to run speed; air jumps (airJumps); one-way platforms, with down to drop
// through (a jump pressed in the same step beats it); box collision with solids; in preset C, line platforms are passed
// through while falling faster than fallThroughSpeed; speed capped at 511 em/s
// (ADR-001 ruling). Props are one-way, moving surfaces (ADR-023, decision 3): the
// caller hands over this step's prop surfaces (after Planck's step) in
// world.surfaces; standing on one carries the wizard with it, a jump adds its
// velocity, and walking into its side or rising into it from below passes through.
// Walls (ADR-025, B1): a solid's side or the level's left or right edge. Holding
// toward one in the air slides down it no faster than wallSlideSpeed; a jump kicks
// off it at wallJumpAngle, gives the air jumps back and, for wallJumpLock, ignores
// sideways input and won't catch that wall again. Coyote time and jump buffering
// apply to wall jumps too. Text lines, one-way platforms and props aren't walls.
// Ledges (B2): a solid's top corner or a line's own end; falling past one catches it,
// up climbs, down lets go. The state is ADR-025 decision 4's: contact, posture,
// locomotion and hands, with timers beside them as numbers.

import type { JayMatter, Tuning } from "@webwiz/content";
import { SPEED_CAP_EM_S, type Command } from "@webwiz/protocol";
import { anchorOn, type GroundAnchor } from "./anchor.js";
import type { Level, Platform } from "./level.js";
import { PX_PER_M } from "./matter.js";

/** The fixed simulation step: 60 Hz (Section 5.6). */
export const FIXED_DT = 1 / 60;

/** Player input, as discrete changes (so the command log stays small and replayable); the vocabulary is protocol's. */
export type { Command };

/**
 * A prop's top edge as a surface for the wizard (ADR-023, decision 3): the top of its
 * rotated box's bounds, document px, and how it moved this step.
 */
export type PropSurface = {
  id: number;
  /** Stable atom key for a real fixture of a compound. Absent on legacy box props. */
  fixture?: string;
  /** Actual previous edge for rotating fixtures (not a translated current edge). */
  previousEdge?: readonly (readonly [number, number])[];
  /**
   * The upper edge now, left to right, px: two points for a level prop, three for a
   * tilted one (split at its highest corner; ADR-024, decision 3).
   */
  edge: readonly (readonly [number, number])[];
  /** Its centre's move this step, px: the edge at the step's start was `edge` moved back by it. */
  dx: number;
  dy: number;
  /** Velocity, px/s. */
  vx: number;
  vy: number;
};

/** Slopes steeper than tuning.maxSlopeDeg can't be stood on: he slides off (ADR-024, decision 3). As a gradient. */
const slopeOf = (world: World): number => Math.tan((world.tuning.maxSlopeDeg * Math.PI) / 180);
/** How fast a too-steep slope pushes the wizard off it, sideways, px/s. */
const SLIDE_PX_S = 160;

/**
 * strain: he walks into a body too heavy to move, once as it starts (ADR-029, decision 6).
 * knocked: a body struck him harder than hitImpulse, N·s (decision 7, the M3 hit reaction).
 */
export type StepEvent = { t: "jumped" } | { t: "landed" } | { t: "strain"; key: string } | { t: "knocked"; key: string; impulse: number };

/** His body for the solver (ADR-029, decision 2): his box's centre and size, px, and the controller's velocity, px/s. */
export type JayBody = { x: number; y: number; w: number; h: number; vx: number; vy: number };
export const jayBodyOf = (w: Wizard): JayBody => ({ x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, vx: w.vx, vy: w.vy });

/**
 * One body touching him after a solver step (ADR-029, decision 4), sorted by `key`. The normal points
 * from it into him; `impulse` is the step's normal impulse, N·s; velocities are px/s at the step's start.
 * A contact under him that supports him carries no impulse: support is the controller's (decision 5).
 */
export type JayContact = {
  key: string;
  id: number;
  fixture?: string;
  normal: { x: number; y: number };
  impulse: number;
  /** Its velocity at the step's start. */
  velocity: { x: number; y: number };
  /** Its velocity after the step: whether it gave way to him. */
  after: { x: number; y: number };
  /** Its velocity less his. */
  relative: { x: number; y: number };
  massKg: number;
  /**
   * What walking into it pushes, kg: the pushed chain's mass, or Infinity when the chain is
   * blocked (ADR-029 decision 6, amended). Its own mass for a body above or below him.
   */
  pushKg?: number;
  state: "resting" | "moving" | "held";
  /** His push into it was off this step: it is held by stone (triage ruling 4). He meets it as a body too heavy to move. */
  blocked?: true;
};

/** A push's held cap: the body, his speed's cap and direction, and the steps it still holds. */
export type PushHold = {
  id: number;
  fixture?: string;
  limit: number;
  dir: -1 | 1;
  left: number;
  /** The surface's reading of the gap when they touched, px: its upper edge can sit in from the body's side. */
  touching: number;
};

export type Ground = { kind: "platform"; id: number } | { kind: "solid"; id: number } | { kind: "prop"; id: number; fixture?: string } | { kind: "floor" };

/** A wall's surface (ADR-025, decision 2): a solid's side, or the level's left or right edge. */
export type WallSurface = { kind: "solid"; id: number } | { kind: "edge" };
/** A ledge's surface: a solid's top corner, or the end of a line or rule. */
export type LedgeSurface = { kind: "platform"; id: number } | { kind: "solid"; id: number } | Extract<Ground, { kind: "prop" }>;
/**
 * Which ledge it is, whatever its coordinates (B2-05): the end of a text block's line,
 * named by the block and the character at that end; or the corner of a solid or rule,
 * named by its source element. Null for a surface with no known source: it can't be
 * followed through a rescan.
 */
export type LedgeEdge = { block: number; char: number } | { source: number } | null;

/**
 * What the wizard touches (ADR-025, decision 4): one contact at a time, by precedence
 * ground over ledge over wall over air. `surface` names the level's surface (its id),
 * never a copy of its geometry, and is found again each step. `side` is where the wall
 * or ledge is: −1 on his left, 1 on his right. A ledge's `corner` is the end he hangs
 * from (its x, and its top); its `edge` is which ledge that is, found again by a rescan.
 */
export type Contact =
  | { kind: "ground"; surface: Ground }
  | { kind: "wall"; side: -1 | 1; surface: WallSurface }
  | { kind: "ledge"; side: -1 | 1; surface: LedgeSurface; edge: LedgeEdge; corner: { x: number; y: number } }
  | { kind: "air" };
/** ADR-025, decision 4 (B4): crouched, the box is crouchHeight tall, feet where they were. */
export type Posture = "stand" | "crouch";
/** ADR-025, decision 4 (B4): walk (and crouch-walk), sprint (Shift), slide (C from a sprint). */
export type Locomotion = "walk" | "sprint" | "slide";
/** Read from props by the caller before each step; the controller never sets it. */
export type Hands = "empty" | "carrying";

const AIR: Contact = { kind: "air" };

export type Wizard = {
  /** Top-left corner, document px. */
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  /** The four dimensions (ADR-025, decision 4); legal combinations only. */
  contact: Contact;
  posture: Posture;
  locomotion: Locomotion;
  hands: Hands;
  // Timers and memory beside the dimensions: plain numbers.
  /** Seconds left in which a jump still works after leaving the ground. */
  coyote: number;
  /** Seconds left in which a jump press is remembered. */
  jumpBuffer: number;
  /** Seconds one direction has been held (the run-up from walkSpeed to runSpeed). */
  runHeld: number;
  /** Air jumps left before landing again. */
  airJumpsLeft: number;
  /** A platform being dropped through (down), ignored until the wizard is below it. */
  droppingThrough: number | null;
  /** A prop being dropped through (down), ignored until the wizard is below its top. */
  droppingProp: number | null;
  /** Drop from a single fixture level rather than all of a hollow body. */
  droppingFixture?: string;
  /** Seconds left in which a jump still kicks off the last wall touched. */
  wallCoyote: number;
  /** Seconds left of a wall jump's lock: sideways input ignored, and the wall left not caught again. */
  wallLock: number;
  /**
   * The side of the last wall touched, which wallCoyote and wallLock refer to (the
   * contact is `air` by then, and air has no side). Memory, not a contact.
   */
  lastWall: -1 | 1;
  /** Seconds left after letting go of a ledge (down) in which no ledge is caught. */
  ledgeLock: number;
  anchor: GroundAnchor | null;
};

/** The surface he stands on, or null when he isn't on the ground. */
export const groundOf = (w: Wizard): Ground | null => (w.contact.kind === "ground" ? w.contact.surface : null);
/** Whether he stands on something. */
export const onGround = (w: Wizard): boolean => w.contact.kind === "ground";
/** The wall he slides on: −1 on his left, 1 on his right, 0 none. */
export const wallOf = (w: Wizard): -1 | 0 | 1 => (w.contact.kind === "wall" ? w.contact.side : 0);

/**
 * Moved by hand, or a reflow that loses his surface (ADR-025, decision 4): `air`, every
 * contact and lock cleared. The caller sets the position.
 */
export const detach = (w: Wizard): void => {
  w.contact = AIR;
  w.locomotion = "walk"; // no sprint kept from a hand move (a crouch stands up at the next step)
  w.anchor = null;
  w.coyote = 0;
  w.wallCoyote = 0;
  w.wallLock = 0;
  w.ledgeLock = 0;
  w.droppingThrough = null;
  w.droppingProp = null;
  delete w.droppingFixture;
};

/** His height in a posture: crouched, crouchHeight (never taller than standing). */
export const heightOf = (posture: Posture, t: Tuning): number => (posture === "crouch" ? Math.min(t.crouchHeight, t.wizardHeight) : t.wizardHeight);

export type World = {
  level: Level;
  tuning: Tuning;
  wizard: Wizard;
  /** Held keys: direction, jump, down (`crouch`: drop through), Shift (`sprint`) and C (`low`). */
  held: { x: -1 | 0 | 1; jump: boolean; crouch: boolean; sprint: boolean; low: boolean };
  /** This step's prop surfaces, set by the caller before each step (none when there are no props). */
  surfaces: readonly PropSurface[];
  /**
   * A landing judged before it resolves (docs/plans/physics.md, L6): called when a fall
   * would land on a platform or solid, with where and how fast. True when the strike broke the
   * support (the caller has cut it out of the level): the fall goes on against what's
   * left, with no landing. Each support is judged once a step. Absent: every landing holds.
   */
  judge?: (landing: Landing) => boolean;
  /** Jay meets matter (ADR-029): the contract's tuning. Absent, the controller ignores the report. */
  matter?: JayMatter;
  /** The solver's report of his contacts in the last step (decision 4), set by the caller before each step. */
  contacts: readonly JayContact[];
  /** The bodies he strains against, each with the steps left before a gap ends it: strain fires once as each starts. */
  straining: readonly { key: string; left: number }[];
  /**
   * A push that capped his speed (ADR-029 decision 6, amended): the cap holds for
   * pushGraceSteps while he keeps walking the same way, as the contact reports only on the
   * steps he moves. Null when he isn't pushing.
   */
  pushing?: PushHold | null;
  /**
   * The force fields at his centre beyond gravity (P2 A5), px/s², set by the caller before each
   * step: added to his velocity as an external push (ADR-029). Absent: none. Gravity itself
   * stays the controller's (Tuning.gravity and the fall multiplier).
   */
  field?: { ax: number; ay: number };
  /** What he holds, kg (ADR-029 point 10), set by the caller before each step: 0 or absent when his hands are empty or letting go. */
  heldKg?: number;
};

/**
 * A landing about to resolve (L6): the platform, the span that meets it and its height,
 * and the closing velocity, px/s. `by` is what meets it: his feet, or his hands catching
 * a ledge (the line's end, `LEDGE_GRIP_PX` of it).
 */
export type Landing = (
  { platformId: number; solidId?: never } |
  { solidId: number; platformId?: never }
) &
  { x0: number; x1: number; y: number; vx: number; vy: number; by: "feet" | "hands" };
/** How much of a line's end his hands take when he catches it as a ledge, px. */
export const LEDGE_GRIP_PX = 8;
/** How many times a step looks again for ground after a judged landing broke its support. */
const LAND_RETRIES = 3;

export const createWorld = (level: Level, tuning: Tuning, spawn: { x: number; y: number }): World => ({
  level,
  tuning,
  wizard: {
    x: spawn.x,
    y: spawn.y,
    w: tuning.wizardWidth,
    h: tuning.wizardHeight,
    vx: 0,
    vy: 0,
    facing: 1,
    contact: AIR,
    posture: "stand",
    locomotion: "walk",
    hands: "empty",
    coyote: 0,
    jumpBuffer: 0,
    runHeld: 0,
    airJumpsLeft: tuning.airJumps,
    droppingThrough: null,
    droppingProp: null,
    wallCoyote: 0,
    wallLock: 0,
    lastWall: 1,
    ledgeLock: 0,
    anchor: null,
  },
  held: { x: 0, jump: false, crouch: false, sprint: false, low: false },
  surfaces: [],
  contacts: [],
  straining: [],
  pushing: null,
});

const approach = (value: number, target: number, delta: number) =>
  value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Feet overlap a horizontal span (strictly: touching edges don't count). */
const feetOver = (w: Wizard, x0: number, x1: number) => w.x < x1 && w.x + w.w > x0;

/**
 * Whether a platform holds the wizard up: his feet over it, and, where a hole cuts it
 * (ADR-023), the middle of his feet (holeFeetFraction of his width) over what's left.
 * A gap narrower than that box can't fit under it, so it's walked over.
 */
const holds = (world: World, p: Platform): boolean => {
  const { wizard: w, level, tuning } = world;
  if (!feetOver(w, p.x0, p.x1)) return false;
  if (!level.holed(p)) return true;
  const half = (w.w * tuning.holeFeetFraction) / 2;
  const mid = w.x + w.w / 2;
  return level.piecesOf(p).some(([a, b]) => mid - half < b && mid + half > a);
};

const landable = (world: World, p: Platform): boolean => {
  const { wizard: w, tuning } = world;
  if (p.id === w.droppingThrough) return false;
  return !(tuning.density === "C" && p.kind === "line" && w.vy > tuning.fallThroughSpeed);
};

const surfaceOf = (world: World, id: number, fixture?: string): PropSurface | undefined =>
  world.surfaces.find((q) => fixture === undefined ? q.id === id && q.fixture === undefined : q.fixture === fixture);
const propGround = (q: PropSurface): Extract<Ground, { kind: "prop" }> => ({ kind:"prop", id:q.id, ...(q.fixture !== undefined ? { fixture:q.fixture } : {}) });
/** The highest point of an edge over x, px (a near-level edge also holds a side's two corners at one x). */
const edgeTopAt = (q: PropSurface, x: number): number => {
  let top = Infinity;
  for (let i = 1; i < q.edge.length; i++) {
    const [ax, ay] = q.edge[i - 1]!;
    const [bx, by] = q.edge[i]!;
    if (x < Math.min(ax, bx) || x > Math.max(ax, bx)) continue;
    top = Math.min(top, bx === ax ? Math.min(ay, by) : ay + ((by - ay) * (x - ax)) / (bx - ax));
  }
  return top;
};
/**
 * A prop surface lies over a solid where they overlap from x0 to x1 (P3 B2: a rule tipped across
 * a support): what he stands on is on top of the solid, so the solid isn't between him and it.
 * On a slope his flat box's low corner dips under the surface; the solid doesn't stop or lift him.
 */
const liesOver = (q: PropSurface, s: { x: number; y: number; w: number }, x0: number, x1: number): boolean => {
  const a = Math.max(x0, s.x), b = Math.min(x1, s.x + s.w);
  return a <= b && edgeTopAt(q, a) <= s.y + 1e-6 && edgeTopAt(q, b) <= s.y + 1e-6;
};

/**
 * Jay's weight on the prop he stands on (ADR-029, decision 5): his mass, and where his feet
 * meet its top, at the two ends of the part of his feet over it. The physics shares the
 * weight between those points; for now equally, a uniform press along his feet.
 */
/**
 * His weight for the next step (ADR-029, decision 5): on a prop, pressed at his feet; on the
 * page (a line or a solid), a load on the attachments under his feet (the ruling on T2).
 */
export type JayLoad =
  | { id: number; fixture?: string; massKg: number; points: readonly { x: number; y: number }[] }
  | { massKg: number; page: { x0: number; x1: number; y: number } };

/**
 * The solver's report of the last step, read before he moves (ADR-029, decisions 6 and 7).
 * Struck: a body's impulse J moves him by J / jayMassKg along its normal, for the share of the
 * closing its own approach made (his walk into a resting body gives him nothing back); over
 * hitImpulse it is a hit. Pushing: walking into a body of mass M, his speed into it is at most
 * v_walk × min(1, pushMassKg / M); over strainFactor × pushMassKg he stops and strains.
 */
/**
 * A strain outlasts a short gap: with the one-step lag his contact with a body he has stopped
 * against touches only in the steps he moves, so it would otherwise start again every other step.
 */
const STRAIN_GRACE_STEPS = 15;
/** A body he walks into that moves on at less than this share of his speed is held fast by something else. */
const BLOCKED_SHARE = 0.5;
/**
 * A body strikes him only coming at him faster than this, px/s. One resting against him reads
 * ±1e-9 from the solver: its contact impulse is its lean, not a blow, and moving him by it
 * would wake it again every step, so it never sleeps.
 */
const STRIKE_PX_S = 1;

/** A held push ends once the gap to the body grows past this, px: it was kicked, or fell away. */
const PUSH_GAP_PX = 4;

/** How far the pushed body's upper edge is ahead of his side, px, along `dir`; Infinity when it's gone. */
const aheadOf = (world: World, hold: Pick<PushHold, "id" | "fixture" | "dir">): number => {
  const q = world.surfaces.find((s) => s.id === hold.id && s.fixture === hold.fixture);
  const first = q?.edge[0], last = q?.edge[q.edge.length - 1];
  if (!first || !last) return Infinity;
  const w = world.wizard;
  return hold.dir > 0 ? first[0] - (w.x + w.w) : w.x - last[0];
};

/**
 * What carrying `heldKg` leaves of his run speed and jump height (ADR-029 point 10): nothing
 * changes up to pushMassKg; from there to the carry limit (strainFactor × pushMassKg) both fall
 * linearly to their floors, and stay there.
 */
export const carryFactors = (heldKg: number, m: JayMatter | undefined): { run: number; jump: number } => {
  const u = carryLoad(heldKg, m);
  return m && u > 0 ? { run: 1 - u * (1 - m.carryRunFloor), jump: 1 - u * (1 - m.carryJumpFloor) } : { run: 1, jump: 1 };
};
/** How far `heldKg` is from pushMassKg (0) to the carry limit (1), clamped: the load his lean shows. */
export const carryLoad = (heldKg: number, m: JayMatter | undefined): number => {
  if (!m || !(heldKg > m.pushMassKg)) return 0;
  const limit = m.strainFactor * m.pushMassKg;
  return limit > m.pushMassKg ? clamp((heldKg - m.pushMassKg) / (limit - m.pushMassKg), 0, 1) : 1;
};

const meetMatter = (world: World, events: StepEvent[]): void => {
  const m = world.matter;
  if (!m) return;
  const w = world.wizard;
  const held = world.pushing ?? null;
  world.pushing = null;
  const support = Math.cos((world.tuning.maxSlopeDeg * Math.PI) / 180);
  const straining = new Map(world.straining.filter((s) => s.left > 1).map((s) => [s.key, s.left - 1]));
  for (const c of world.contacts) {
    const n = c.normal;
    const approach = c.velocity.x * n.x + c.velocity.y * n.y;
    const closing = c.relative.x * n.x + c.relative.y * n.y;
    if (c.impulse > 0 && approach > STRIKE_PX_S && closing > 0) {
      const j = c.impulse * Math.min(1, approach / closing);
      const dv = (j / m.jayMassKg) * PX_PER_M;
      w.vx += n.x * dv;
      if (!(w.contact.kind === "ground" && n.y > 0)) w.vy += n.y * dv; // what he stands on takes a push down
      if (j > m.hitImpulse) events.push({ t: "knocked", key: c.key, impulse: j });
    }
    const beside = -n.y < support && Math.abs(n.x) >= Math.abs(n.y);
    if (!beside || c.state === "held" || w.vx * -n.x <= 0) continue; // not a body he walks into
    const kg = c.pushKg ?? c.massKg;
    if (kg > m.strainFactor * m.pushMassKg || c.blocked) {
      w.vx = 0;
      if (!straining.has(c.key)) events.push({ t: "strain", key: c.key });
      straining.set(c.key, STRAIN_GRACE_STEPS);
      continue;
    }
    // He goes no faster than the body gives way: one pinned against a wall or wedged under others
    // stops him, as a heavy one does (decision 6), instead of being driven into what holds it.
    const gave = Math.max(0, c.after.x * -n.x + c.after.y * -n.y);
    const cap = world.tuning.walkSpeed * Math.min(1, m.pushMassKg / kg);
    const limit = Math.min(cap, gave < BLOCKED_SHARE * Math.abs(w.vx) ? gave : Infinity);
    if (Math.abs(w.vx) > limit) {
      w.vx = Math.sign(w.vx) * limit;
      // The cap from the chain's mass holds (not a blocked body's give: that one ends with the contact).
      if (cap < world.tuning.walkSpeed && m.pushGraceSteps > 0) {
        const at = { id: c.id, ...(c.fixture !== undefined ? { fixture: c.fixture } : {}), dir: w.vx > 0 ? (1 as const) : (-1 as const) };
        const touching = aheadOf(world, at);
        if (Number.isFinite(touching)) world.pushing = { ...at, limit: cap, left: m.pushGraceSteps, touching };
      }
    }
  }
  // No contact capped him this step: a held cap goes on while he walks the same way on the
  // ground, close to the body (the contact reports only on the steps he moves).
  if (world.pushing === null && held !== null && held.left > 0 && w.contact.kind === "ground" && w.vy >= 0 && Math.sign(w.vx) === held.dir && world.held.x === held.dir && aheadOf(world, held) - held.touching <= PUSH_GAP_PX) {
    if (Math.abs(w.vx) > held.limit) w.vx = held.dir * held.limit;
    world.pushing = { ...held, left: held.left - 1 };
  }
  world.straining = [...straining].map(([key, left]) => ({ key, left }));
};

/** His load this step (his mass and what he holds), from the support the controller found last step; null when he isn't on a prop. */
export const loadOf = (world: World, jayKg: number): JayLoad | null => {
  const massKg = jayKg + (world.heldKg ?? 0); // he and what he holds (ADR-029 point 10)
  const ground = groundOf(world.wizard);
  const w = world.wizard;
  if (ground?.kind === "platform" || ground?.kind === "solid") return { massKg, page: { x0: w.x, x1: w.x + w.w, y: w.y + w.h } };
  if (ground?.kind !== "prop") return null;
  const q = surfaceOf(world, ground.id, ground.fixture);
  const first = q?.edge[0], last = q?.edge[q.edge.length - 1];
  if (!q || !first || !last) return null;
  const x0 = Math.max(w.x, first[0]);
  const x1 = Math.min(w.x + w.w, last[0]);
  if (!(x1 >= x0)) return null;
  const points = [x0, x1].map((x) => ({ x, y: edgeTopAt(q, x) })).filter((p) => Number.isFinite(p.y));
  if (points.length === 0) return null;
  return { id: q.id, ...(q.fixture !== undefined ? { fixture: q.fixture } : {}), massKg, points };
};

const dropProp = (w: Wizard, q: { id: number; fixture?: string }) => {
  w.droppingProp = q.id;
  if (q.fixture !== undefined) w.droppingFixture = q.fixture;
  else delete w.droppingFixture;
};

/**
 * Where the wizard's feet meet a prop's upper edge: the segment under the foot centre
 * (kept to the edge's ends while the feet still overlap it). Null when the feet aren't
 * over it; `steep` when that segment is too steep to stand on (its downhill side: −1 or 1).
 */
const footing = (w: Wizard, q: PropSurface, maxSlope: number): { x: number; y: number; steep: -1 | 0 | 1; normal: { nx: number; ny: number } } | null => {
  const first = q.edge[0];
  const last = q.edge[q.edge.length - 1];
  if (!first || !last || !feetOver(w, first[0], last[0])) return null;
  let x = clamp(w.x + w.w / 2, first[0], last[0]);
  // A slightly tilted box's edge ends on a steep side, its bottom corner a little beyond the top
  // one: feet that reach over the top corner stand on that corner, not on the side.
  const steepAt = (i: number) => {
    const [ax, ay] = q.edge[i - 1]!;
    const [bx, by] = q.edge[i]!;
    return bx <= ax || Math.abs((by - ay) / (bx - ax)) > maxSlope;
  };
  const n = q.edge.length;
  let seg = 1;
  while (seg < n - 1 && x > q.edge[seg]![0]) seg++;
  if (n > 2) {
    const [sx] = q.edge[1]!;
    const [ex] = q.edge[n - 2]!;
    if (seg === 1 && steepAt(1) && !steepAt(2) && feetOver(w, sx, sx)) [x, seg] = [sx, 2];
    if (seg === n - 1 && steepAt(n - 1) && !steepAt(n - 2) && feetOver(w, ex, ex)) [x, seg] = [ex, n - 2];
  }
  {
    const i = seg;
    const [ax, ay] = q.edge[i - 1]!;
    const [bx, by] = q.edge[i]!;
    const slope = bx > ax ? (by - ay) / (bx - ax) : 0;
    const y = ay + slope * (x - ax);
    const length = Math.hypot(slope, 1);
    return { x, y, normal: { nx: slope / length, ny: -1 / length }, steep: Math.abs(slope) > maxSlope ? (slope > 0 ? -1 : 1) : 0 };
  }
};

/**
 * How far apart feet and a surface may be and still touch. Landing sets y = surface − h,
 * and (surface − h) + h doesn't always give the surface back exactly in floating point
 * (10.7 − 44 + 44 ≠ 10.7), so exact comparisons would drop the wizard through.
 */
const TOUCH_PX = 1e-6;

/**
 * The wall touching the wizard's side (−1 left, 1 right), if any: the level's edge, or a
 * solid's side beside him that overlaps his height.
 */
const wallAt = (world: World, side: -1 | 1): WallSurface | null => {
  const { wizard: w, level } = world;
  const edge = side === 1 ? w.x + w.w : w.x;
  if (side === 1 ? edge >= level.width - TOUCH_PX : edge <= TOUCH_PX) return { kind: "edge" };
  const s = level
    .solidsIn(edge - TOUCH_PX, w.y, edge + TOUCH_PX, w.y + w.h)
    .find((s) => Math.abs((side === 1 ? s.x : s.x + s.w) - edge) <= TOUCH_PX && w.y < s.y + s.h - TOUCH_PX && w.y + w.h > s.y + TOUCH_PX);
  return s ? { kind: "solid", id: s.id } : null;
};

/** Whether a solid is still in the level (a hole can take it out: a grab, ADR-023). */
const solidThere = (level: Level, id: number): boolean => {
  const s = level.solids[id];
  return s !== undefined && level.solidsIn(s.x, s.y, s.x + s.w, s.y + s.h).some((q) => q.id === id);
};

/** What the wizard is standing on right now, if anything. */
const supportAt = (world: World): Ground | null => {
  const { wizard: w, level } = world;
  const feet = w.y + w.h;
  if (feet >= level.height) return { kind: "floor" };
  const touches = (y: number) => Math.abs(y - feet) <= TOUCH_PX;
  const p = level
    .platformsIn(w.x, feet - TOUCH_PX, w.x + w.w, feet + TOUCH_PX)
    .find((q) => touches(q.y) && holds(world, q) && q.id !== w.droppingThrough);
  if (p) return { kind: "platform", id: p.id };
  const s = level.solidsIn(w.x, feet - TOUCH_PX, w.x + w.w, feet + TOUCH_PX).find((q) => touches(q.y) && feetOver(w, q.x, q.x + q.w));
  return s ? { kind: "solid", id: s.id } : null;
};

/** A solid strictly inside the box (touching edges don't count). */
const blocked = (level: Level, x0: number, y0: number, x1: number, y1: number): boolean =>
  level.solidsIn(x0, y0, x1, y1).some((s) => s.x < x1 - TOUCH_PX && s.x + s.w > x0 + TOUCH_PX && s.y < y1 - TOUCH_PX && s.y + s.h > y0 + TOUCH_PX);

/**
 * Changes his posture, his feet staying where they are (B4): crouched he's
 * crouchHeight tall; standing, the tuning's height.
 */
const setPosture = (world: World, p: Posture): void => {
  const w = world.wizard;
  const h = heightOf(p, world.tuning);
  w.y += w.h - h;
  w.h = h;
  w.posture = p;
};

/**
 * The one clearance check for every growth of his body (B4-01, B4-02): standing up,
 * a jump from a crouch (ground or air), standing up in the air, and the climb. A
 * standing-height box with its feet at `feet` and its left side at `x` must have no
 * solid in it, and no line across the part he grows into, from `grownTop` up: lines
 * are one-way, so only growth can meet a line's underside (ADR-025: he can't stand up
 * under a line). The climb moves him whole (`grownTop` is the new top): solids only.
 */
const clearance = (world: World, x: number, feet: number, grownTop: number): boolean => {
  const { wizard: w, level, tuning: t } = world;
  const top = feet - t.wizardHeight;
  if (blocked(level, x, top, x + w.w, feet)) return false;
  return !level
    .platformsIn(x, top, x + w.w, grownTop + TOUCH_PX)
    .some((p) => p.y > top + TOUCH_PX && p.y <= grownTop + TOUCH_PX && p.id !== w.droppingThrough && level.piecesOf(p).some(([a, b]) => x < b && x + w.w > a));
};

/** Standing, or room to stand up where he is. */
const canStand = (world: World): boolean => world.wizard.posture === "stand" || clearance(world, world.wizard.x, world.wizard.y + world.wizard.h, world.wizard.y);

type LedgeHit = { x: number; y: number; side: -1 | 1; surface: LedgeSurface; edge: LedgeEdge; standX: number; standY?: number };

/** A real fixture endpoint, not the empty hull. The climb must fit on its
 * actual upper edge, and a neighbouring tile must not turn a seam into a ledge. */
const propLedge = (world: World, q: PropSurface, side: -1 | 1): LedgeHit | null => {
  const { wizard: w, level } = world;
  if (q.fixture === undefined || q.edge.length < 2 || w.droppingProp === q.id) return null;
  const first = q.edge[0]!, last = q.edge.at(-1)!;
  const [x,y] = side === 1 ? first : last;
  const hangX = side === 1 ? x - w.w : x;
  if (hangX < 0 || hangX + w.w > level.width || blocked(level, hangX,y,hangX+w.w,y+w.h)) return null;
  if (world.surfaces.some((other) => other !== q && other.id === q.id &&
    other.edge[0]![0] < hangX + w.w - TOUCH_PX && other.edge.at(-1)![0] > hangX + TOUCH_PX &&
    Math.abs((footing({ ...w, x:hangX },other, slopeOf(world))?.y ?? Infinity) - y) < 1)) return null;
  const inset = Math.min(w.w, last[0] - first[0]) / 2;
  const standX = side === 1 ? x + inset - w.w / 2 : x - inset - w.w / 2;
  const f = footing({ ...w, x:standX },q, slopeOf(world));
  if (!f || f.steep !== 0 || !clearance(world,standX,f.y,f.y-w.h)) return null;
  return { x,y,side,surface:propGround(q),edge:null,standX,standY:f.y };
};

/** The character at x along a platform (the inverse of anchor's xOf), rounded. */
const charAt = (p: Platform, x: number): number =>
  p.charEnd > p.charStart && p.x1 > p.x0 ? p.charStart + Math.round(((x - p.x0) * (p.charEnd - p.charStart)) / (p.x1 - p.x0)) : p.charStart;

/** A platform end's identity: a line's block and character; a rule's source element. */
const platformEdge = (p: Platform, x: number): LedgeEdge =>
  p.kind === "rule" ? (p.source !== undefined ? { source: p.source } : null) : { block: p.blockId, char: charAt(p, x) };

const sameEdge = (a: LedgeEdge, b: LedgeEdge): boolean =>
  a !== null && b !== null && ("source" in a ? "source" in b && a.source === b.source : "block" in b && a.block === b.block && a.char === b.char);

/**
 * Ledges (ADR-025, decision 2) with a top between y0 and y1 that the wizard's side is
 * within `reach` of: a solid's top corners, and the ends of a line or rule, a hole's cut
 * ends included (B2-04), when the gap beside them is at least as wide as he is (a
 * narrower hole is walked over or fallen through, ADR-023, and has no ledge). He must
 * fit beside it, hanging, and on top of it, climbed, with no solid in the way.
 */
const ledgesIn = (world: World, y0: number, y1: number, reach: number): LedgeHit[] => {
  const { wizard: w, level } = world;
  const hits: LedgeHit[] = [];
  const consider = (end: number, y: number, side: -1 | 1, surface: LedgeSurface, edge: LedgeEdge, len: number) => {
    if (y < y0 - TOUCH_PX || y > y1 + TOUCH_PX) return;
    if (Math.abs((side === 1 ? w.x + w.w : w.x) - end) > reach + TOUCH_PX) return;
    const hangX = side === 1 ? end - w.w : end;
    if (hangX < -TOUCH_PX || hangX + w.w > level.width + TOUCH_PX) return;
    if (blocked(level, hangX, y, hangX + w.w, y + w.h)) return;
    // Standing on it: his feet's middle over the surface, as far in as it allows.
    const inset = Math.min(w.w, len) / 2;
    const standX = side === 1 ? end + inset - w.w / 2 : end - inset - w.w / 2;
    if (!clearance(world, standX, y, y - w.h)) return; // the climb's own check (B4-01)
    hits.push({ x: end, y, side, surface, edge, standX });
  };
  const x0 = w.x - reach - TOUCH_PX;
  const x1 = w.x + w.w + reach + TOUCH_PX;
  const lines = level.platformsIn(x0 - w.w, y0 - TOUCH_PX, x1 + w.w, y1 + TOUCH_PX).filter((p) => p.id !== w.droppingThrough);
  // Another piece at the same height within his width of the end: the gap is too narrow.
  const gapFree = (end: number, y: number, side: -1 | 1) => {
    const g0 = side === 1 ? end - w.w : end;
    const g1 = side === 1 ? end : end + w.w;
    return !lines.some((q) => Math.abs(q.y - y) <= TOUCH_PX && level.piecesOf(q).some(([a, b]) => a < g1 - TOUCH_PX && b > g0 + TOUCH_PX));
  };
  for (const p of lines) {
    // Every piece's ends: the line's own, and a hole's cut ends.
    for (const [a, b] of level.piecesOf(p)) {
      if (gapFree(a, p.y, 1)) consider(a, p.y, 1, { kind: "platform", id: p.id }, platformEdge(p, a), b - a);
      if (gapFree(b, p.y, -1)) consider(b, p.y, -1, { kind: "platform", id: p.id }, platformEdge(p, b), b - a);
    }
  }
  for (const s of level.solidsIn(x0, y0 - TOUCH_PX, x1, y1 + TOUCH_PX)) {
    const edge = s.source !== undefined ? { source: s.source } : null;
    consider(s.x, s.y, 1, { kind: "solid", id: s.id }, edge, s.w);
    consider(s.x + s.w, s.y, -1, { kind: "solid", id: s.id }, edge, s.w);
  }
  for (const q of world.surfaces) for (const side of [-1,1] as const) {
    const h = propLedge(world,q,side);
    if (h && h.y >= y0 - TOUCH_PX && h.y <= y1 + TOUCH_PX &&
        Math.abs((side === 1 ? w.x+w.w : w.x)-h.x) <= reach + TOUCH_PX) hits.push(h);
  }
  return hits;
};

/** A moving ledge follows its fixture identity, including a split into a new body. */
const ledgeStill = (world: World, c: Extract<Contact, { kind: "ledge" }>): LedgeHit | undefined => {
  if (c.surface.kind === "prop") {
    const q = surfaceOf(world,c.surface.id,c.surface.fixture);
    return q ? propLedge(world,q,c.side) ?? undefined : undefined;
  }
  return ledgesIn(world, c.corner.y, c.corner.y, 0).find((h) => h.side === c.side && h.surface.kind === c.surface.kind && h.surface.id === c.surface.id && Math.abs(h.x - c.corner.x) <= TOUCH_PX);
};

/**
 * A rescanned level, for a wizard not re-placed by his ground anchor: ground (but a
 * prop's), a wall or a ledge is kept only if the new level has one where he is (named
 * afresh); else he is
 * in the air with every contact and lock cleared (ADR-025, decision 4: a reflow that
 * loses the surface).
 */
export const refindContact = (world: World): void => {
  const w = world.wizard;
  const c = w.contact;
  if (c.kind === "ground" && c.surface.kind !== "prop") {
    const s = supportAt(world);
    if (s) w.contact = { kind: "ground", surface: s };
    else detach(w);
  } else if (c.kind === "wall") {
    const s = wallAt(world, c.side);
    if (s) w.contact = { kind: "wall", side: c.side, surface: s };
    else detach(w);
  } else if (c.kind === "ledge") {
    const h = ledgeAgain(world, c);
    if (h) {
      w.x = h.side === 1 ? h.x - w.w : h.x; // the same ledge, where the reflow put it
      w.y = h.y;
      w.contact = { kind: "ledge", side: h.side, surface: h.surface, edge: h.edge, corner: { x: h.x, y: h.y } };
    } else detach(w);
  }
};

/**
 * The ledge he hung from, in a rescanned level (B2-05): the same text block's line end at
 * the same character, or the same element's corner, on the same side, wherever it is now.
 * Not one that merely sits at the same coordinates. Null when the level has none he can
 * hang from (leaves his position as it was).
 */
const ledgeAgain = (world: World, c: Extract<Contact, { kind: "ledge" }>): LedgeHit | null => {
  const { wizard: w, level } = world;
  if (c.surface.kind === "prop") return ledgeStill(world,c) ?? null;
  const edge = c.edge;
  if (edge === null) return null;
  const ends: { x: number; y: number }[] = [];
  if ("block" in edge) {
    for (const p of level.platforms) {
      if (p.kind === "rule" || p.blockId !== edge.block || edge.char < p.charStart || edge.char > p.charEnd) continue;
      for (const [a, b] of level.piecesOf(p)) {
        const x = c.side === 1 ? a : b;
        if (charAt(p, x) === edge.char) ends.push({ x, y: p.y });
      }
    }
  } else {
    for (const s of level.solids) if (s.source === edge.source) ends.push({ x: c.side === 1 ? s.x : s.x + s.w, y: s.y });
    for (const p of level.platforms) {
      if (p.kind !== "rule" || p.source !== edge.source) continue;
      for (const [a, b] of level.piecesOf(p)) ends.push({ x: c.side === 1 ? a : b, y: p.y });
    }
  }
  const was = { x: w.x, y: w.y };
  // Nearest first: an element can have more than one corner on a side.
  ends.sort((a, b) => Math.hypot(a.x - (c.side === 1 ? was.x + w.w : was.x), a.y - was.y) - Math.hypot(b.x - (c.side === 1 ? was.x + w.w : was.x), b.y - was.y));
  for (const e of ends) {
    w.x = c.side === 1 ? e.x - w.w : e.x;
    w.y = e.y;
    const hit = ledgesIn(world, e.y, e.y, 0).find((h) => h.side === c.side && Math.abs(h.x - e.x) <= TOUCH_PX && sameEdge(h.edge, edge));
    if (hit) {
      w.x = was.x;
      w.y = was.y;
      return hit;
    }
  }
  w.x = was.x;
  w.y = was.y;
  return null;
};

export const step = (world: World, commands: readonly Command[], dt: number): StepEvent[] => {
  const { wizard: w, tuning: t, level, held } = world;
  const events: StepEvent[] = [];

  // 1. Input → held state; a jump press is buffered, an early release cuts the jump.
  let pressed = false;
  let crouchPressed = false;
  for (const c of commands) {
    if (c.t === "move") {
      if (c.x !== held.x) w.runHeld = 0; // a new direction (or none) starts the run-up again
      held.x = c.x;
    } else if (c.t === "crouch") {
      if (c.down && !held.crouch) crouchPressed = true;
      held.crouch = c.down;
    } else if (c.t === "jump") {
      if (c.down && !held.jump) pressed = true;
      if (!c.down && held.jump && w.vy < 0) w.vy *= t.jumpCut;
      held.jump = c.down;
    } else if (c.t === "sprint") {
      held.sprint = c.down;
    } else if (c.t === "low") {
      held.low = c.down;
    }
  }

  // 1a. The surface named by the contact went (a grab's hole, ADR-023): only that contact
  // clears, with no coyote time (ADR-025, decision 4). The ground is found again in step 5,
  // which keeps coyote time.
  if (w.contact.kind === "wall" && w.contact.surface.kind === "solid" && !solidThere(level, w.contact.surface.id)) {
    w.contact = AIR;
    w.wallCoyote = 0;
  }
  if (w.contact.kind === "ledge") {
    const h = ledgeStill(world,w.contact);
    if (!h) {
      w.contact = AIR;
      w.coyote = 0;
    } else if (h.surface.kind === "prop") {
      const x = h.side === 1 ? h.x-w.w : h.x;
      // A moving grip must not carry the hanging wizard through a page solid.
      if (blocked(level,Math.min(x,w.x),Math.min(h.y,w.y),Math.max(x,w.x)+w.w,Math.max(h.y,w.y)+w.h)) {
        w.contact = AIR;
        w.coyote = 0;
        w.ledgeLock = t.ledgeLetGoLock;
      } else {
        w.x=x; w.y=h.y;
        w.contact={kind:"ledge",side:h.side,surface:h.surface,edge:h.edge,corner:{x:h.x,y:h.y}};
      }
    }
  }

  w.jumpBuffer = pressed ? t.jumpBuffer : Math.max(0, w.jumpBuffer - dt);
  // A fresh press always counts this step, even with jumpBuffer 0; the buffer only extends it (B2-01).
  let wantJump = pressed || w.jumpBuffer > 0;
  w.coyote = w.contact.kind === "ground" ? t.coyoteTime : Math.max(0, w.coyote - dt);
  w.wallCoyote = w.contact.kind === "wall" ? t.coyoteTime : Math.max(0, w.wallCoyote - dt);
  w.wallLock = w.wallLock - dt > 1e-9 ? w.wallLock - dt : 0; // no float remainder past the step it ends on
  w.ledgeLock = w.ledgeLock - dt > 1e-9 ? w.ledgeLock - dt : 0;

  // 1b. Hanging from a ledge (ADR-025): down lets go, and beats a jump in the same step;
  // a jump, or one buffered before the catch, climbs; anything else, he stays.
  if (w.contact.kind === "ledge") {
    const hang = w.contact;
    if (crouchPressed) {
      w.contact = AIR;
      w.ledgeLock = t.ledgeLetGoLock;
      w.jumpBuffer = 0; // one action per keydown: no jump after the let-go
      pressed = false;
      wantJump = false;
    } else if (wantJump && clearance(world, ledgeStill(world, hang)?.standX ?? w.x, ledgeStill(world,hang)?.standY ?? hang.corner.y, (ledgeStill(world,hang)?.standY ?? hang.corner.y) - w.h)) {
      const top = ledgeStill(world, hang);
      if (top) w.x = top.standX;
      w.y = (top?.standY ?? hang.corner.y) - w.h;
      w.vx = 0;
      w.vy = 0;
      w.contact = { kind: "ground", surface: hang.surface };
      w.coyote = t.coyoteTime;
      w.jumpBuffer = 0;
      pressed = false;
      wantJump = false;
      events.push({ t: "landed" });
    } else {
      // Staying (B4-01: a climb with no room above the ledge is refused, and the press is spent).
      if (wantJump) w.jumpBuffer = 0;
      w.vx = 0;
      w.vy = 0;
      w.anchor = null;
      return events;
    }
  }

  // 1c. Posture and locomotion on the ground (ADR-025, B4): C held goes low, from a
  // sprint into a slide; letting go stands up when there's room; Shift sprints standing.
  if (w.contact.kind === "ground") {
    if (held.low && w.posture === "stand") {
      setPosture(world, "crouch");
      w.locomotion = w.locomotion === "sprint" && Math.abs(w.vx) > Math.min(t.crouchSpeed, t.sprintSpeed) ? "slide" : "walk";
    } else if (!held.low && w.posture === "crouch" && w.locomotion !== "slide" && canStand(world)) {
      setPosture(world, "stand");
    }
    if (w.locomotion !== "slide") w.locomotion = held.sprint && w.posture === "stand" ? "sprint" : "walk";
  }

  // 2. Drop through a platform (a down press; down does nothing else, ADR-024 decision 1), or jump.
  // On the ground a jump beats a drop pressed in the same step (ADR-025, decision 4).
  const dropThrough = (ground: Ground) => {
    if (ground.kind === "prop") dropProp(w, ground);
    else if (ground.kind === "platform") w.droppingThrough = ground.id;
    else return; // the page bottom and solids hold
    w.contact = AIR;
    w.coyote = 0;
  };
  if (crouchPressed && w.contact.kind === "ground" && !wantJump) dropThrough(w.contact.surface);
  // What he carries (ADR-029 point 10): his run, and his jump's height (a rise goes as v², so its speed as the root).
  const carry = carryFactors(world.heldKg ?? 0, world.matter);
  const lift = Math.sqrt(carry.jump);
  if (wantJump) {
    const jump = () => {
      const ground = groundOf(w);
      const under = ground?.kind === "prop" ? surfaceOf(world, ground.id, ground.fixture) : undefined;
      w.vy = (held.jump ? -t.jumpSpeed : -t.jumpSpeed * t.jumpCut) * lift; // a buffered press already released jumps low
      // He stands up to jump; a sprint (or a slide) carries into the air as a sprint (B4).
      if (w.posture === "crouch") setPosture(world, "stand");
      w.locomotion = w.locomotion === "walk" ? "walk" : "sprint";
      if (under) {
        w.vx += under.vx; // jumping off a moving prop keeps its motion
        w.vy += Math.min(0, under.vy);
      }
      w.contact = AIR;
      w.coyote = 0;
      w.wallCoyote = 0; // a ground jump leaves any wall behind
      w.jumpBuffer = 0;
      events.push({ t: "jumped" });
    };
    const wallJump = () => {
      const side = w.contact.kind === "wall" ? w.contact.side : w.lastWall;
      const angle = (t.wallJumpAngle * Math.PI) / 180;
      w.vx = -side * t.wallJumpSpeed * Math.cos(angle);
      w.vy = -t.wallJumpSpeed * Math.sin(angle) * (held.jump ? 1 : t.jumpCut) * lift;
      w.facing = side === 1 ? -1 : 1;
      w.contact = AIR;
      w.lastWall = side;
      w.wallCoyote = 0;
      w.wallLock = t.wallJumpLock;
      w.coyote = 0;
      w.jumpBuffer = 0;
      w.airJumpsLeft = t.airJumps;
      events.push({ t: "jumped" });
    };
    // A ground jump with no room to stand up does nothing: it never becomes an air jump (B4-01).
    if (w.contact.kind === "ground" || w.coyote > 0) {
      if (canStand(world)) jump();
    } else if (w.contact.kind === "wall" || w.wallCoyote > 0) wallJump();
    else if (pressed && w.airJumpsLeft > 0 && canStand(world)) {
      w.airJumpsLeft--;
      jump();
    }
  }

  // 3. Velocity: run, friction, gravity; then the caps. A wall jump's lock ignores steering.
  const grounded = w.contact.kind === "ground";
  if (w.locomotion === "slide") {
    // A slide (B4): steering ignored, slowing by slideFriction until crouch speed, then a crouch.
    w.vx = approach(w.vx, 0, t.slideFriction * dt);
    if (Math.abs(w.vx) <= t.crouchSpeed) w.locomotion = "walk";
  } else if (held.x !== 0 && w.wallLock === 0) {
    w.runHeld += dt;
    const ramp = t.runRampTime > 0 ? Math.min(1, w.runHeld / t.runRampTime) : 1;
    const top =
      carry.run * (w.posture === "crouch" ? t.crouchSpeed : w.locomotion === "sprint" ? t.sprintSpeed : t.walkSpeed + (t.runSpeed - t.walkSpeed) * ramp);
    w.vx = approach(w.vx, held.x * top, (grounded ? t.groundAccel : t.airAccel) * dt);
    w.facing = held.x;
  } else if (grounded) {
    w.vx = approach(w.vx, 0, t.groundFriction * dt);
  }
  if (!grounded) w.vy = Math.min(w.vy + t.gravity * (w.vy >= 0 ? t.fallGravityMultiplier : 1) * dt, t.maxFallSpeed);
  if (w.contact.kind === "wall" && held.x === w.contact.side) w.vy = Math.min(w.vy, t.wallSlideSpeed); // a wall slide
  const cap = SPEED_CAP_EM_S * level.contentEmPx;
  w.vx = clamp(w.vx, -cap, cap);
  w.vy = clamp(w.vy, -cap, cap);

  // 3b. Matter (ADR-029): the solver's report of the last step, before he moves; then the fields.
  meetMatter(world, events);
  if (world.field) {
    w.vx += world.field.ax * dt;
    // What he stands on holds him against a pull down, as against a push down.
    if (!(grounded && world.field.ay > 0)) w.vy += world.field.ay * dt;
  }

  // 4. Move horizontally; solids and the page edges stop the wizard. A prop he stands on carries him first.
  const riding = groundOf(w);
  const rideSurface = riding?.kind === "prop" ? surfaceOf(world, riding.id, riding.fixture) : undefined;
  // Transport and player motion share the same wall sweep. Applying transport
  // first used to put the wizard inside a wall before collision was tested.
  const moveX = (rideSurface?.dx ?? 0) + w.vx * dt;
  let nx = w.x + moveX;
  for (const s of level.solidsIn(Math.min(w.x, nx), w.y, Math.max(w.x, nx) + w.w, w.y + w.h)) {
    if (!(w.y < s.y + s.h - TOUCH_PX && w.y + w.h > s.y + TOUCH_PX)) continue; // standing on it, or under it, isn't a side hit
    // On a sloped prop that lies over the solid's near corner (P3 B2: a rule tipped across a
    // support), his box's low corner dips under the slope, but his feet are on what lies over the
    // solid: its side isn't a wall.
    // On a slope over the solid's corner (P3 B2), his flat box's low corner dips under the surface
    // he rides, which lies over the corner: he rises the pixel or two onto it, not into a wall.
    const near = moveX > 0 ? s.x : s.x + s.w;
    if (rideSurface && liesOver(rideSurface, s, near, near) && clearance(world, w.x, s.y, s.y - w.h)) { w.y = s.y - w.h; continue; }
    if (moveX > 0 && w.x + w.w <= s.x && nx + w.w > s.x) nx = s.x - w.w;
    else if (moveX < 0 && w.x >= s.x + s.w && nx < s.x + s.w) nx = s.x + s.w;
  }
  const clampedX = clamp(nx, 0, level.width - w.w);
  if (clampedX !== nx || nx !== w.x + moveX) {
    w.vx = 0;
    if (w.locomotion === "slide") w.locomotion = "walk"; // a slide into a wall ends, crouched
  }
  w.x = clampedX;

  // 5. Still supported after moving sideways? Walking off an edge starts a fall.
  const standing = groundOf(w);
  if (standing?.kind === "prop") {
    let under = surfaceOf(world, standing.id, standing.fixture);
    let foot = under ? footing(w, under, slopeOf(world)) : null;
    if (under?.fixture !== undefined) {
      // Step across adjoining real fixtures of the same rigid body. Never
      // jump to a different height of the shell just because x overlaps it.
      const mid = w.x + w.w / 2;
      const expected = w.y + w.h + under.dy;
      const limit = (Math.abs(w.vx * dt) + Math.abs(under.dx)) * slopeOf(world) + 0.5;
      const alternatives = world.surfaces.flatMap((q) => {
        if (q.id !== under!.id || q.fixture === undefined || q === under) return [];
        const f = footing(w, q, slopeOf(world));
        if (!f || f.steep !== 0 || Math.abs(f.y - expected) > limit ||
            mid < q.edge[0]![0] || mid > q.edge.at(-1)![0]) return [];
        return [{ q, f }];
      }).sort((a,b) => Math.abs(a.f.y-expected)-Math.abs(b.f.y-expected));
      const a = alternatives[0];
      if (a && (!foot || foot.steep !== 0 || mid < under.edge[0]![0] || mid > under.edge.at(-1)![0])) {
        under = a.q;
        foot = a.f;
      }
    }
    if (under && foot && foot.steep === 0) {
      const targetY = foot.y - w.h;
      let safeY = targetY;
      let support: Ground | null = null;
      let held = false;
      for (const s of level.solidsIn(w.x, Math.min(w.y, targetY), w.x + w.w, Math.max(w.y, targetY) + w.h)) {
        if (!feetOver(w, s.x, s.x + s.w)) continue;
        if (targetY < w.y && w.y >= s.y + s.h && safeY < s.y + s.h) safeY = s.y + s.h;
        else if (targetY > w.y && w.y + w.h <= s.y && safeY + w.h > s.y) {
          safeY = s.y - w.h;
          // A solid the prop lies over (P3 B2) holds his box out of itself, but he stays on the prop.
          support = liesOver(under, s, w.x, w.x + w.w) ? null : { kind: "solid", id: s.id };
          if (!support) held = true;
        }
      }
      if (safeY + w.h > level.height) {
        safeY = level.height - w.h;
        support = { kind: "floor" };
      }
      w.y = safeY;
      if (safeY !== targetY && held && support === null) w.contact = { kind:"ground", surface:propGround(under) };
      else if (safeY !== targetY) {
        // No crushing/teleportation: a one-way prop can pass Jay, but cannot
        // push him through a solid. Release this support until he clears it.
        dropProp(w, under);
        w.contact = support ? { kind: "ground", surface: support } : AIR;
        w.vy = 0;
      } else w.contact = { kind:"ground", surface:propGround(under) };
    } else {
      if (foot) w.vx += foot.steep * SLIDE_PX_S; // too steep: he slides off, downhill
      w.contact = AIR;
      if (under) dropProp(w, under); // and falls past it rather than landing on it again
    }
  } else if (standing) {
    const support = supportAt(world);
    w.contact = support ? { kind: "ground", surface: support } : AIR;
  }

  // 6. Move vertically: ceilings stop a rise; a fall lands on the highest thing crossed,
  // or, crossing none, catches a ledge it passes (ADR-025).
  if (w.contact.kind !== "ground") {
    const feet = w.y + w.h;
    let ny = w.y + w.vy * dt;
    if (w.vy < 0) {
      for (const s of level.solidsIn(w.x, ny, w.x + w.w, w.y)) {
        if (feetOver(w, s.x, s.x + s.w) && w.y >= s.y + s.h && ny < s.y + s.h) {
          ny = s.y + s.h;
          w.vy = 0;
        }
      }
    } else {
      const newFeet = ny + w.h;
      // The highest ground crossed. A platform landing is judged first (L6): one whose
      // support the strike broke is gone, and the search runs again.
      // Static support can break synchronously. A prop he lands on gets no impulse:
      // his weight presses it from the next step on (ADR-029, decisions 5 and 7).
      const judged = new Set<string>();
      const breaksSupport = (surface: Ground, x0: number, x1: number, y: number, by: Landing["by"]) => {
        if (!world.judge || surface.kind === "floor" || surface.kind === "prop") return false;
        const key = surface.kind + ":" + surface.id;
        if (judged.has(key)) return false;
        judged.add(key);
        const support = surface.kind === "platform" ? { platformId: surface.id } : { solidId: surface.id };
        return world.judge({ ...support, x0, x1, y, vx: w.vx, vy: w.vy, by });
      };
      let land: { y: number; ground: Ground } | null = null;
      for (let tries = 0; ; tries++) {
        land = newFeet >= level.height ? { y: level.height, ground: { kind: "floor" } } : null;
        for (const p of level.platformsIn(w.x, feet - TOUCH_PX, w.x + w.w, newFeet)) {
          if (feet <= p.y + TOUCH_PX && newFeet >= p.y && holds(world, p) && landable(world, p) && (!land || p.y < land.y)) {
            land = { y: p.y, ground: { kind: "platform", id: p.id } };
          }
        }
        for (const s of level.solidsIn(w.x, feet - TOUCH_PX, w.x + w.w, newFeet)) {
          if (feet <= s.y + TOUCH_PX && newFeet >= s.y && feetOver(w, s.x, s.x + s.w) && (!land || s.y < land.y)) {
            land = { y: s.y, ground: { kind: "solid", id: s.id } };
          }
        }
        for (const q of world.surfaces) {
          const foot = footing(w, q, slopeOf(world));
          if (!foot || foot.steep !== 0) continue; // too steep to land on
          const before = q.previousEdge ? footing({ ...w, x: w.x - q.dx }, { ...q, edge: q.previousEdge }, slopeOf(world))?.y ?? foot.y - q.dy : foot.y - q.dy;
          if (w.droppingProp !== null && (q.fixture === w.droppingFixture && q.fixture !== undefined ||
              q.id === w.droppingProp && (w.droppingFixture === undefined || before <= feet + TOUCH_PX))) continue;
          if (feet <= before + TOUCH_PX && newFeet >= foot.y && (!land || foot.y < land.y)) {
            land = { y: foot.y, ground: propGround(q) };
          }
        }
        if (!land || tries >= LAND_RETRIES || !breaksSupport(land.ground, w.x, w.x + w.w, land.y, "feet")) break;
      }
      // Falling past a ledge catches it, unless down is held, he's crouched (B4-02), he just let go of one, or he
      // presses away from that ledge's side (B2-02: toward it, or neither way, catches).
      // Passed in this step: one level with his top already was passed in the last (or
      // is where a lost ledge left him: a different element there isn't caught, B2-05).
      // A catch on a line's end is judged like a landing (L6): his hands strike the end; one
      // that breaks it is no ledge, and he looks again on what's left, still falling.
      let hit: LedgeHit | null = null;
      for (let tries = 0; !land && !held.crouch && w.ledgeLock === 0 && w.posture === "stand"; tries++) {
        const catchable = ledgesIn(world, w.y, ny, t.ledgeReach).filter((h) => h.y > w.y + TOUCH_PX && held.x !== -h.side);
        hit = catchable.reduce<LedgeHit | null>((best, h) => (!best || h.y < best.y || (h.y === best.y && h.side < best.side) ? h : best), null);
        if (!hit || tries >= LAND_RETRIES) break;
        const [x0, x1] = hit.side === 1 ? [hit.x, hit.x + LEDGE_GRIP_PX] : [hit.x - LEDGE_GRIP_PX, hit.x];
        if (!breaksSupport(hit.surface, x0, x1, hit.y, "hands")) break;
        hit = null;
      }
      if (hit) {
        w.x = hit.side === 1 ? hit.x - w.w : hit.x;
        ny = hit.y;
        w.vx = 0;
        w.vy = 0;
        w.contact = { kind: "ledge", side: hit.side, surface: hit.surface, edge: hit.edge, corner: { x: hit.x, y: hit.y } };
        w.facing = hit.side;
        w.airJumpsLeft = t.airJumps; // a ledge grab gives the air jump back (decision 3)
        w.coyote = 0;
        w.wallCoyote = 0;
        w.wallLock = 0;
      }
      if (land) {
        ny = land.y - w.h;
        w.vy = 0;
        w.contact = { kind: "ground", surface: land.ground };
        w.airJumpsLeft = t.airJumps;
        w.wallCoyote = 0; // landing ends any wall's coyote time and a wall jump's lock
        w.wallLock = 0;
        events.push({ t: "landed" });
      }
    }
    w.y = ny;
  }

  // 7. A platform being dropped through is cleared once the wizard is below it.
  if (w.droppingThrough !== null) {
    const through = level.platforms[w.droppingThrough];
    if (!through || w.y + w.h > through.y) w.droppingThrough = null;
  }

  if (w.droppingProp !== null) {
    const through = surfaceOf(world, w.droppingProp, w.droppingFixture);
    const below = through ? Math.max(...through.edge.map(([, y]) => y)) : 0;
    if (!through || w.y + w.h > below + TOUCH_PX) { w.droppingProp = null; delete w.droppingFixture; } // below its lowest point
  }

  // 8. On a wall: in the air, holding toward a wall that touches his side (not the one a wall jump just left).
  if (w.contact.kind === "air" || w.contact.kind === "wall") {
    const toward = held.x;
    const wall = toward !== 0 && w.posture === "stand" && !(w.wallLock > 0 && toward === w.lastWall) ? wallAt(world, toward) : null;
    if (wall && toward !== 0) {
      w.contact = { kind: "wall", side: toward, surface: wall };
      w.lastWall = toward;
    } else w.contact = AIR;
  }

  // 8b. The constraint table (ADR-025, decision 4): off the ground he stands as soon as
  // there's room (B4-02: until then he falls crouched), and a slide ends; on a wall or a
  // ledge he walks (a sprint is kept only in the air).
  if (w.contact.kind !== "ground") {
    if (w.posture === "crouch" && canStand(world)) setPosture(world, "stand");
    if (w.posture === "crouch") w.locomotion = "walk";
    if (w.locomotion === "slide" || (w.contact.kind !== "air" && w.locomotion === "sprint")) w.locomotion = "walk";
  } else if (w.posture === "stand" && w.locomotion === "slide") w.locomotion = "walk";

  // 9. The ground anchor: which characters the wizard stands on.
  const ground = groundOf(w);
  const on = ground?.kind === "platform" ? (level.platforms[ground.id] as Platform) : null;
  w.anchor = on && on.kind !== "rule" ? anchorOn(on, w.x + w.w / 2) : null; // a rule holds no characters

  return events;
};
