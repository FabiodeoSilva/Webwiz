// The physics host (P2 A1): the state one createPhysics shares across its modules, and the
// module-level helpers. Each module installs its operations on the host; every call between
// them goes through it. initHost runs the original initializers in their original order
// (body creation order is part of determinism), after every module has installed.
import type { DormancyOptions, DormantInfo, DormantIsland } from "./dormancy.js";
import { Distance, DistanceInput, DistanceOutput, SimplexCache, World, type Body, type Contact, type Fixture, type Joint } from "planck";
import type { ForceField, JayMatter, PiecePhysics, PropKind, PropPhysics } from "@webwiz/content";
import type { Accel } from "../fields.js";
import { SPEED_CAP_EM_S } from "@webwiz/protocol";
import { type ContactNormal } from "../contact.js";
import type { Level } from "../level.js";
import { FIXED_DT, type JayBody, type JayContact, type JayLoad, type PropSurface, type Wizard } from "../world.js";
import type { BootPose } from "../impacts.js";
import type { Melee } from "../melee.js";

import { type Cavity, type MatterContainment } from "../containment.js";
import type { Plane } from "./planes.js";
import { type SupportNetwork } from "../support.js";
import { PX_PER_M, type MatterAssembly, type MatterMaterial } from "../matter.js";
import { type GraphAtom, type ResolvedBond } from "../matter-graph.js";
import { type MatterSourceSpan } from "../matter-source.js";
/** A contact counts as holding a body up when its normal points this close to straight up (cos of about 45°). */
export const SUPPORT_NORMAL = 0.7;
/**
 * The physics preset, fixed at build time (apps/extension/wxt.config.ts, Vite `define`):
 * false in p1 builds, so the bundler drops every path guarded by PREVIEW. Undefined (sim's
 * own tests, the tools) means preview, so every path stays under test. A compile-time
 * constant, not a clock or randomness (CLAUDE.md rule 3). p1 never reaches these paths: its
 * matter is always progressive, with no authored bonds, shells, cargo or support networks.
 */
declare const __PHYSICS_PREVIEW__: boolean | undefined;
export const PREVIEW = typeof __PHYSICS_PREVIEW__ === "undefined" || __PHYSICS_PREVIEW__;
export const VELOCITY_ITERATIONS = 8;
export const POSITION_ITERATIONS = 3;
/** How far, in px, a prop's bottom may sit below a platform and still land on it (Planck's contact slop is ~0.3 px). */
export const ONE_WAY_TOLERANCE_PX = 2;

export const m = (px: number) => px / PX_PER_M;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const px = (metres: number) => metres * PX_PER_M;

export type PropMode = "carried" | "flying" | "resting";

export type PropState = {
  id: number;
  kind: PropKind;
  /** Centre, document px. */
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  vx: number;
  vy: number;
  mode: PropMode;
  /** Where it exists (ADR-031): drawn by plane, and it touches only its own plane. */
  plane: Plane;
  /** In Back: the block whose pocket holds it (P3 A2: what it rests on through a layout change). */
  pocket?: number;
  sleeping: boolean;
  /** ADR-030: dormant, without a body; drawn from its record. */
  dormant?: true;
};

/** A prop meeting the page: a platform it landed on, or a solid; x, y on the platform or the solid's face. */
export type Hit = { prop: number; on: "platform" | "solid"; id: number; blockId: number; x: number; y: number; speed: number };
/** Hits waiting to be taken; the rest of a burst is dropped. */
export const MAX_HITS = 16;
/** A prop's contact with the same platform or solid again within this many steps (a tumbling landing) is the same hit. */
export const HIT_REPEAT_STEPS = 15;

/** Optional source identity for an ordinary carried object. A transported
 * item may have a local key without owning any span on this document. */
export type PropMatter = Readonly<{ key: string; sourceSpan?: MatterSourceSpan }>;
export type NewProp = { kind: PropKind; x: number; y: number; w: number; h: number; matter?: PropMatter };

/** A word of a live run (docs/plans/physics.md, P1): its key, centre and size, document px. */
/**
 * `group`: the atoms of one word broken into letters (P2 B1). The page holds the group, not the
 * letter: its attachment is the group's, summed over its atoms (L3); letters hold to each other by bonds.
 */
export type NewAtom = { key: string; x: number; y: number; w: number; h: number; material?: MatterMaterial; sourceSolid?: number; sourceSpan?: MatterSourceSpan; group?: string };
/** A live word where it is now: centre, size, angle, and whether its attachment to the page holds. */
export type AtomState = { key: string; x: number; y: number; w: number; h: number; angle: number; attached: boolean };
/** Read projection of existing matter, not another state store. Absent keys
 * are not necessarily destroyed: dormant source matter has no solver body. */
export type MatterState = AtomState & {
  body: number;
  phase: "attached" | "suspended" | "carried" | "dynamic" | "settled";
  sourceSpan?: MatterSourceSpan;
};
/**
 * What happened to the live words this step (L3): an atom's attachment cracked; the
 * boundary between two atoms was cut; a compound came off the page (the same id, now
 * a prop); a loose compound split, `from` keeping its id and the right part as `id`.
 */
export type PieceEvent =
  | { kind: "cracked"; atom: string }
  | { kind: "cut"; a: string; b: string }
  | { kind: "loose"; id: number; atoms: string[]; batch?: number }
  | { kind: "split"; from: number; id: number; atoms: string[] }
  /** ADR-030: a sleeping island gave up its bodies (the same ids, kept in the record), or woke. */
  | { kind: "dormant"; island: number; ids: number[] }
  | { kind: "woken"; island: number; ids: number[] };
/**
 * A strike (L4, L5): a striker moving from `from` to `to` (document px), its velocity
 * at contact (px/s, before any cap) and its mass (kg). `half` is the striker's half-size
 * (its bounds, px), which the path is grown by; `prop` is the striking prop, which
 * takes the reaction.
 */
export type StrikeRecord = {
  supportSolid?: number; from: { x: number; y: number }; to: { x: number; y: number }; v: { x: number; y: number }; mass: number; half?: { x: number; y: number }; prop?: number; /** The kick's sweep: it loads attached material only, and passes loose matter (its boot's body meets that). */ attachedOnly?: true; /** The kick's sweep: his feet, px. A solid whose top is here or lower is the floor he stands on, not a wall: the boot passes it. */ floor?: number };
export type StrikeResult =
  | { hit: "none" }
  | { hit: "solid"; id: number; at: { x: number; y: number } }
  | { hit: "prop"; id: number; at: { x: number; y: number }; impulse: { x: number; y: number } }
  | {
      hit: "piece";
      id: number;
      atom: string;
      at: { x: number; y: number };
      /** The blow along the contact normal and friction (kg·px/s). */
      impulse: { x: number; y: number };
      /** What the word took of it: what its attachments held before breaking, and what the loose part was given (kg·px/s). */
      taken: number;
      /** The compound that came off the page, if one did (the struck word's). */
      loose: number | null;
    };

// Collision groups: the Level's geometry and walls (Planck's default group, 0x0001),
// props, and pieces. A piece meets only props, and never a prop in the hand: it sits
// in the page's own lines, so it must not touch the Level, other pieces or what the
// wizard carries. A piece is a sensor: a prop meeting it fast enough strikes it (an
// impulse each way), and otherwise passes; props rest on the Level's lines as before.
export const GROUP_PROP = 0x0002;
export const GROUP_PIECE = 0x0004;
/** Jay's body (ADR-029, decision 2): it meets props and loose matter only, never the Level, attached words or what he carries. */
export const GROUP_JAY = 0x0008;

export type Geometry = { kind: "platform" | "solid" | "wall"; id: number; /** A platform piece's span (holes cut platforms, ADR-023). */ x0?: number; x1?: number };
export type PropData = { prop: number; fixtureAtom?: string };
export type AtomData = { piece: number; atom: string };

type PhysicsBase = {
  level: Level;
  physics: PropPhysics;
  /** Gravity, px/s² (the wizard's, so props and wizard fall alike): the default field. */
  gravityPx: number;
  /**
   * The force fields (P2 A5), in place of the default field when given: the uniform ones with
   * no box are the solver's gravity, the rest are given to awake bodies before each step.
   */
  fields?: readonly ForceField[];
  /** The seeded generator (CLAUDE.md rule 3). */
  rng: () => number;
  /** Live pieces' tuning (P1); without it, addCompound refuses. */
  pieces?: PiecePhysics;
};
/**
 * Jay meets matter (ADR-029); without it, he has no body and no report. With it, the support
 * angle: tuning.maxSlopeDeg, the controller's own (the ruling on decision 5: one value).
 */
export type PhysicsOptions = PhysicsBase & ({ jay?: undefined; maxSlopeDeg?: undefined } | { jay: JayMatter; maxSlopeDeg: number });

/**
 * What the host lets break this call (decision record after #161, finding 1): data,
 * prepared before the step or strike. A compound comes off the page only if every one
 * of its atoms is admissible (its source checks passed, its claim is free, its mask can
 * be applied) and the budget covers it whole; else the strike lands as on a solid. A
 * split of a loose compound takes one body from the budget, never its atoms again.
 * Without a gate (the sim's own tests), only maxDynamicProps limits.
 */
export type FractureGate = {
  admissible: { has(key: string): boolean };
  budget: { bodies: number; atoms: number; rects?: number };
  /** Measured source rectangle cost by atom; required when rects is finite. */
  rectsByAtom?: ReadonlyMap<string, number>;
  /** Shared mask identity; a group costs once per gate. Zero is valid only for an explicit unpooled mask group. */
  rectGroupByAtom?: ReadonlyMap<string, string>;
};
export const OPEN_GATE: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
/** `plane`: where it exists (ADR-031). Carried means in Near (or Far); it collides by its plane alone. */
export type Prop = { id: number; kind: PropKind; w: number; h: number; body: Body; mode: PropMode; plane: Plane; /** In Back: the block whose pocket holds it. */ pocket?: number; matter?: PropMatter };
export type Pose = { x: number; y: number; angle: number };
// Live pieces (docs/plans/physics.md, P1, under the laws L1–L8). A run of neighbouring
// words is one compound body with one fixture per word, an atom (L3: cohesion is the
// compound, never a chain of joints). Attached, the compound is static and its
// fixtures are sensors: props pass over it and rest on the Level's lines, and what
// meets it fast enough strikes it. Each atom is attached to the page on its own;
// attachment and cohesion are independent (L3). A strike is one record (L4): where the
// striker comes from, its velocity at contact and its effective mass; the first thing
// along its path takes it (L5), and the impulse follows the contact normal, at the
// contact point. On an attached compound the struck atom's attachment takes what it
// can and the rest travels along the run: a boundary whose bending moment is over its
// strength splits, an attachment over its strength breaks and passes the rest on. A
// part left with no attachment is loose: the same body and id, now dynamic, a prop
// (L2). A loose compound splits the same way under its contact impulses.
/** An atom: its place in its body (lx, ly) and on the page when it was welded there (hx, hy: its home, for reattach). */
export type Atom = { key: string; lx: number; ly: number; hx: number; hy: number; w: number; h: number; mass: number; attached: boolean; material: MatterMaterial; sourceSolid?: number; sourceSpan?: MatterSourceSpan; group?: string };
/**
 * `hinge` (B2, peeling): the attachment edge a blow peeled last, the farthest from it, waiting to
 * become a revolute joint when this compound comes off the page. `side` is which end of that atom
 * it holds (-1 its left edge, 1 its right); `strength` is that edge's share of the group's attachment.
 */
/** `at`: the pivot as an offset from the atom's centre, px (a frame's corner, P3 B3); absent, its outer edge on `side`. */
export type PendingHinge = { atom: string; side: -1 | 1; strength: number; at?: { x: number; y: number } };
export type Compound = { id: number; body: Body; atoms: Atom[]; loose: boolean; assembly: MatterAssembly; bonds: ResolvedBond[]; explicit: boolean; hinge?: PendingHinge };
/** A loose compound hanging from the page by its last edge (B2): the joint, its static anchor, and what it holds. */
/** `angle0`: the body's angle when it was first pinned, which a revolute hinge's limit (`limit`, rad either way) is measured from, across repins too. */
/** `crushed`: steps in a row another dynamic body has overlapped it past the solver's tolerance while it held that load (#305). */
export type Hinge = { joint: Joint; anchor: Body; atom: string; strength: number; x: number; y: number; rope?: number; angle0: number; limit?: number; crushed?: number };
/**
 * A run of neighbouring words on a line, attached to the page: one static compound
 * (centres and sizes, px; `attached[i]` false for a word whose attachment broke
 * before, held by its neighbours). Null when it would take the live atoms past
 * maxPieces.
 */
export type Prepared = { atoms: Atom[]; assembly: MatterAssembly; bonds: ResolvedBond[]; explicit: boolean };
export type ActivationSpec = { atoms: readonly NewAtom[]; attached?: readonly boolean[]; assembly?: MatterAssembly };
/** A box (centre, size, angle), document px. */
export type Box2 = { x: number; y: number; w: number; h: number; angle: number };

/** One createPhysics's state and operations: each module installs its operations here. */
export type Host = {
  physics: PropPhysics;
  rng: () => number;
  level: Level;
  world: World;
  speedCapPx: number;
  props: Map<number, Prop>;
  nextId: number;
  previewRan: Set<string>;
  note: (marker: `ww-preview-sim-${string}`) => void;
  makeWalls: () => Body;
  walls: Body;
  statics: Map<string, Body>;
  platformSpans: Map<string, [number, number][]>;
  staticsWanted: number;
  holesSeen: number;
  geometryOf: (f: Fixture) => Geometry | PropData | null;
  isProp: (d: Geometry | PropData | null) => d is PropData;
  onTop: Map<Contact, boolean>;
  propOnTop: (contact: Contact) => boolean | null;
  posesAtStepStart: Map<number, { now: Pose; prev: Pose | undefined; }>;
  velocityAtStepStart: Map<number, { x: number; y: number; omega: number; cx: number; cy: number; }>;
  hits: Hit[];
  clamp: (v: number, lo: number, hi: number) => number;
  stepCount: number;
  lastHit: Map<number, { key: string; step: number; }>;
  pushHit: (hit: Hit) => void;
  hitOf: (contact: Contact, top: boolean | null) => void;
  halfWidth: (angle: number, w: number, h: number) => number;
  entryTime: (a: Pose, b: Pose, w: number, h: number, x0: number, x1: number) => number;
  lowestPointOverPx: (pose: Pose, w: number, h: number, x0: number, x1: number) => number | null;
  poseAt: (a: Pose, b: Pose, t: number) => Pose;
  catchOnLine: (prop: Prop) => void;
  syncStatics: () => void;
  graphAtoms: (atoms: readonly Atom[]) => GraphAtom[];
  runsOf: (atoms: readonly Atom[], bonds: readonly ResolvedBond[]) => number[][];
  compounds: Map<number, Compound>;
  supportOf: Map<number, SupportNetwork>;
  containmentOf: Map<number, Readonly<{ shell: number; contents: readonly number[]; cavity: Cavity; }>>;
  setContainments: (relations: readonly MatterContainment[]) => boolean;
  attachedContents: (shell: Compound) => Compound[] | null;
  setSupportNetworks: (networks: readonly SupportNetwork[]) => boolean;
  supportPlan: (c: Compound) => { strength: number; collapse: Compound[]; } | null;
  pieceEvents: PieceEvent[];
  pieceTuning: () => PiecePhysics;
  gate: FractureGate;
  budgetLeft: { bodies: number; atoms: number; rects: number; };
  capacityDemand: { bodies: number; atoms: number; rects: number } | null;
  /** Set when roomFor refuses for want of capacity, cleared before each strike's load (ruling 5). */
  refusedForRoom: boolean;
  reservedRectGroups: Set<string>;
  open: (g: FractureGate | undefined) => void;
  rectCost: (atoms: readonly Atom[]) => number;
  roomFor: (bodies: number, atoms: readonly Atom[]) => boolean;
  attachedAtomCount: () => number;
  buildFixtures: (c: Compound) => void;
  recentre: (atoms: readonly Atom[]) => { cx: number; cy: number; atoms: Atom[]; };
  boundsOf: (atoms: readonly Atom[]) => { w: number; h: number; };
  attachedCompound: (atoms: readonly Atom[], cx: number, cy: number, assembly: MatterAssembly, bonds: ResolvedBond[], explicit: boolean) => number;
  prepareCompound: (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly) => Prepared | null;
  ordinaryMatter: () => PropMatter[];
  uniqueMatter: (groups: Iterable<readonly PropMatter[]>) => boolean;
  instantiate: (p: Prepared) => number;
  addCompound: (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly) => number | null;
  removeCompound: (id: number) => void;
  atomSignature: (a: Atom) => string;
  signature: (p: Prepared) => string;
  activationPlan: () => { addCompound: (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly) => number | null; removeCompound(id: number): void; compounds: () => { attached: number[]; }; contain(sides: readonly number[], shell: ActivationSpec, cargo: readonly ActivationSpec[], cavity: Cavity): boolean; setSupportNetworks(input: readonly SupportNetwork[]): boolean; commit(): { retained: number; removed: number; created: number; }; };
  activateMatter: (build: (plan: Omit<ReturnType<() => { addCompound: (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly) => number | null; removeCompound(id: number): void; compounds: () => { attached: number[]; }; contain(sides: readonly number[], shell: ActivationSpec, cargo: readonly ActivationSpec[], cavity: Cavity): boolean; setSupportNetworks(input: readonly SupportNetwork[]): boolean; commit(): { retained: number; removed: number; created: number; }; }>, "commit">) => void) => { retained: number; removed: number; created: number; };
  regroupAttached: (c: Compound, runs: number[][], keep: number) => number[];
  loosen: (c: Compound, batch?: number) => boolean;
  settleRuns: (c: Compound, runs: number[][], keep: number, batch?: number) => number[];
  takeAtoms: (keys: readonly string[], g?: FractureGate) => boolean;
  takeAtom: (key: string, g?: FractureGate) => boolean;
  atomBox: (c: Compound, a: Atom) => Box2;
  onBox: (box: Box2, p: { x: number; y: number; }) => { x: number; y: number; };
  rayBox: (a: { x: number; y: number; }, b: { x: number; y: number; }, box: Box2, grow: { x: number; y: number; }) => { t: number; nx: number; ny: number; } | null;
  impulseOf: (r: StrikeRecord, at: { x: number; y: number; }, n: { nx: number; ny: number; }, invTarget: number, vt: { x: number; y: number; }) => { x: number; y: number; } | null;
  bodyAt: (body: Body, at: { x: number; y: number; }, n: { nx: number; ny: number; }) => { inv: number; v: { x: number; y: number; }; };
  capSpeed: (body: Body) => void;
  loadPath: (c: Compound, k: number, r: StrikeRecord, at: { x: number; y: number; }, n: { nx: number; ny: number; }, blow: { x: number; y: number; }) => { loose: number | null; taken: number; };
  hitProp: (id: number, at: { x: number; y: number; }, n: ContactNormal, r: StrikeRecord, react: (j: { x: number; y: number; }) => void) => StrikeResult;
  strikeNow: (r: StrikeRecord, mode?: "manual" | "sensor") => StrikeResult;
  strike: (r: StrikeRecord, g?: FractureGate) => StrikeResult;
  sensorMeets: Set<number>;
  pieceContact: (contact: Contact) => boolean;
  strikeWithProps: () => void;
  /** Impulses on loose compounds this step, for their fracture (L3); `impact`: a contact closing at hitSpeedMin or more, or a strike. */
  contactLoads: Map<number, { x: number; y: number; jx: number; jy: number; impact?: boolean; weight?: boolean }[]>;
  /** Each contact on a loose compound that began this step: how fast it was closing as it began, px/s. */
  closingAt: Map<Contact, number>;
  /**
   * Steady contacts on loose compounds this step (P3 B2, architect on #327), by compound, then by
   * the body pressing: their summed impulse and each contact's span (centre and width, px). The
   * solver shares a resting body's push between its fixtures arbitrarily; L3's bending check
   * spreads it over the spans by width instead.
   */
  steadyLoads: Map<number, Map<Body, { jx: number; jy: number; spans: { x: number; y: number; w: number }[] }>>;
  /**
   * Fixture pairs on loose compounds whose contact ended lately (P3 B2, architect on #327): the
   * last step they were seen more than impactGapPx apart, and until which step they're watched.
   */
  gapWatch: Map<string, { a: Fixture; b: Fixture; endedAt: number; apartAt: number | null }>;
  fixtureIds: WeakMap<Fixture, number>;
  /** Measures the watched pairs' gaps after a step and forgets the old ones. */
  watchGaps: () => void;
  /** Whether a contact beginning now had a real gap before it (impactGapPx). */
  hadGap: (a: Fixture, b: Fixture) => boolean;
  /** Loose compounds hanging from the page (B2), by compound id. */
  hinges: Map<number, Hinge>;
  /** A compound coming off the page with a pending hinge hangs from it (hinges.ts). */
  hang: (c: Compound) => void;
  /** A hanging compound's hinge, taken off before it splits (hinges.ts). */
  unpin: (id: number) => Hinge | undefined;
  /** Off its hinge, with the cut: in his hand or put somewhere (hinges.ts). */
  unhook: (id: number) => void;
  /** Put somewhere: off its hinge unless its pivot stays where it is (hinges.ts). */
  unhookIfMoved: (id: number, x: number, y: number, angle: number) => void;
  /** ...and put back on the part that holds its atom, at the same pivot. */
  repin: (h: Hinge, parts: readonly Compound[]) => void;
  /** After the solve: each hinge over its strength, or its word taken, lets go (hinges.ts). */
  checkHinges: () => void;
  /** Before the step: a turn that would pass a hinge's stop is slowed to arrive at it (hinges.ts). */
  stopHinges: () => void;
  splitLoose: (c: Compound, parts: readonly number[][]) => void;
  fractureLoose: () => void;
  atomsOf: (id: number) => AtomState[];
  addProp: (p: NewProp) => number | null;
  get: (id: number) => Prop;
  fixtureBody: (id: number) => boolean;
  fixtureAt: (id: number, x: number, y: number, slack?: number) => boolean | null;
  carry: (id: number, x: number, y: number, angle?: number) => void;
  /** `facing` (his facing side, 1 right, -1 left) orders the search for room in his hand (ruling 3); by default, the throw's side. */
  throwProp: (id: number, vx: number, vy: number, facing?: 1 | -1) => boolean;
  mayRelease: (id: number, vx: number, vy: number, facing?: 1 | -1) => boolean;
  releaseSpot: (prop: Prop, vx: number, vy: number, facing?: 1 | -1) => { x: number; y: number } | null;
  placeProp: (id: number, x: number, y: number, angle?: number) => void;
  removeProp: (id: number) => void;
  reattach: (id: number) => boolean;
  setLevel: (next: Level) => void;
  step: (g?: FractureGate) => void;
  halfBounds: (w: number, h: number, angle: number) => { hw: number; hh: number; };
  upperEdge: (x: number, y: number, w: number, h: number, angle: number) => (readonly [number, number])[];
  surfaces: () => PropSurface[];
  /** Jay's load for the next step only (ADR-029, decision 5). */
  jayLoad: JayLoad | null;
  /** The weight he put on a prop last step: the same weight doesn't wake a prop that fell asleep under it. */
  jayLoadBorne: JayLoad | null;
  bear: (load: JayLoad | null) => void;
  applyJayLoad: () => void;
  /** Steps in a row each attached atom has been loaded over its load capacity (the ruling on T2). */
  overload: Map<string, number>;
  bearOnPage: () => void;
  jay: Body | null;
  /** The lab's glove (G2), when the build passed it in: its target for this step. */
  gloveStep?: () => void;
  /** ADR-030 (dormancy.ts): off (null) until the host sets the options. */
  dormancy: DormancyOptions | null;
  initDormancy: () => void;
  dormant: Map<number, DormantIsland>;
  /** The step each prop last fell asleep at (gone while it's awake). */
  sleepSince: Map<number, number>;
  /** The live zone, page px: an island inside it (plus the wake margin) stays awake unless bodies are under pressure. */
  activeRegion: { x: number; y: number; w: number; h: number } | null;
  bodyPressure: boolean;
  wakeIsland: (id: number) => number[];
  wakeNear: () => void;
  wakeIn: (box: { x: number; y: number; w: number; h: number }) => number[];
  restIslands: () => void;
  dormantAtoms: () => number;
  /** Islands whose wake waits for room under the body cap, held as static ground (triage ruling 1). */
  wakeDeferred: () => number;
  /** Dormant matter, which still owns its source (I1). */
  dormantMatter: () => PropMatter[][];
  dormantProps: () => { prop: Omit<Prop, "body">; pose: Pose }[];
  /** A block's Back pocket, made if it isn't there. */
  pocketFor: (blockId: number) => Body;
  dormantReclaimOrder: () => number[];
  dropDormant: (id: number) => number[];
  dormantInfo: () => DormantInfo[];
  dormantCompound: (id: number) => { compound: Compound; pose: Pose } | undefined;
  dormantCompounds: () => { compound: Compound; pose: Pose }[];
  /** ADR-030 (amended 2026-12-29): a dormant hanging word's hinge, from its island's record, as `hinges` holds an awake one's (no joint). */
  dormantHinge: (id: number) => Omit<Hinge, "joint" | "anchor"> | undefined;
  /** Waking (dormancy.ts): its hinge re-made from the record, at its pivot, angle0, stops and strength (hinges.ts). */
  rehang: (c: Compound, h: Omit<Hinge, "joint" | "anchor">) => void;
  dormantProp: (id: number) => { prop: Omit<Prop, "body">; pose: Pose } | undefined;
  dormantBounds: (c: Compound) => { x: number; y: number; w: number; h: number };
  dormantState: (id: number) => PropState | null;
  awaken: (id: number) => boolean;
  forgetDormant: (id: number) => boolean;
  jayMatter: JayMatter | null;
  setJayMatter: (next: JayMatter) => void;
  /** The fields the solver's gravity doesn't cover (P2 A5). */
  extraFields: ForceField[];
  setFields: (fields: readonly ForceField[]) => boolean;
  fieldAt: (x: number, y: number) => Accel | null;
  applyFields: () => void;
  jaySize: { w: number; h: number } | null;
  jayVelocity: { x: number; y: number };
  jayImpulses: Map<Contact, number>;
  /** His contacts whose push was off this step because the row is held by stone (ruling 4). */
  jayBlocked: Set<Contact>;
  setJay: (b: JayBody | null) => void;
  isJayContact: (c: Contact) => boolean;
  /** The kick's boot (ADR-031, ruling 3): a kinematic body in Play for the strike's steps only. */
  boot: Body | null;
  bootPose: BootPose | null;
  setKick: (w: Wizard, melee: Melee) => void;
  isBootContact: (c: Contact) => boolean;
  /** The boot's contact before it is solved: off where the stone behind the body would have to give (P2 exit 2). */
  bootPreSolve: (c: Contact) => void;
  /** The body already touches stone ahead of this push (unit vector): the boot can't move it through (P2 exit 2). */
  heldByStone: (body: Body, push: { x: number; y: number }) => boolean;
  /**
   * The row a push reaches from `start` along `d` (unit), at `speed` px/s, is held by stone
   * (triage ruling 4): one of its bodies would reach a Level solid or the page's edge within the
   * step. Jay's push and the kick's boot both use it (energy seed 5, the architect on #305).
   */
  rowHeldByStone: (start: Prop, d: { x: number; y: number }, speed: number) => boolean;
  /** After a step: a prop whose centre went through the page's sides or bottom, or into a solid, is put back where it started the step (P2 exit 2). */
  keepOutOfStone: (prop: Prop) => void;
  crossPlaneContacts: () => string[];
  jayPreSolve: (c: Contact) => void;
  jayContacts: () => JayContact[];
  // Planes (ADR-031, `planes.ts`).
  setPlane: (prop: Prop, plane: Plane) => void;
  clearInPlay: (prop: Prop) => boolean;
  insideJay: (prop: Prop) => boolean;
  letGo: (prop: Prop) => void;
  looseInJay: (prop: Prop) => void;
  settlePlanes: () => void;
  planeViolations: () => string[];
  /** Back's ground (ADR-031, decision 7): each block's pocket behind the page, made when matter first falls into it. */
  pockets: Map<number, Body>;
  fallThrough: (prop: Prop) => void;
  planeOfCompound: (c: Compound) => Plane;
  cargoOf: (shell: Prop) => Prop[];
  state: (prop: Prop) => PropState;
  supports: () => [number, number][];
  bounds: (id: number) => { x: number; y: number; w: number; h: number; };
  bodiesIn: (box: { x: number; y: number; w: number; h: number }) => number[];
};

/** The host's own operations (used by every module). */
export const installHost = (host: Host, opts: PhysicsOptions): void => {
  host.note = (marker: `ww-preview-sim-${string}`): void => { host.previewRan.add(marker); };
  /** One fixed step of 1/60 s. */
  host.step = (g?: FractureGate): void => {
    host.open(g);
    host.stepCount++;
    host.wakeNear(); // ADR-030: before the statics, so a woken island has its floor this step
    host.syncStatics();
    // A carried prop has to stop where it was taken to: its velocity holds for one step only.
    for (const prop of host.props.values()) {
      const c = prop.body.getPosition();
      host.posesAtStepStart.set(prop.id, { now: { x: px(c.x), y: px(c.y), angle: prop.body.getAngle() }, prev: host.posesAtStepStart.get(prop.id)?.now });
      const v = prop.body.getLinearVelocity();
      const center = prop.body.getWorldCenter();
      host.velocityAtStepStart.set(prop.id, { x: px(v.x), y: px(v.y), omega: prop.body.getAngularVelocity(),
        cx: px(center.x), cy: px(center.y) });
    }
    host.jayImpulses.clear();
    host.jayBlocked.clear();
    host.applyFields(); // forces for this step: Planck clears them after
    host.applyJayLoad();
    host.gloveStep?.();
    host.bearOnPage();
    host.jayLoad = null;
    host.stopHinges();
    host.world.step(FIXED_DT, VELOCITY_ITERATIONS, POSITION_ITERATIONS);
    host.watchGaps();
    host.checkHinges();
    host.settlePlanes();
    host.strikeWithProps();
    host.fractureLoose();
    // Limit physical angular velocity, not just the drawn angle. The same
    // contact pose is used for collisions and rendering; other props are unchanged.
    const spinCap = opts.pieces?.maxSpinRadS;
    if (spinCap !== undefined && Number.isFinite(spinCap) && spinCap > 0) {
      for (const c of host.compounds.values()) if (c.loose) {
        const spin = c.body.getAngularVelocity();
        if (Math.abs(spin) > spinCap) c.body.setAngularVelocity(Math.sign(spin) * spinCap);
      }
    }
    for (const prop of host.props.values()) {
      if (prop.mode !== "carried" && prop.body.isAwake()) { host.catchOnLine(prop); host.keepOutOfStone(prop); }
    }
    for (const prop of host.props.values()) {
      if (prop.mode === "carried") { prop.body.setLinearVelocity({ x: 0, y: 0 }); prop.body.setAngularVelocity(0); }
      else prop.mode = prop.body.isAwake() ? "flying" : "resting"; // a resting prop another one knocks flies again
    }
    host.restIslands();
  };
};

/** The host's state and listeners, in their original order, once every module has installed its operations. */
export const initHost = (host: Host, opts: PhysicsOptions): void => {
  host.physics = opts.physics;
  host.rng = opts.rng;
  host.hinges = new Map();
  host.level = opts.level;
  host.jayLoad = null;
  host.jayLoadBorne = null;
  host.jay = null;
  host.jaySize = null;
  host.boot = null;
  host.bootPose = null;
  host.jayVelocity = { x: 0, y: 0 };
  host.jayImpulses = new Map<Contact, number>();
  host.jayBlocked = new Set<Contact>();
  host.world = new World({ gravity: { x: 0, y: m(opts.gravityPx) }, allowSleep: true });
  host.extraFields = [];
  if (opts.fields && !host.setFields(opts.fields)) throw new Error("physics: invalid force fields");
  host.speedCapPx = Math.min(host.physics.throwSpeedMax, SPEED_CAP_EM_S * host.level.contentEmPx);
  host.props = new Map<number, Prop>();
  host.nextId = 1;
  // Preview paths that ran, by marker: string literals inside each PREVIEW path, so a p1
  // build that still carries one fails the release-marker gate (tools/gates/physics-preview.ts).
  host.previewRan = new Set<string>();
  host.walls = host.makeWalls();
  /** Static bodies by "platform:id" / "solid:id". */
  host.statics = new Map<string, Body>();
  host.pockets = new Map<number, Body>();
  host.platformSpans = new Map<string, [number, number][]>();
  host.staticsWanted = 0;
  host.holesSeen = host.level.holesVersion();
  // One-way platforms: whether a contact counts is decided once, when it begins, from
  // where the prop is then: on top of the line (its bottom, over the line's span, at
  // or above it within the tolerance) or not. The decision holds until the contact
  // ends (Box2D's one-way pattern). Deciding again at every step let a prop that came
  // on top lose the line mid-contact: one tipping at a line's end, its corner hanging
  // past the end and below the line, or one whose corner met the line's end from the
  // side and sank 2.5 px into it the next step (slice 3f).
  host.onTop = new Map<Contact, boolean>();
  /** Each prop's pose when the current step began, and when the one before began. */
  host.posesAtStepStart = new Map<number, { now: Pose; prev: Pose | undefined }>();
  /** Each prop's velocity when the current step began, px/s (a strike's velocity at contact, L4). */
  host.velocityAtStepStart = new Map<number, { x: number; y: number; omega: number; cx: number; cy: number }>();
  host.hits = [];
  host.stepCount = 0;
  /** Each prop's last hit: what it hit and at which step. */
  host.lastHit = new Map<number, { key: string; step: number }>();
  host.initDormancy();
  host.world.on("begin-contact", (contact: Contact) => {
    if (host.isJayContact(contact) || host.isBootContact(contact)) return; // his contacts are his report's (ADR-029)
    if (host.pieceContact(contact)) return;
    const top = host.propOnTop(contact);
    if (top !== null) host.onTop.set(contact, top);
    host.hitOf(contact, top);
  });
  host.world.on("end-contact", (contact: Contact) => {
    host.onTop.delete(contact);
  });
  host.world.on("pre-solve", (contact: Contact) => {
    if (host.isJayContact(contact)) return host.jayPreSolve(contact);
    if (host.isBootContact(contact)) return host.bootPreSolve(contact); // the boot meets loose matter as a body (ADR-031, ruling 3)
    let top = host.onTop.get(contact);
    if (top === undefined) {
      const now = host.propOnTop(contact);
      if (now === null) return;
      top = now;
      host.onTop.set(contact, top);
    }
    if (!top) contact.setEnabled(false);
  });
  host.compounds = new Map<number, Compound>();
  // Replaced as a whole by the live-zone admission pass. A missing ID is
  // unknown, never evidence of a destroyed support; null is explicit absence.
  host.supportOf = new Map<number, SupportNetwork>();
  host.containmentOf = new Map<number, MatterContainment>();
  host.pieceEvents = [];
  /** This call's gate, and what's left of its budget (spent as compounds come off and split). */
  host.gate = OPEN_GATE;
  host.budgetLeft = { bodies: Infinity, atoms: Infinity, rects: Infinity };
  host.capacityDemand = null;
  host.refusedForRoom = false;
  host.reservedRectGroups = new Set<string>();
  // Props meeting attached words (sensors): noted in the solver's callback, struck after the step (L4, L5).
  host.sensorMeets = new Set<number>();
  // Contact impulses on loose compounds, for their fracture (L3).
  host.contactLoads = new Map<number, { x: number; y: number; jx: number; jy: number; impact?: boolean; weight?: boolean }[]>();
  host.closingAt = new Map<Contact, number>();
  host.steadyLoads = new Map();
  host.gapWatch = new Map();
  host.fixtureIds = new WeakMap();
  let nextFixtureId = 1;
  const fid = (f: Fixture) => { let id = host.fixtureIds.get(f); if (id === undefined) { id = nextFixtureId++; host.fixtureIds.set(f, id); } return id; };
  const pairKey = (a: Fixture, b: Fixture) => { const x = fid(a), y = fid(b); return x < y ? `${x}:${y}` : `${y}:${x}`; };
  const onLoose = (f: Fixture) => {
    const d = f.getUserData() as PropData | null;
    const c = d !== null && "prop" in d ? host.compounds.get(d.prop) : undefined;
    return c?.loose === true && c.atoms.length > 1;
  };
  const distance = (a: Fixture, b: Fixture): number => {
    const input = new DistanceInput();
    input.proxyA.set(a.getShape(), 0);
    input.proxyB.set(b.getShape(), 0);
    input.transformA.set(a.getBody().getTransform());
    input.transformB.set(b.getBody().getTransform());
    input.useRadii = true;
    const output = new DistanceOutput();
    Distance(output, new SimplexCache(), input);
    return px(output.distance);
  };
  host.world.on("end-contact", (contact: Contact) => {
    const a = contact.getFixtureA(), b = contact.getFixtureB();
    if (host.physics.impactGapPx === undefined || host.compounds.size === 0 || !(onLoose(a) || onLoose(b))) return;
    host.gapWatch.set(pairKey(a, b), { a, b, endedAt: host.stepCount, apartAt: null });
  });
  host.watchGaps = () => {
    const keep = host.physics.impactGapSteps ?? 0;
    for (const [k, w] of host.gapWatch) {
      if (host.stepCount - w.endedAt > keep && (w.apartAt === null || host.stepCount - w.apartAt > keep)) { host.gapWatch.delete(k); continue; }
      // A body destroyed since (a split, a retirement) ends the watch.
      const ba = w.a.getBody() as Body | null, bb = w.b.getBody() as Body | null;
      if (!ba || !bb || !ba.getWorld() || !bb.getWorld() || !ba.isActive() || !bb.isActive()) { host.gapWatch.delete(k); continue; }
      if (w.apartAt !== host.stepCount && distance(w.a, w.b) > (host.physics.impactGapPx ?? 0)) w.apartAt = host.stepCount;
    }
  };
  // No recent touch: they came from apart. A touch that ended lately: only if a gap opened since.
  host.hadGap = (a, b) => {
    if (host.physics.impactGapPx === undefined) return true;
    const w = host.gapWatch.get(pairKey(a, b));
    if (!w) return true;
    host.gapWatch.delete(pairKey(a, b));
    return w.apartAt !== null && host.stepCount - w.apartAt <= (host.physics.impactGapSteps ?? 0);
  };
  // An impact (L3, P3 B2), not a steady load: how fast a contact on a loose compound closes as it
  // begins, at the start of the step (begin-contact runs before the step's forces are integrated;
  // pre-solve's velocities already carry them, so a steady weight would read as an impact).
  host.world.on("begin-contact", (contact: Contact) => {
    if (host.compounds.size === 0 || contact.getManifold().pointCount === 0) return;
    const loose = [contact.getFixtureA(), contact.getFixtureB()].some((f) => {
      const d = f.getUserData() as PropData | null;
      const c = d !== null && "prop" in d ? host.compounds.get(d.prop) : undefined;
      return c?.loose === true && c.atoms.length > 1;
    });
    if (!loose) return;
    const wm = contact.getWorldManifold(null);
    if (!wm) return;
    const a = contact.getFixtureA().getBody(), b = contact.getFixtureB().getBody();
    let closing = 0;
    for (let i = 0; i < contact.getManifold().pointCount; i++) {
      const pt = wm.points[i];
      if (!pt) continue;
      const va = a.getLinearVelocityFromWorldPoint(pt), vb = b.getLinearVelocityFromWorldPoint(pt);
      // The normal points from A to B: they close when A moves along it faster than B.
      closing = Math.max(closing, px((va.x - vb.x) * wm.normal.x + (va.y - vb.y) * wm.normal.y));
    }
    // A real gap before it (impactGapPx), or it's a steady contact, whatever the solver's rebound.
    host.closingAt.set(contact, host.hadGap(contact.getFixtureA(), contact.getFixtureB()) ? closing : 0);
  });
  host.world.on("post-solve", (contact: Contact, impulse) => {
    if (host.compounds.size === 0) return;
    const fa = contact.getFixtureA();
    const fb = contact.getFixtureB();
    const wm = contact.getWorldManifold(null);
    if (!wm) return;
    const count = contact.getManifold().pointCount;
    ([[fa, -1], [fb, 1]] as const).forEach(([f, sign]) => {
      const d = f.getUserData() as PropData | null;
      if (d === null || !("prop" in d)) return;
      const c = host.compounds.get(d.prop);
      if (!c || !c.loose || c.atoms.length < 2) return;
      const list = host.contactLoads.get(c.id) ?? [];
      const impact = (host.closingAt.get(contact) ?? 0) >= host.physics.hitSpeedMin;
      if (!impact) {
        // A steady load: summed here, spread over the touching spans in the fracture (L3).
        let jx = 0, jy = 0, sx = 0, sy = 0, n = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let i = 0; i < count; i++) {
          const jn = impulse.normalImpulses[i] ?? 0;
          const pt = wm.points[i];
          if (!pt) continue;
          const jt = c.atoms.some((a) => a.material.axialSpeed !== undefined) ? (impulse.tangentImpulses[i] ?? 0) : 0;
          if (jn > 0) { jx += px(sign * (wm.normal.x * jn + wm.normal.y * jt)); jy += px(sign * (wm.normal.y * jn - wm.normal.x * jt)); }
          const x = px(pt.x), y = px(pt.y);
          sx += x; sy += y; n++;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        if (n === 0) return;
        const other = (sign < 0 ? fb : fa).getBody();
        const byBody = host.steadyLoads.get(c.id) ?? new Map();
        const g = byBody.get(other) ?? { jx: 0, jy: 0, spans: [] };
        g.jx += jx; g.jy += jy;
        // A point contact (one manifold point) is a pixel wide.
        g.spans.push({ x: sx / n, y: sy / n, w: Math.max(1, Math.hypot(x1 - x0, y1 - y0)) });
        byBody.set(other, g);
        host.steadyLoads.set(c.id, byBody);
        host.contactLoads.set(c.id, list);
        return;
      }
      for (let i = 0; i < count; i++) {
        const jn = impulse.normalImpulses[i] ?? 0;
        const pt = wm.points[i];
        if (!pt || !(jn > 0)) continue;
        // The normal points from A to B: B is pushed along it, A against it.
        // The solver's tangent is (normal.y, -normal.x). Include friction
        // for P2's axial load; P1 keeps its original normal-only behavior.
        const jt = c.atoms.some((a) => a.material.axialSpeed !== undefined) ? (impulse.tangentImpulses[i] ?? 0) : 0;
        list.push({ x: px(pt.x), y: px(pt.y), jx: px(sign * (wm.normal.x * jn + wm.normal.y * jt)), jy: px(sign * (wm.normal.y * jn - wm.normal.x * jt)), impact: true });
      }
      host.contactLoads.set(c.id, list);
    });
  });
  // His contacts' normal impulses this step, for his report (ADR-029, decision 4).
  host.world.on("post-solve", (contact: Contact, impulse) => {
    if (!host.isJayContact(contact)) return;
    let j = host.jayImpulses.get(contact) ?? 0;
    for (let i = 0; i < contact.getManifold().pointCount; i++) j += impulse.normalImpulses[i] ?? 0;
    host.jayImpulses.set(contact, j);
  });
};
