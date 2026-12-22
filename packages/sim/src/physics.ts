// Prop physics: the Planck.js wrapper (extension doc, Section 5.8). Planck stays
// behind this file; the rest of the engine sees props as plain records.
//
// - 32 px = 1 m. World coordinates are document px with y down; Planck gets
//   metres, y down, gravity +y.
// - A fixed 60 Hz step: `step()` advances exactly FIXED_DT. The caller's loop
//   decides how many steps a frame runs (loop.ts).
// - Static bodies come from the Level, only near props (≤ maxStaticBodies, in id
//   order, rebuilt every step): line and block-top platforms are one-way edges
//   (a prop lands on them from above and passes through from below, decided in
//   `pre-solve`); solids are boxes. The page's sides and bottom are walls.
// - Carried props are kinematic; thrown props are dynamic bullets (continuous
//   collision detection). Sleeping is on. At most maxDynamicProps props.
// - Deterministic: no clocks, no Math.random. The only randomness, a throw's spin,
//   comes from the seeded generator passed in, and bodies are created and stepped
//   in a fixed order, so the same inputs give the same states on the same runtime.
//   (Planck times each step with Date.now for its own profile; nothing reads it,
//   and it never reaches the simulation.)
import { AABB, Box, Edge, World, type Body, type Contact, type Fixture } from "planck";
import type { PiecePhysics, PropKind, PropPhysics } from "@webwiz/content";
import { SPEED_CAP_EM_S } from "@webwiz/protocol";
import { closingSpeed, contactImpulse, impactPolicy, type ContactNormal } from "./contact.js";
import type { Level } from "./level.js";
import { FIXED_DT, type PropSurface } from "./world.js";

import { validContainment, type Cavity, type MatterContainment } from "./containment.js";
import { planSupportLoss, validSupportNetwork, type SupportNetwork } from "./support.js";
import { PX_PER_M, attachmentStrength, bondMass, cohesionStrength, bondAxialSpeed, defaultMatterMaterial, matterMass, progressiveMatter, shatterThreshold, validMatterAssembly, validMatterMaterial, type MatterAssembly, type MatterMaterial } from "./matter.js";
import { resolveBonds, componentsOf, bondsWithin, planGraphImpact, worstGraphBond, type GraphAtom, type ResolvedBond } from "./matter-graph.js";
import { sourceOverlap, validSourceSpan, type MatterSourceSpan } from "./matter-source.js";
export { PX_PER_M } from "./matter.js";
/** A contact counts as holding a body up when its normal points this close to straight up (cos of about 45°). */
const SUPPORT_NORMAL = 0.7;
/**
 * The physics preset, fixed at build time (apps/extension/wxt.config.ts, Vite `define`):
 * false in p1 builds, so the bundler drops every path guarded by PREVIEW. Undefined (sim's
 * own tests, the tools) means preview, so every path stays under test. A compile-time
 * constant, not a clock or randomness (CLAUDE.md rule 3). p1 never reaches these paths: its
 * matter is always progressive, with no authored bonds, shells, cargo or support networks.
 */
declare const __PHYSICS_PREVIEW__: boolean | undefined;
const PREVIEW = typeof __PHYSICS_PREVIEW__ === "undefined" || __PHYSICS_PREVIEW__;
const VELOCITY_ITERATIONS = 8;
const POSITION_ITERATIONS = 3;
/** How far, in px, a prop's bottom may sit below a platform and still land on it (Planck's contact slop is ~0.3 px). */
const ONE_WAY_TOLERANCE_PX = 2;

const m = (px: number) => px / PX_PER_M;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const px = (metres: number) => metres * PX_PER_M;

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
  sleeping: boolean;
};

/** A prop meeting the page: a platform it landed on, or a solid; x, y on the platform or the solid's face. */
export type Hit = { prop: number; on: "platform" | "solid"; id: number; blockId: number; x: number; y: number; speed: number };
/** Hits waiting to be taken; the rest of a burst is dropped. */
export const MAX_HITS = 16;
/** A prop's contact with the same platform or solid again within this many steps (a tumbling landing) is the same hit. */
export const HIT_REPEAT_STEPS = 15;
/** A landing wizard gives a prop this share of his speed downward, at most PUSH_MAX_PX_S of it (a wobble, not a shove). */
const PUSH_SHARE = 0.1;
const PUSH_MAX_PX_S = 1000;

/** Optional source identity for an ordinary carried object. A transported
 * item may have a local key without owning any span on this document. */
export type PropMatter = Readonly<{ key: string; sourceSpan?: MatterSourceSpan }>;
export type NewProp = { kind: PropKind; x: number; y: number; w: number; h: number; matter?: PropMatter };

/** A word of a live run (docs/plans/physics.md, P1): its key, centre and size, document px. */
export type NewAtom = { key: string; x: number; y: number; w: number; h: number; material?: MatterMaterial; sourceSolid?: number; sourceSpan?: MatterSourceSpan };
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
  | { kind: "split"; from: number; id: number; atoms: string[] };
/**
 * A strike (L4, L5): a striker moving from `from` to `to` (document px), its velocity
 * at contact (px/s, before any cap) and its mass (kg). `half` is the striker's half-size
 * (its bounds, px), which the path is grown by; `prop` is the striking prop, which
 * takes the reaction.
 */
export type StrikeRecord = {
  /** Exact moving support, selected by the controller before resolving a landing. */
  supportProp?: { id: number; fixture?: string; at: { x: number; y: number }; normal: ContactNormal };
  supportSolid?: number; from: { x: number; y: number }; to: { x: number; y: number }; v: { x: number; y: number }; mass: number; half?: { x: number; y: number }; prop?: number; /** A support excluded from a forward kick, not the striker. */ ignoreProp?: number };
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
const GROUP_PROP = 0x0002;
const GROUP_PIECE = 0x0004;
const MASK_ALL = 0xffff;
// Hand motion is kinematic, not a force-limited physical shove. Ordinary
// carried objects must not transmit that motion to the loose debris pile.
const MASK_CARRIED = 0;

type Geometry = { kind: "platform" | "solid" | "wall"; id: number; /** A platform piece's span (holes cut platforms, ADR-023). */ x0?: number; x1?: number };
type PropData = { prop: number; fixtureAtom?: string };
type AtomData = { piece: number; atom: string };

export type PhysicsOptions = {
  level: Level;
  physics: PropPhysics;
  /** Gravity, px/s² (the wizard's, so props and wizard fall alike). */
  gravityPx: number;
  /** The seeded generator (CLAUDE.md rule 3). */
  rng: () => number;
  /** Live pieces' tuning (P1); without it, addCompound refuses. */
  pieces?: PiecePhysics;
};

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
const OPEN_GATE: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };

export const createPhysics = (opts: PhysicsOptions) => {
  const { physics, rng } = opts;
  let level = opts.level;
  const world = new World({ gravity: { x: 0, y: m(opts.gravityPx) }, allowSleep: true });
  const speedCapPx = Math.min(physics.throwSpeedMax, SPEED_CAP_EM_S * level.contentEmPx);

  type Prop = { id: number; kind: PropKind; w: number; h: number; body: Body; mode: PropMode; matter?: PropMatter };
  const props = new Map<number, Prop>();
  let nextId = 1;
  // Preview paths that ran, by marker: string literals inside each PREVIEW path, so a p1
  // build that still carries one fails the release-marker gate (tools/gates/physics-preview.ts).
  const previewRan = new Set<string>();
  const note = (marker: `ww-preview-sim-${string}`): void => { previewRan.add(marker); };

  // The page's sides and bottom: always there, not counted against the cap.
  const makeWalls = () => {
    const body = world.createBody({ type: "static" });
    const W = m(level.width);
    const H = m(level.height);
    const wall = (id: number, a: { x: number; y: number }, b: { x: number; y: number }) =>
      body.createFixture(new Edge(a, b), { friction: physics.friction, userData: { kind: "wall", id } satisfies Geometry });
    wall(0, { x: 0, y: 0 }, { x: 0, y: H });
    wall(1, { x: W, y: 0 }, { x: W, y: H });
    wall(2, { x: 0, y: H }, { x: W, y: H });
    return body;
  };
  let walls = makeWalls();

  /** Static bodies by "platform:id" / "solid:id". */
  const statics = new Map<string, Body>();
  const platformSpans = new Map<string, [number, number][]>();
  let staticsWanted = 0;
  let holesSeen = level.holesVersion();

  const geometryOf = (f: Fixture) => f.getUserData() as Geometry | PropData | null;
  const isProp = (d: Geometry | PropData | null): d is PropData => d !== null && "prop" in d;

  // One-way platforms: whether a contact counts is decided once, when it begins, from
  // where the prop is then: on top of the line (its bottom, over the line's span, at
  // or above it within the tolerance) or not. The decision holds until the contact
  // ends (Box2D's one-way pattern). Deciding again at every step let a prop that came
  // on top lose the line mid-contact: one tipping at a line's end, its corner hanging
  // past the end and below the line, or one whose corner met the line's end from the
  // side and sank 2.5 px into it the next step (slice 3f).
  const onTop = new Map<Contact, boolean>();
  /** For a prop–platform contact, whether the prop is on top of the line now; null for any other contact. */
  const propOnTop = (contact: Contact): boolean | null => {
    const a = geometryOf(contact.getFixtureA());
    const b = geometryOf(contact.getFixtureB());
    const [geo, propFixture] = isProp(a) ? [b, contact.getFixtureA()] : [a, contact.getFixtureB()];
    if (geo === null || isProp(geo) || geo.kind !== "platform") return null;
    const platform = level.platforms[geo.id];
    if (!platform) return null;
    const prop = props.get((propFixture.getUserData() as PropData).prop);
    if (!prop) return null;
    // Position only (Box2D's one-way sample): a velocity test would flicker on the
    // solver's ±1e-15 at rest. Only the part of the prop over the line counts, taken
    // when the prop's box first overlapped the line's span during the last step. That
    // is where it is now, unless it came in from beside the line's end: Planck can
    // miss the time of impact when a fast prop's corner meets a line's end (its
    // manifold at the impact pose is empty), and the contact then begins with the
    // prop already a few px into the line (slice 3f). From beside the end, it's on
    // top if its bottom was above the line when it entered the span; one that reached
    // the line's height beside the end goes under, as a one-way line allows.
    const body = propFixture.getBody();
    const bodyNow: Pose = { x: px(body.getPosition().x), y: px(body.getPosition().y), angle: body.getAngle() };
    const key = (propFixture.getUserData() as PropData).fixtureAtom;
    const fixtureAtom = key === undefined ? undefined : compounds.get(prop.id)?.atoms.find((a) => a.key === key);
    const local = (pose: Pose): Pose => fixtureAtom ? {
      x: pose.x + fixtureAtom.lx * Math.cos(pose.angle) - fixtureAtom.ly * Math.sin(pose.angle),
      y: pose.y + fixtureAtom.lx * Math.sin(pose.angle) + fixtureAtom.ly * Math.cos(pose.angle), angle: pose.angle,
    } : pose;
    const w = fixtureAtom?.w ?? prop.w, h = fixtureAtom?.h ?? prop.h;
    const now = local(bodyNow);
    const poses = posesAtStepStart.get(prop.id);
    let fromBody = poses?.now;
    if (fromBody && fromBody.x === bodyNow.x && fromBody.y === bodyNow.y && fromBody.angle === bodyNow.angle) fromBody = poses?.prev; // begun before this step moved anything
    const from = fromBody ? local(fromBody) : undefined;
    const x0 = geo.x0 ?? platform.x0;
    const x1 = geo.x1 ?? platform.x1;
    const t = from ? entryTime(from, now, w, h, x0, x1) : 1;
    const at: Pose = from ? { x: lerp(from.x, now.x, t), y: lerp(from.y, now.y, t), angle: lerp(from.angle, now.angle, t) } : now;
    const bottom = lowestPointOverPx(at, w, h, x0, x1);
    return bottom === null || bottom <= platform.y + ONE_WAY_TOLERANCE_PX;
  };
  type Pose = { x: number; y: number; angle: number };
  /** Each prop's pose when the current step began, and when the one before began. */
  const posesAtStepStart = new Map<number, { now: Pose; prev: Pose | undefined }>();
  /** Each prop's velocity when the current step began, px/s (a strike's velocity at contact, L4). */
  const velocityAtStepStart = new Map<number, { x: number; y: number; omega: number; cx: number; cy: number }>();

  const hits: Hit[] = [];
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  let stepCount = 0;
  /** Each prop's last hit: what it hit and at which step. */
  const lastHit = new Map<number, { key: string; step: number }>();
  const pushHit = (hit: Hit) => {
    const key = `${hit.on}:${hit.id}`;
    const last = lastHit.get(hit.prop);
    if (last && last.key === key && stepCount - last.step <= HIT_REPEAT_STEPS) return;
    lastHit.set(hit.prop, { key, step: stepCount });
    if (hits.length < MAX_HITS) hits.push(hit);
  };
  /** A hit for a contact between a flying prop and a platform (on top) or a solid, if it closes fast enough. */
  const hitOf = (contact: Contact, top: boolean | null): void => {
    const a = geometryOf(contact.getFixtureA());
    const b = geometryOf(contact.getFixtureB());
    const [geo, propData] = isProp(a) ? [b, a] : isProp(b) ? [a, b] : [null, null];
    if (geo === null || propData === null || isProp(geo)) return;
    const prop = props.get(propData.prop);
    if (!prop || prop.mode === "carried") return;
    const c = prop.body.getPosition();
    const v = prop.body.getLinearVelocity();
    const cx = px(c.x);
    const cy = px(c.y);
    const incoming = velocityAtStepStart.get(prop.id);
    const speedAt = (x: number, y: number, n: ContactNormal) => {
      const now = prop.body.getLinearVelocityFromWorldPoint({ x: m(x), y: m(y) });
      const before = incoming ? { x: incoming.x - incoming.omega * (y - incoming.cy),
        y: incoming.y + incoming.omega * (x - incoming.cx) } : { x: px(v.x), y: px(v.y) };
      const zero = { x: 0, y: 0 };
      return Math.max(closingSpeed(before, zero, n), closingSpeed({ x: px(now.x), y: px(now.y) }, zero, n));
    };
    if (geo.kind === "platform") {
      const p = level.platforms[geo.id];
      if (!p || top !== true) return;
      const x = clamp(cx, geo.x0 ?? p.x0, geo.x1 ?? p.x1);
      const speed = speedAt(x, p.y, { nx: 0, ny: -1 });
      if (speed < physics.hitSpeedMin) return;
      pushHit({ prop: prop.id, on: "platform", id: p.id, blockId: p.blockId, x, y: p.y, speed });
    } else if (geo.kind === "solid") {
      const s = level.solids[geo.id];
      if (!s) return;
      // The nearest point of the solid's box, and the speed along the line to it.
      const x = clamp(cx, s.x, s.x + s.w);
      const y = clamp(cy, s.y, s.y + s.h);
      const d = Math.hypot(x - cx, y - cy);
      const wm = contact.getWorldManifold(null);
      // The manifold normal points from A to B; orient it toward the striker.
      const sign = isProp(a) ? -1 : 1;
      const n = d > 0 ? { nx: (cx - x) / d, ny: (cy - y) / d }
        : wm ? { nx: sign * wm.normal.x, ny: sign * wm.normal.y } : { nx: 0, ny: -1 };
      const speed = speedAt(x, y, n);
      if (speed < physics.hitSpeedMin) return;
      pushHit({ prop: prop.id, on: "solid", id: s.id, blockId: s.blockId, x, y, speed });
    }
  };

  world.on("begin-contact", (contact: Contact) => {
    if (pieceContact(contact)) return;
    const top = propOnTop(contact);
    if (top !== null) onTop.set(contact, top);
    hitOf(contact, top);
  });
  world.on("end-contact", (contact: Contact) => {
    onTop.delete(contact);
  });
  world.on("pre-solve", (contact: Contact) => {
    let top = onTop.get(contact);
    if (top === undefined) {
      const now = propOnTop(contact);
      if (now === null) return;
      top = now;
      onTop.set(contact, top);
    }
    if (!top) contact.setEnabled(false);
  });

  const halfWidth = (angle: number, w: number, h: number) => (Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * h) / 2;

  /** The first moment in [0, 1] of the move from `a` to `b` when the box overlaps x0..x1 (1 if never). */
  const entryTime = (a: Pose, b: Pose, w: number, h: number, x0: number, x1: number): number => {
    const ha = halfWidth(a.angle, w, h);
    const hb = halfWidth(b.angle, w, h);
    const right = (t: number) => lerp(a.x + ha, b.x + hb, t);
    const left = (t: number) => lerp(a.x - ha, b.x - hb, t);
    if (right(0) >= x0 && left(0) <= x1) return 0;
    // Coming from the left, the right side reaches x0; from the right, the left side reaches x1.
    const [f0, f1, edge] = right(0) < x0 ? [right(0), right(1), x0] : [left(0), left(1), x1];
    return f1 === f0 ? 1 : Math.min(1, Math.max(0, (edge - f0) / (f1 - f0)));
  };

  /** The prop's lowest point, px, among the parts of it between x0 and x1; null if none. */
  const lowestPointOverPx = (pose: Pose, w: number, h: number, x0: number, x1: number): number | null => {
    const cos = Math.cos(pose.angle);
    const sin = Math.sin(pose.angle);
    const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([u, v]) => [pose.x + u! * cos - v! * sin, pose.y + u! * sin + v! * cos] as const);
    let lowest: number | null = null;
    const consider = (y: number) => {
      if (lowest === null || y > lowest) lowest = y;
    };
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i]!;
      const [bx, by] = corners[(i + 1) % 4]!;
      if (ax >= x0 && ax <= x1) consider(ay);
      // Where this side crosses the span's ends.
      for (const x of [x0, x1]) {
        if ((ax - x) * (bx - x) < 0) consider(ay + ((x - ax) / (bx - ax)) * (by - ay));
      }
    }
    return lowest;
  };

  const poseAt = (a: Pose, b: Pose, t: number): Pose => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), angle: lerp(a.angle, b.angle, t) });

  // One-way platforms, swept after each step (slice 3f). When a prop's lowest corner
  // passes through a line's end, Box2D clips the prop's bottom face to the line and
  // keeps under two points: the impact pose has no manifold, Planck skips the contact
  // for the rest of the step, and the contact begins only once the prop's centre is
  // below the line, where the two-sided edge pushes it down. So: a prop whose centre
  // went from above a line to below it this step, still over the line, and that was
  // on top of the line when it entered its span (the same test as the contact's), is
  // put back where its lowest point over the line reached the line, its fall stopped.
  // The time of impact Planck missed, found by our own sweep.
  const catchOnLine = (prop: Prop): void => {
    const from = posesAtStepStart.get(prop.id)?.now;
    if (!from) return;
    const c = prop.body.getPosition();
    const to: Pose = { x: px(c.x), y: px(c.y), angle: prop.body.getAngle() };
    const compound = compounds.get(prop.id);
    if (PREVIEW && compound?.assembly.geometry === "fixtures") {
      note("ww-preview-sim-fixtures");
      // Test each actual fixture's swept lower edge. A hollow object's centre
      // is not a collision surface. Use the earliest missed crossing for the
      // entire rigid body, preserving the cavity and relative fixture poses.
      let best: { t: number; correction: number; platform: number; x: number } | null = null;
      for (const a of compound.atoms) {
        const local = (p: Pose): Pose => ({ x:p.x+a.lx*Math.cos(p.angle)-a.ly*Math.sin(p.angle),
          y:p.y+a.lx*Math.sin(p.angle)+a.ly*Math.cos(p.angle), angle:p.angle });
        const start=local(from), end=local(to);
        if (end.y <= start.y) continue;
        const reach=Math.hypot(a.w,a.h);
        for (const p of level.platformsIn(Math.min(start.x,end.x)-reach,start.y-reach,Math.max(start.x,end.x)+reach,end.y+reach)) {
          if (start.y > p.y || end.y <= p.y) continue;
          for (const [x0,x1] of level.piecesOf(p)) {
            if (end.x < x0 || end.x > x1) continue;
            const t0=entryTime(start,end,a.w,a.h,x0,x1);
            const below=(t:number)=>(lowestPointOverPx(local(poseAt(from,to,t)),a.w,a.h,x0,x1) ?? -Infinity)-p.y;
            if (below(t0)>ONE_WAY_TOLERANCE_PX || below(1)<0) continue;
            let lo=t0, hi=1;
            if (below(lo)<0) for(let i=0;i<30;i++) {
              const mid=(lo+hi)/2;
              if(below(mid)<0) lo=mid; else hi=mid;
            }
            if (!best || lo<best.t) best={t:lo,correction:Math.max(0,below(lo)),platform:p.id,x:clamp(local(poseAt(from,to,lo)).x,x0,x1)};
          }
        }
      }
      if (best) {
        const at=poseAt(from,to,best.t);
        const p=level.platforms[best.platform]!;
        prop.body.setTransform({x:m(at.x),y:m(at.y-best.correction)},at.angle);
        const v=prop.body.getLinearVelocity();
        if(px(v.y)>=physics.hitSpeedMin) pushHit({prop:prop.id,on:"platform",id:p.id,blockId:p.blockId,x:best.x,y:p.y,speed:px(v.y)});
        prop.body.setLinearVelocity({x:v.x,y:Math.min(0,v.y)});
      }
      return;
    }
    if (to.y <= from.y) return; // rising: a one-way line lets it through
    const reach = Math.max(prop.w, prop.h);
    const crossed = level
      .platformsIn(Math.min(from.x, to.x) - reach, from.y - reach, Math.max(from.x, to.x) + reach, to.y + reach)
      .filter((p) => from.y <= p.y && to.y > p.y)
      .flatMap((p) => level.piecesOf(p).map(([x0, x1]) => ({ p, x0, x1 })))
      .filter(({ x0, x1 }) => to.x >= x0 && to.x <= x1)
      .sort((a, b) => a.p.y - b.p.y || a.p.id - b.p.id || a.x0 - b.x0);
    for (const { p, x0, x1 } of crossed) {
      const t0 = entryTime(from, to, prop.w, prop.h, x0, x1);
      const below = (t: number) => (lowestPointOverPx(poseAt(from, to, t), prop.w, prop.h, x0, x1) ?? -Infinity) - p.y;
      if (below(t0) > ONE_WAY_TOLERANCE_PX) continue; // it came from beside the line's end, below its top
      // The first moment its lowest point over the line reaches the line.
      let lo = t0;
      let hi = 1;
      if (below(lo) < 0) {
        for (let i = 0; i < 30; i++) {
          const mid = (lo + hi) / 2;
          if (below(mid) < 0) lo = mid;
          else hi = mid;
        }
      }
      const at = poseAt(from, to, lo);
      at.y -= Math.max(0, below(lo));
      prop.body.setTransform({ x: m(at.x), y: m(at.y) }, at.angle);
      const v = prop.body.getLinearVelocity();
      if (px(v.y) >= physics.hitSpeedMin) pushHit({ prop: prop.id, on: "platform", id: p.id, blockId: p.blockId, x: clamp(at.x, x0, x1), y: p.y, speed: px(v.y) });
      prop.body.setLinearVelocity({ x: v.x, y: Math.min(0, v.y) });
      return;
    }
  };

  /** Keeps static bodies for the Level geometry near props, in id order, up to the cap. */
  const syncStatics = () => {
    // Keep intact fixtures and sleeping islands when a different source changes.
    const changed = level.holesVersion() !== holesSeen;
    holesSeen = level.holesVersion();
    if (changed) {
      for (const [key, previous] of platformSpans) {
        const platform = level.platforms[Number(key.slice("platform:".length))]!;
        const next = level.piecesOf(platform);
        if (previous.length === next.length && previous.every(([a,b], i) => a === next[i]![0] && b === next[i]![1])) continue;
        world.destroyBody(statics.get(key)!);
        statics.delete(key);
        platformSpans.delete(key);
      }
    }
    const wanted = new Set<string>();
    const margin = physics.staticMarginPx;
    const order: string[] = [];
    for (const prop of [...props.values()].sort((a, b) => a.id - b.id)) {
      if (prop.mode === "carried") continue; // kinematic: Planck doesn't collide it with statics
      const c = prop.body.getPosition();
      const v = prop.body.getLinearVelocity();
      const reach = Math.max(prop.w, prop.h) / 2 + margin + Math.hypot(px(v.x), px(v.y)) * FIXED_DT;
      const x0 = px(c.x) - reach;
      const x1 = px(c.x) + reach;
      const y0 = px(c.y) - reach;
      const y1 = px(c.y) + reach;
      for (const p of level.platformsIn(x0, y0, x1, y1)) order.push(`platform:${p.id}`);
      for (const s of level.solidsIn(x0, y0, x1, y1)) order.push(`solid:${s.id}`);
    }
    for (const key of order) {
      if (wanted.size >= physics.maxStaticBodies) break;
      wanted.add(key);
    }
    staticsWanted = new Set(order).size;
    for (const [key, body] of statics) {
      if (!wanted.has(key)) {
        world.destroyBody(body);
        statics.delete(key);
        platformSpans.delete(key);
      }
    }
    for (const key of [...wanted].sort()) {
      if (statics.has(key)) continue;
      const [kind, idText] = key.split(":") as ["platform" | "solid", string];
      const id = Number(idText);
      // Removing a touching fixture wakes its contacts in Planck. Also
      // handle restored edges and solids that have no contacts yet.
      if (changed) {
        const p = kind === "platform" ? level.platforms[id]! : level.solids[id]!;
        const left = "x0" in p ? p.x0 : p.x;
        const right = "x1" in p ? p.x1 : p.x + p.w;
        const bottom = "h" in p ? p.y + p.h : p.y;
        for (const prop of props.values()) {
          if (prop.mode === "carried" || prop.body.isAwake()) continue;
          const b = bounds(prop.id);
          if (b.x <= right && b.x + b.w >= left && b.y <= bottom + 2 && b.y + b.h >= p.y - 2) prop.body.setAwake(true);
        }
      }
      const body = world.createBody({ type: "static" });
      if (kind === "platform") {
        const p = level.platforms[id]!;
        const pieces = level.piecesOf(p);
        platformSpans.set(key, pieces);
        for (const [x0, x1] of pieces) {
          body.createFixture(new Edge({ x: m(x0), y: m(p.y) }, { x: m(x1), y: m(p.y) }), {
            friction: physics.friction,
            userData: { kind, id, x0, x1 } satisfies Geometry,
          });
        }
      } else {
        const s = level.solids[id]!;
        body.createFixture(new Box(m(s.w / 2), m(s.h / 2), { x: m(s.x + s.w / 2), y: m(s.y + s.h / 2) }), {
          friction: physics.friction,
          userData: { kind, id } satisfies Geometry,
        });
      }
      statics.set(key, body);
    }
  };

  /** Which groups a prop's fixtures meet. */
  const maskOf = (prop: Prop, mask: number): void => {
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      if (f.getFilterMaskBits() !== mask) f.setFilterData({ groupIndex: 0, categoryBits: GROUP_PROP, maskBits: mask });
    }
  };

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
  type Atom = { key: string; lx: number; ly: number; hx: number; hy: number; w: number; h: number; mass: number; attached: boolean; material: MatterMaterial; sourceSolid?: number; sourceSpan?: MatterSourceSpan };
  type Compound = { id: number; body: Body; atoms: Atom[]; loose: boolean; assembly: MatterAssembly; bonds: ResolvedBond[]; explicit: boolean };
  const graphAtoms = (atoms: readonly Atom[]): GraphAtom[] => atoms.map((a) => ({ ...a, x: a.lx, y: a.ly }));
  const runsOf = (atoms: readonly Atom[], bonds: readonly ResolvedBond[]) => componentsOf(atoms,bonds);
  const compounds = new Map<number, Compound>();
  // Replaced as a whole by the live-zone admission pass. A missing ID is
  // unknown, never evidence of a destroyed support; null is explicit absence.
  const supportOf = new Map<number, SupportNetwork>();
  const containmentOf = new Map<number, MatterContainment>();
  const setContainments = (relations: readonly MatterContainment[]): boolean => {
    if (!PREVIEW) return relations.length === 0;
    if (relations.length) note("ww-preview-sim-containment");
    if (relations.length > 64) return false;
    const next = new Map<number, MatterContainment>(), occupied = new Set<number>();
    for (const r of relations) {
      const shell = compounds.get(r.shell);
      if (!shell || shell.loose || shell.assembly.fracture.mode !== "release" || shell.assembly.geometry !== "fixtures" ||
          shell.atoms.length !== shell.assembly.fracture.count || !shell.explicit || !r.contents.length || r.contents.length > 64 ||
          occupied.has(r.shell)) return false;
      const contents: Atom[] = [];
      occupied.add(r.shell);
      for (const id of r.contents) {
        const c = compounds.get(id);
        if (occupied.has(id) || !c || c.loose || c.assembly.fracture.mode !== "release" ||
            c.atoms.length !== 1 || c.assembly.fracture.count !== 1) return false;
        occupied.add(id);
        contents.push(c.atoms[0]!);
      }
      const atHome = (a: Atom) => ({ x:a.hx,y:a.hy,w:a.w,h:a.h });
      if (!validContainment(r.cavity, shell.atoms.map(atHome), contents.map(atHome))) return false;
      next.set(r.shell, { shell:r.shell, contents:[...r.contents].sort((a,b)=>a-b), cavity:{...r.cavity} });
    }
    containmentOf.clear();
    for (const [id, r] of next) containmentOf.set(id,r);
    return true;
  };
  /** Intent only while attached. After release, Planck contacts are the only
   * relationship: no constraints, parent transforms or teleporting cargo. */
  const attachedContents = (shell: Compound): Compound[] | null => {
    const relation = containmentOf.get(shell.id);
    if (!relation) return [];
    const result: Compound[] = [];
    for (const id of relation.contents) {
      const c = compounds.get(id);
      if (!c) return null; // unknown, not proof of a missing content body
      if (c.loose) continue;
      if (c.assembly.fracture.mode !== "release" || c.atoms.length !== 1 || c.assembly.fracture.count !== 1) return null;
      result.push(c);
    }
    return result;
  };
  const setSupportNetworks = (networks: readonly SupportNetwork[]): boolean => {
    if (!PREVIEW) return networks.length === 0;
    if (networks.length) note("ww-preview-sim-support");
    if (networks.length > 64) return false;
    const next = new Map<number, SupportNetwork>();
    for (const input of networks) {
      if (!validSupportNetwork(input)) return false;
      const network: SupportNetwork = { nodes: input.nodes.map((n) => ({ ...n })), bonds: input.bonds.map((b) => ({ ...b })) };
      for (const n of network.nodes) if (n.compound !== null) {
        const c = compounds.get(n.compound);
        if (!c || c.loose || c.assembly.fracture.mode !== "shatter" ||
            c.atoms.length !== c.assembly.fracture.count || next.has(n.compound)) return false;
        next.set(n.compound, network);
      }
    }
    supportOf.clear();
    for (const [id, network] of next) supportOf.set(id, network);
    return true;
  };
  const supportPlan = (c: Compound): { strength: number; collapse: Compound[] } | null => {
    const network = supportOf.get(c.id);
    if (!network) return { strength: 1, collapse: [] };
    const present = new Set<string>();
    const byKey = new Map<string, Compound>();
    for (const n of network.nodes) {
      if (n.compound === null) continue;
      const member = compounds.get(n.compound);
      // A body removed after its successful shatter is an unknown at this
      // point, not proof of a support collapse. The adapter rebuilds the graph.
      if (!member) return null;
      if (member.loose) continue;
      if (member.assembly.fracture.mode !== "shatter" || member.atoms.length !== member.assembly.fracture.count) return null;
      present.add(n.key); byKey.set(n.key, member);
    }
    const target = network.nodes.find((n) => n.compound === c.id)?.key;
    const plan = target === undefined ? null : planSupportLoss(network, present, target);
    return plan ? { strength: plan.strength, collapse: plan.collapse.map((k) => byKey.get(k)!) } : null;
  };
  const pieceEvents: PieceEvent[] = [];
  const pieceTuning = (): PiecePhysics => {
    if (!opts.pieces) throw new Error("no live pieces in this physics");
    return opts.pieces;
  };
  /** This call's gate, and what's left of its budget (spent as compounds come off and split). */
  let gate: FractureGate = OPEN_GATE;
  let budgetLeft = { bodies: Infinity, atoms: Infinity, rects: Infinity };
  let capacityDemand: { bodies: number; atoms: number; rects: number } | null = null;
  const reservedRectGroups = new Set<string>();
  const open = (g: FractureGate | undefined) => {
    reservedRectGroups.clear();
    capacityDemand = null;
    gate = g ?? OPEN_GATE;
    budgetLeft = { ...gate.budget, rects: gate.budget.rects ?? Infinity };
  };
  /** An unknown or invalid finite reservation cannot be used to open a source hole. */
  const rectCost = (atoms: readonly Atom[]): number => {
    if (budgetLeft.rects === Infinity) return 0;
    let total = 0;
    const groups = new Map<string, number>();
    for (const a of atoms) {
      const n = gate.rectsByAtom?.get(a.key);
      const group = gate.rectGroupByAtom?.get(a.key);
      if (n === undefined || !Number.isSafeInteger(n) || n < 0 || (n === 0 && !group)) return Infinity;
      if (group) {
        const prior = groups.get(group);
        if (prior !== undefined && prior !== n) return Infinity;
        groups.set(group, n);
      } else total += n;
    }
    for (const [group, n] of groups) if (!reservedRectGroups.has(group)) total += n;
    return total;
  };
  /** Room for loose bodies with `atoms` atoms in all, all admissible: under the cap, and in the budget. */
  const roomFor = (bodies: number, atoms: readonly Atom[]) => {
    const rects = rectCost(atoms);
    if (!Number.isFinite(rects) || !atoms.every((a) => gate.admissible.has(a.key))) return false;
    const shortage = {
      bodies: Math.max(0, bodies - Math.min(physics.maxDynamicProps - props.size, budgetLeft.bodies)),
      atoms: Math.max(0, atoms.length - budgetLeft.atoms),
      rects: Math.max(0, rects - budgetLeft.rects),
    };
    if (shortage.bodies || shortage.atoms || shortage.rects) {
      capacityDemand = shortage;
      return false;
    }
    return true;
  };
  const attachedAtomCount = () => {
    let n = 0;
    for (const c of compounds.values()) if (!c.loose) n += c.atoms.length;
    return n;
  };

  /** The compound's fixtures from its atoms: sensors to props while attached; once loose, a prop's. */
  const buildFixtures = (c: Compound) => {
    for (let f = c.body.getFixtureList(); f; ) {
      const next = f.getNext();
      c.body.destroyFixture(f);
      f = next;
    }
    for (const a of c.atoms) {
      c.body.createFixture(new Box(m(a.w / 2), m(a.h / 2), { x: m(a.lx), y: m(a.ly) }), {
        density: a.material.density,
        friction: a.material.friction,
        restitution: a.material.restitution,
        filterCategoryBits: c.loose ? GROUP_PROP : GROUP_PIECE,
        filterMaskBits: c.loose ? MASK_ALL : GROUP_PROP,
        isSensor: !c.loose,
        userData: c.loose ? ({ prop: c.id, ...(c.assembly.geometry === "fixtures" ? { fixtureAtom: a.key } : {}) } satisfies PropData) : ({ piece: c.id, atom: a.key } satisfies AtomData),
      });
    }
    if (c.loose) c.body.resetMassData();
  };

  /** Atoms in a frame's coordinates, re-centred on their bounds: the offset of the new centre, and the atoms around it. */
  const recentre = (atoms: readonly Atom[]): { cx: number; cy: number; atoms: Atom[] } => {
    const x0 = Math.min(...atoms.map((a) => a.lx - a.w / 2));
    const x1 = Math.max(...atoms.map((a) => a.lx + a.w / 2));
    const y0 = Math.min(...atoms.map((a) => a.ly - a.h / 2));
    const y1 = Math.max(...atoms.map((a) => a.ly + a.h / 2));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    return { cx, cy, atoms: atoms.map((a) => ({ ...a, lx: a.lx - cx, ly: a.ly - cy })).sort((a, b) => a.lx - b.lx || (a.key < b.key ? -1 : 1)) };
  };
  const boundsOf = (atoms: readonly Atom[]) => ({
    w: Math.max(...atoms.map((a) => a.lx + a.w / 2)) - Math.min(...atoms.map((a) => a.lx - a.w / 2)),
    h: Math.max(...atoms.map((a) => a.ly + a.h / 2)) - Math.min(...atoms.map((a) => a.ly - a.h / 2)),
  });

  /** A static, attached compound of atoms at page positions (centres, px), atoms with their attachment flags. */
  const attachedCompound = (atoms: readonly Atom[], cx: number, cy: number, assembly: MatterAssembly, bonds: ResolvedBond[], explicit: boolean): number => {
    const id = nextId++;
    const r = recentre(atoms);
    const body = world.createBody({ type: "static", position: { x: m(cx + r.cx), y: m(cy + r.cy) } });
    const c: Compound = { id, body, atoms: r.atoms, loose: false, assembly, bonds, explicit };
    buildFixtures(c);
    compounds.set(id, c);
    return id;
  };

  /**
   * A run of neighbouring words on a line, attached to the page: one static compound
   * (centres and sizes, px; `attached[i]` false for a word whose attachment broke
   * before, held by its neighbours). Null when it would take the live atoms past
   * maxPieces.
   */
  type Prepared = { atoms: Atom[]; assembly: MatterAssembly; bonds: ResolvedBond[]; explicit: boolean };
  const prepareCompound = (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly: MatterAssembly = progressiveMatter()): Prepared | null => {
    const t = pieceTuning();
    if (!atoms.length || atoms.length > t.maxPieces || !validMatterAssembly(assembly) ||
        (assembly.fracture.mode !== "progressive" && assembly.fracture.count !== atoms.length)) return null;
    const fallback = defaultMatterMaterial(physics, t);
    const records: Atom[] = [];
    for (const [i, a] of atoms.entries()) {
      if (!(a.w > 0 && a.h > 0) || ![a.x,a.y,a.w,a.h].every(Number.isFinite)) throw new Error("addCompound: finite position and positive size required");
      const material = { ...(a.material ?? fallback) };
      if (!validMatterMaterial(material)) return null;
      const mass = matterMass(a.w, a.h, material);
      if (!(Number.isFinite(mass) && mass > 0)) return null;
      records.push({ key: a.key, lx: a.x, ly: a.y, hx: a.x, hy: a.y, w: a.w, h: a.h, mass, attached: attached?.[i] ?? true, material,
        ...(a.sourceSolid !== undefined ? { sourceSolid: a.sourceSolid } : {}),
        ...(a.sourceSpan ? { sourceSpan: { ...a.sourceSpan } } : {}) });
    }
    // Caller-owned objects may be changed after addCompound. Copy fracture
    // data just as we copy geometry/material; replay never depends on aliases.
    const f = assembly.fracture;
    const own: MatterAssembly = { propKind: assembly.propKind, fracture: f.mode !== "progressive" ? { ...f, threshold: { ...f.threshold } } : { ...f }, ...(assembly.geometry ? { geometry: assembly.geometry } : {}) };
    // Same stable ordering as recentre; legacy horizontal runs get explicit
    // neighbouring bonds, authored networks may connect any two atoms.
    records.sort((a,b) => a.lx-b.lx || (a.key<b.key?-1:a.key>b.key?1:0));
    if (assembly.bonds !== undefined && records.every((a) => !a.attached)) return null;
    const bonds = resolveBonds(graphAtoms(records), assembly.bonds);
    if (bonds === null) return null;
    return { atoms: records, assembly: own, bonds, explicit: assembly.bonds !== undefined };
  };

  /** Shared admission check for both immediate and planned activation. */
  const ordinaryMatter = (): PropMatter[] => [...props.values()].flatMap(p=>p.matter?[p.matter]:[]);
  const uniqueMatter = (groups: Iterable<readonly PropMatter[]>): boolean => {
    const occupied = new Set<string>();
    const spans = new Map<string, MatterSourceSpan[]>();
    for (const atoms of groups) for (const a of atoms) {
      if (!a.key || occupied.has(a.key)) return false;
      occupied.add(a.key);
      const span = a.sourceSpan;
      if (!span) continue;
      if (!validSourceSpan(span)) return false;
      const list = spans.get(span.block) ?? [];
      if (list.some((s) => sourceOverlap(s,span))) return false;
      list.push(span);
      spans.set(span.block,list);
    }
    return true;
  };
  const instantiate = (p: Prepared): number => attachedCompound(p.atoms, 0, 0, p.assembly, p.bonds, p.explicit);
  const addCompound = (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly): number | null => {
    if (attachedAtomCount() + atoms.length > pieceTuning().maxPieces) return null;
    const p = prepareCompound(atoms,attached,assembly);
    if (!p || !uniqueMatter([...Array.from(compounds.values(),c=>c.atoms),ordinaryMatter(),p.atoms])) return null;
    return instantiate(p);
  };

  /** An attached compound leaves the simulation (the live zone moved on). A loose one is a prop: removeProp. */
  const removeCompound = (id: number): void => {
    const c = compounds.get(id);
    if (!c || c.loose) return;
    world.destroyBody(c.body);
    compounds.delete(id);
  };

  /** Exact comparison of physical inputs, not DOM records or body IDs.
   * Home coordinates survive recentring. Attachment and resolved bond state
   * are included so a changed topology cannot accidentally reuse a body. */
  const atomSignature = (a: Atom) => JSON.stringify([a.key,a.hx,a.hy,a.w,a.h,a.attached,a.material,a.sourceSolid,a.sourceSpan]);
  const signature = (p: Prepared) => JSON.stringify([p.atoms.map(atomSignature),p.assembly,p.bonds,p.explicit]);

  type ActivationSpec = { atoms: readonly NewAtom[]; attached?: readonly boolean[]; assembly?: MatterAssembly };
  const activationPlan = () => {
    const staged = new Map<number, Prepared>();
    const relations: MatterContainment[] = [];
    let networks: readonly SupportNetwork[] = [];
    let next = 1;
    const loose = [...compounds.values()].filter(c=>c.loose).map(c=>c.atoms);
    const fits = (groups: readonly Prepared[]) =>
      groups.reduce((n,p)=>n+p.atoms.length,0) <= pieceTuning().maxPieces &&
      uniqueMatter([...loose,ordinaryMatter(),...groups.map(p=>p.atoms)]);
    const add = (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly): number | null => {
      const p=prepareCompound(atoms,attached,assembly);
      if (!p || !fits([...staged.values(),p])) return null;
      const id=next++;
      staged.set(id,p);
      return id;
    };
    return {
      addCompound: add,
      removeCompound(id: number): void {
        if (relations.some(r=>r.shell===id || r.contents.includes(id)) ||
            networks.some(n=>n.nodes.some(x=>x.compound===id))) throw new Error("activation: remove related matter as a cohort");
        staged.delete(id);
      },
      compounds: () => ({ attached: [...staged.keys()] }),
      /** Replace side representations with a shell and independently supported
       * cargo. Validate the final set, not an impossible intermediate duplicate.
       * Failed replacement leaves the original side plan entirely intact. */
      contain(sides: readonly number[], shell: ActivationSpec, cargo: readonly ActivationSpec[], cavity: Cavity): boolean {
        if (!PREVIEW) return false;
        note("ww-preview-sim-containment");
        if (!sides.length || new Set(sides).size !== sides.length || relations.length >= 64 ||
            sides.some(id=>!staged.has(id) || relations.some(r=>r.shell===id || r.contents.includes(id)) ||
              networks.some(n=>n.nodes.some(x=>x.compound===id)))) return false;
        const p=prepareCompound(shell.atoms,shell.attached,shell.assembly);
        if (!p || p.assembly.fracture.mode !== "release" || p.assembly.geometry !== "fixtures" || !p.explicit) return false;
        const old=sides.flatMap(id=>staged.get(id)!.atoms.map(atomSignature)).sort();
        const replacement=p.atoms.map(atomSignature).sort();
        if (old.length!==replacement.length || old.some((x,i)=>x!==replacement[i])) return false;
        const contents: Prepared[]=[];
        for (const spec of cargo) {
          const c=prepareCompound(spec.atoms,spec.attached,spec.assembly);
          if (!c || c.assembly.fracture.mode!=="release" || c.atoms.length!==1) return false;
          contents.push(c);
        }
        const home=(a: Atom)=>({x:a.hx,y:a.hy,w:a.w,h:a.h});
        if (!validContainment(cavity,p.atoms.map(home),contents.flatMap(c=>c.atoms.map(home)))) return false;
        const remaining=[...staged].filter(([id])=>!sides.includes(id)).map(([,p])=>p);
        if (!fits([...remaining,p,...contents])) return false;
        for (const id of sides) staged.delete(id);
        const shellId=next++;
        staged.set(shellId,p);
        const ids=contents.map(c=>{const id=next++;staged.set(id,c);return id;});
        relations.push({shell:shellId,contents:ids,cavity:{...cavity}});
        return true;
      },
      setSupportNetworks(input: readonly SupportNetwork[]): boolean {
        if (!PREVIEW) return input.length === 0;
        if (input.length) note("ww-preview-sim-support");
        if (input.length>64) return false;
        const seen=new Set<number>();
        for (const network of input) {
          if (!validSupportNetwork(network)) return false;
          for (const n of network.nodes) if (n.compound!==null) {
            const p=staged.get(n.compound);
            if (!p || p.assembly.fracture.mode!=="shatter" || seen.has(n.compound)) return false;
            seen.add(n.compound);
          }
        }
        networks=input.map(n=>({nodes:n.nodes.map(x=>({...x})),bonds:n.bonds.map(x=>({...x}))}));
        return true;
      },
      /** Called once, synchronously after planning. Loose bodies are untouched.
       * Retain exact matches, remove obsolete fixtures, then instantiate only
       * new or changed compounds. Relations are remapped to real body IDs. */
      commit() {
        if (!fits([...staged.values()])) throw new Error("activation: invalid final matter set");
        const existing=new Map<string,number>();
        for (const c of compounds.values()) if (!c.loose) existing.set(signature(c),c.id);
        const ids=new Map<number,number>();
        for (const [id,p] of staged) {
          const retained=existing.get(signature(p));
          if (retained!==undefined) ids.set(id,retained);
        }
        const keep=new Set(ids.values());
        let removed=0, created=0;
        supportOf.clear();
        containmentOf.clear();
        for (const c of [...compounds.values()]) if (!c.loose && !keep.has(c.id)) { removeCompound(c.id); removed++; }
        for (const [id,p] of staged) if (!ids.has(id)) { ids.set(id,instantiate(p)); created++; }
        const mapped=networks.map(n=>({...n,nodes:n.nodes.map(x=>({...x,compound:x.compound===null?null:ids.get(x.compound)!}))}));
        const cavities=relations.map(r=>({...r,shell:ids.get(r.shell)!,contents:r.contents.map(id=>ids.get(id)!)}));
        // All relation references were validated against the staged set.
        if (!setSupportNetworks(mapped) || !setContainments(cavities)) throw new Error("activation: invalid committed relations");
        return { retained:keep.size,removed,created };
      },
    };
  };
  /** A single synchronous host layout pass. The planner allocates no bodies
   * and exposes only temporary IDs; only the final diff reaches Planck. */
  const activateMatter = (build: (plan: Omit<ReturnType<typeof activationPlan>,"commit">) => void) => {
    const plan=activationPlan();
    build(plan);
    return plan.commit();
  };

  /**
   * Splits a compound into runs (each a list of atom indexes, in order): `keep`'s run
   * stays on this body, each other run is a new static compound where it is. Returns
   * each run's compound id, in the runs' order.
   */
  const regroupAttached = (c: Compound, runs: number[][], keep: number): number[] => {
    const p = c.body.getPosition();
    const ox = px(p.x);
    const oy = px(p.y);
    const ids = runs.map((run, i) => {
      if (i === keep) return c.id;
      const group = run.map((j) => c.atoms[j]!);
      return attachedCompound(group, ox, oy, c.assembly, bondsWithin(c.bonds, group), c.explicit);
    });
    const kept = recentre(runs[keep]!.map((j) => c.atoms[j]!));
    c.atoms = kept.atoms;
    c.bonds = bondsWithin(c.bonds, c.atoms);
    c.body.setTransform({ x: m(ox + kept.cx), y: m(oy + kept.cy) }, 0);
    buildFixtures(c);
    return ids;
  };

  /**
   * An attached compound with no attachment left comes off the page (L2, L3): this
   * body, this id, its atoms where they are, now dynamic and a prop. False (it stays,
   * held by nothing but kept still) when the gate refuses it (finding 1).
   */
  const loosen = (c: Compound, batch?: number): boolean => {
    if (c.loose || c.atoms.some((a) => a.attached) || !roomFor(1, c.atoms)) return false;
    budgetLeft.bodies -= 1;
    budgetLeft.atoms -= c.atoms.length;
    budgetLeft.rects -= rectCost(c.atoms);
    for (const a of c.atoms) {
      const group = gate.rectGroupByAtom?.get(a.key);
      if (group) reservedRectGroups.add(group);
    }
    c.loose = true;
    c.body.setType("dynamic");
    buildFixtures(c);
    c.body.setBullet(true);
    c.body.setAwake(true);
    const size = boundsOf(c.atoms);
    props.set(c.id, { id: c.id, kind: c.assembly.propKind, w: size.w, h: size.h, body: c.body, mode: "flying" });
    posesAtStepStart.delete(c.id);
    pieceEvents.push({ kind: "loose", id: c.id, atoms: c.atoms.map((a) => a.key), ...(batch !== undefined ? { batch } : {}) });
    return true;
  };

  /** Each run with no attachment left falls loose (L3): a compound whose last attachment broke is loose whole. */
  const settleRuns = (c: Compound, runs: number[][], keep: number, batch?: number): number[] => {
    const ids = runs.length > 1 ? regroupAttached(c, runs, keep) : [c.id];
    for (const id of ids) loosen(compounds.get(id)!, batch);
    return ids;
  };

  /**
   * The atom a grab claimed (L1): out of its compound, which splits around it; the
   * words beside it stay attached. False if no attached compound has it.
   */
  const takeAtoms = (keys: readonly string[], g?: FractureGate): boolean => {
    open(g);
    const requested = new Set(keys);
    if (requested.size !== keys.length) return false;
    const plans: { c: Compound; runs: number[][]; bonds: Compound["bonds"] }[] = [];
    const departing: Atom[] = [];
    let bodies = 0;
    for (const c of [...compounds.values()].sort((a, b) => a.id - b.id)) {
      if (c.loose || !c.atoms.some((a) => requested.has(a.key))) continue;
      if (supportOf.has(c.id)) return false;
      // Whole-source extraction may retire every attached tile at once.
      // A partial extraction must never punch a hole in a shatter cohort.
      if (c.assembly.fracture.mode === "shatter" && !c.atoms.every(a=>requested.has(a.key))) return false;
      if (c.assembly.fracture.mode === "release" && (c.assembly.geometry === "fixtures" || c.atoms.length !== 1)) return false;
      const left = c.atoms.filter((a) => !requested.delete(a.key));
      const index = new Map(c.atoms.map((a, i) => [a.key, i]));
      const bonds = bondsWithin(c.bonds, left);
      const runs = runsOf(left, bonds).map((run) => run.map((j) => index.get(left[j]!.key)!));
      const off = runs.filter((run) => run.every((j) => !c.atoms[j]!.attached));
      bodies += off.length;
      departing.push(...off.flat().map((j) => c.atoms[j]!));
      plans.push({ c, runs, bonds });
    }
    // No graph, contact, or event is changed until every requested atom and
    // every branch freed by the whole extraction have been admitted together.
    if (requested.size || (bodies > 0 && !roomFor(bodies, departing))) return false;
    for (const { c, runs, bonds } of plans) {
      c.bonds = bonds;
      if (runs.length === 0) removeCompound(c.id);
      else {
        const ids = regroupAttached(c, runs, 0);
        for (const id of ids) loosen(compounds.get(id)!, c.explicit ? c.id : undefined);
      }
    }
    return true;
  };
  const takeAtom = (key: string, g?: FractureGate): boolean => takeAtoms([key], g);

  /** A box (centre, size, angle), document px. */
  type Box2 = { x: number; y: number; w: number; h: number; angle: number };
  const atomBox = (c: Compound, a: Atom): Box2 => {
    const p = c.body.getPosition();
    const angle = c.body.getAngle();
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return { x: px(p.x) + a.lx * cos - a.ly * sin, y: px(p.y) + a.lx * sin + a.ly * cos, w: a.w, h: a.h, angle };
  };

  /**
   * Where the segment from `a` to `b` first meets a box grown by `grow` px each way (in the box's frame): t in [0, 1]
   * and the outward normal of the face it enters by (from inside at the start, the face
   * it came from). Null if it never does.
   */
  /** The point of `box` (its outline or inside) nearest `p`. */
  const onBox = (box: Box2, p: { x: number; y: number }): { x: number; y: number } => {
    const cos = Math.cos(box.angle);
    const sin = Math.sin(box.angle);
    const lx = Math.max(-box.w / 2, Math.min(box.w / 2, (p.x - box.x) * cos + (p.y - box.y) * sin));
    const ly = Math.max(-box.h / 2, Math.min(box.h / 2, -(p.x - box.x) * sin + (p.y - box.y) * cos));
    return { x: box.x + lx * cos - ly * sin, y: box.y + lx * sin + ly * cos };
  };
  const rayBox = (a: { x: number; y: number }, b: { x: number; y: number }, box: Box2, grow: { x: number; y: number }): { t: number; nx: number; ny: number } | null => {
    const cos = Math.cos(box.angle);
    const sin = Math.sin(box.angle);
    const local = (p: { x: number; y: number }) => ({ x: (p.x - box.x) * cos + (p.y - box.y) * sin, y: -(p.x - box.x) * sin + (p.y - box.y) * cos });
    const p0 = local(a);
    const p1 = local(b);
    const d = { x: p1.x - p0.x, y: p1.y - p0.y };
    const hx = box.w / 2 + grow.x;
    const hy = box.h / 2 + grow.y;
    const world = (nx: number, ny: number) => ({ nx: nx * cos - ny * sin, ny: nx * sin + ny * cos });
    if (Math.abs(p0.x) <= hx && Math.abs(p0.y) <= hy) {
      const len = Math.hypot(d.x, d.y);
      return len > 0 ? { t: 0, ...world(-d.x / len, -d.y / len) } : { t: 0, ...world(0, -1) };
    }
    let t0 = 0;
    let t1 = 1;
    let n = { x: 0, y: 0 };
    for (const axis of ["x", "y"] as const) {
      const h = axis === "x" ? hx : hy;
      const o = p0[axis];
      const dv = d[axis];
      if (Math.abs(dv) < 1e-12) {
        if (Math.abs(o) > h) return null;
        continue;
      }
      const enter = Math.min((-h - o) / dv, (h - o) / dv);
      const exit = Math.max((-h - o) / dv, (h - o) / dv);
      if (enter > t0) {
        t0 = enter;
        n = axis === "x" ? { x: -Math.sign(dv), y: 0 } : { x: 0, y: -Math.sign(dv) };
      }
      t1 = Math.min(t1, exit);
      if (t0 > t1) return null;
    }
    return { t: t0, ...world(n.x, n.y) };
  };

  /** The impulse a striker gives at a contact (L4): along the normal from its closing speed, friction-capped sideways. */
  const impulseOf = (r: StrikeRecord, at: { x: number; y: number }, n: { nx: number; ny: number }, invTarget: number, vt: { x: number; y: number }): { x: number; y: number } | null => {
    const t = pieceTuning();
    return contactImpulse({ at, normal: n, strikerVelocity: r.v, targetVelocity: vt,
      strikerMass: r.mass, targetInverseMass: invTarget }, t.strikeRestitution, t.strikeFriction);
  };

  /** A dynamic body's inverse mass at a point along a normal (1/kg), and its velocity there (px/s). */
  const bodyAt = (body: Body, at: { x: number; y: number }, n: { nx: number; ny: number }) => {
    const c = body.getWorldCenter();
    const rx = m(at.x) - c.x;
    const ry = m(at.y) - c.y;
    const rn = rx * n.ny - ry * n.nx;
    const mass = body.getMass();
    const inertia = body.getInertia();
    const inv = mass > 0 ? 1 / mass + (inertia > 0 ? (rn * rn) / inertia : 0) : 0;
    const v = body.getLinearVelocityFromWorldPoint({ x: m(at.x), y: m(at.y) });
    return { inv, v: { x: px(v.x), y: px(v.y) } };
  };

  const capSpeed = (body: Body) => {
    const v = body.getLinearVelocity();
    const s = px(Math.hypot(v.x, v.y));
    if (s > speedCapPx) body.setLinearVelocity({ x: (v.x * speedCapPx) / s, y: (v.y * speedCapPx) / s });
  };

  /**
   * The blow on an attached compound's atom `k` at `at` (L3): its attachment takes what
   * it can; the rest goes along the run each way (half each way when both have atoms).
   * Each boundary on the way bends under that load × its lever from the contact: over
   * its strength, it splits and that side's load is spent; else the next atom's
   * attachment takes what it can, breaking and passing the rest on when it can't. The
   * struck atom's run, if no attachment is left in it, is loose. Returns its id or null.
   */
  const loadPath = (c: Compound, k: number, r: StrikeRecord, at: { x: number; y: number }, n: { nx: number; ny: number }, blow: { x: number; y: number }): { loose: number | null; taken: number } => {
    const atoms = c.atoms;
    const total = Math.hypot(blow.x, blow.y);
    // Shatter releases an authored cohort in one transaction. Only the
    // impacted atom takes residual contact impulse; other pieces fall freely.
    const fracture = c.assembly.fracture;
    if (PREVIEW && fracture.mode !== "progressive") {
      note("ww-preview-sim-shatter");
      const count = atoms.length;
      const support = supportPlan(c);
      if (!support) return { loose: null, taken: total };
      const threshold = shatterThreshold(fracture, atoms, k) * support.strength;
      const contents = attachedContents(c);
      if (!contents) return { loose: null, taken: total };
      const cascade = [c, ...support.collapse, ...contents];
      const releasing = cascade.flatMap((q) => q.atoms);
      const bodies = cascade.reduce((sum,q)=>sum+(q.assembly.fracture.mode === "shatter" ? q.atoms.length : 1),0);
      // Reserve the entire cascade before touching any flags, bonds, or body.
      if (count !== fracture.count || total <= threshold || !roomFor(bodies, releasing)) return { loose: null, taken: total };
      const release = (q: Compound, keep: number) => {
        for (const a of q.atoms) {
          if (a.attached) pieceEvents.push({ kind: "cracked", atom: a.key });
          a.attached = false;
        }
        if (q.assembly.fracture.mode === "release") { loosen(q, c.id); return; }
        for (const e of q.bonds) pieceEvents.push({ kind: "cut", a: e.a, b: e.b });
        q.bonds = [];
        settleRuns(q, runsOf(q.atoms,q.bonds), keep, c.id);
      };
      release(c, k);
      for (const q of cascade.slice(1)) release(q, 0);
      const free = impulseOf(r, at, n, bodyAt(c.body, at, n).inv, { x: 0, y: 0 });
      const share = Math.min(total - threshold, free ? Math.hypot(free.x, free.y) : 0) / total;
      if (share > 0) c.body.applyLinearImpulse({ x: m(blow.x * share), y: m(blow.y * share) }, { x: m(at.x), y: m(at.y) }, true);
      capSpeed(c.body);
      return { loose: c.id, taken: Math.min(total, threshold + share * total) };
    }
    if (PREVIEW && c.explicit) {
      note("ww-preview-sim-graph");
      const origin = c.body.getPosition();
      const plan = planGraphImpact(graphAtoms(atoms),c.bonds,k,total,{ x:at.x-px(origin.x), y:at.y-px(origin.y) });
      if (!plan.cracked.length && !plan.cuts.length && plan.components.length === 1 && plan.attached.some(Boolean)) return { loose:null,taken:total };
      const off=plan.components.filter((run)=>run.every((j)=>!plan.attached[j]));
      if(off.length && !roomFor(off.length,off.flat().map((j)=>atoms[j]!))) return { loose:null,taken:total };
      atoms.forEach((a,i)=>a.attached=plan.attached[i]!);
      c.bonds = plan.surviving;
      for(const key of plan.cracked) pieceEvents.push({kind:"cracked",atom:key});
      for(const e of plan.cuts) pieceEvents.push({kind:"cut",a:e.a,b:e.b});
      const mine=plan.components.findIndex((run)=>run.includes(k));
      settleRuns(c,plan.components,mine,c.id);
      if(!c.loose) return {loose:null,taken:total};
      const free=impulseOf(r,at,n,bodyAt(c.body,at,n).inv,{x:0,y:0});
      const share=total>0?Math.min(Math.max(0,total-plan.absorbed),free?Math.hypot(free.x,free.y):0)/total:0;
      if(share>0)c.body.applyLinearImpulse({x:m(blow.x*share),y:m(blow.y*share)},{x:m(at.x),y:m(at.y)},true);
      capSpeed(c.body);
      return {loose:c.id,taken:Math.min(total,plan.absorbed+share*total)};
    }
    // Compatibility load distribution on a horizontal run. Connectivity is
    // now represented by the same graph, rather than inferred during release.
    const attached = atoms.map((a) => a.attached);
    const events: PieceEvent[] = [];
    let load = total;
    let absorbed = 0;
    const struck = atoms[k]!;
    if (attached[k]) {
      const a = attachmentStrength(struck);
      if (load <= a) return { loose: null, taken: load };
      load -= a;
      absorbed += a;
      attached[k] = false;
      events.push({ kind: "cracked", atom: struck.key });
    }
    const lx = at.x - px(c.body.getPosition().x);
    const cuts: number[] = [];
    const sides = ([-1, 1] as const).filter((dir) => (dir < 0 ? k > 0 : k < atoms.length - 1));
    for (const dir of sides) {
      let side = load / sides.length;
      for (let j = k + dir; j >= 0 && j < atoms.length; j += dir) {
        const b = dir > 0 ? j - 1 : j; // the boundary between atoms b and b + 1
        const left = atoms[b]!;
        const right = atoms[b + 1]!;
        const bx = (left.lx + left.w / 2 + right.lx - right.w / 2) / 2;
        // The lever: from the blow to the boundary, never under half its height (the boundary bends about its edge).
        if (side * Math.max(Math.abs(bx - lx), Math.min(left.h, right.h) / 2) > cohesionStrength(left, right)) {
          cuts.push(b);
          events.push({ kind: "cut", a: left.key, b: right.key });
          break;
        }
        const a = atoms[j]!;
        if (!attached[j]) continue;
        const s = attachmentStrength(a);
        if (side <= s) break;
        side -= s;
        absorbed += s;
        attached[j] = false;
        events.push({ kind: "cracked", atom: a.key });
      }
    }
    const removed = new Set(cuts.map((b)=>c.bonds[b]));
    const surviving=c.bonds.filter((e)=>!removed.has(e));
    const runs=runsOf(atoms,surviving);
    // What would come off: each run with no attachment left. All of it may, or the line takes the whole blow, as a solid would.
    const off = runs.filter((run) => run.every((j) => !attached[j]));
    if (off.length > 0 && !roomFor(off.length, off.flat().map((j) => atoms[j]!))) return { loose: null, taken: total };
    atoms.forEach((a, j) => (a.attached = attached[j]!));
    c.bonds=surviving;
    pieceEvents.push(...events);
    const mine = runs.findIndex((run) => run.includes(k));
    settleRuns(c, runs, mine);
    if (!c.loose) return { loose: null, taken: total };
    // The part of the blow its attachments didn't take, and no more than this free body would take from the striker.
    const free = impulseOf(r, at, n, bodyAt(c.body, at, n).inv, { x: 0, y: 0 });
    const share = total > 0 ? Math.min(Math.max(0, total - absorbed), free ? Math.hypot(free.x, free.y) : 0) / total : 0;
    if (share > 0) c.body.applyLinearImpulse({ x: m(blow.x * share), y: m(blow.y * share) }, { x: m(at.x), y: m(at.y) }, true);
    capSpeed(c.body);
    return { loose: c.id, taken: Math.min(total, absorbed + share * total) };
  };

  /**
   * A strike (L4, L5): the first thing along the path from `from` to `to` takes it — a
   * solid, a prop (not the striker, not one in the hand) or a live word — at the
   * contact point, with the impulse along that face's normal. A prop takes it as a
   * body; a live word through its attachment and cohesion (loadPath). A striking prop
   * gets the reaction.
   */
  /** Internal strikes during a step share that step's remaining budget. */
  const hitProp = (id: number, at: { x: number; y: number }, n: ContactNormal, r: StrikeRecord,
    react: (j: { x: number; y: number }) => void): StrikeResult => {
    const body = props.get(id)!.body;
    if (!body.isDynamic()) return { hit: "prop", id, at, impulse: { x: 0, y: 0 } };
    const b = bodyAt(body, at, n);
    const j = impulseOf(r, at, n, b.inv, b.v);
    if (!j) return { hit: "prop", id, at, impulse: { x: 0, y: 0 } };
    body.applyLinearImpulse({ x: m(j.x), y: m(j.y) }, { x: m(at.x), y: m(at.y) }, true);
    capSpeed(body);
    const struck = compounds.get(id);
    if (struck?.loose && struck.atoms.length > 1) contactLoads.set(struck.id, [...(contactLoads.get(struck.id) ?? []), { x: at.x, y: at.y, jx: j.x, jy: j.y }]);
    react(j);
    return { hit: "prop", id, at, impulse: j };
  };

  const strikeNow = (r: StrikeRecord, mode: "manual" | "sensor" = "manual"): StrikeResult => {
    if (r.supportProp) {
      const { id, fixture, at, normal } = r.supportProp;
      const p = props.get(id);
      if (mode !== "manual" || !p || p.mode === "carried" ||
          (fixture !== undefined && !compounds.get(id)?.atoms.some(a => a.key === fixture))) return { hit: "none" };
      return hitProp(id, at, normal, r, () => {});
    }
    const grow = r.half ?? { x: 0, y: 0 };
    type Target = { kind: "solid"; id: number; box: Box2 } | { kind: "prop"; id: number; box: Box2 } | { kind: "piece"; c: Compound; k: number; box: Box2 };
    let best: { t: number; nx: number; ny: number; target: Target } | null = null;
    const consider = (target: Target) => {
      const h = rayBox(r.from, r.to, target.box, grow);
      if (!h) return;
      // A live surface can also be a static scanner solid. Only its own exact face
      // may be replaced on a tie; an unrelated nearer wall still blocks it.
      const ownFace = best && best.target.kind === "solid" && target.kind === "piece" &&
        target.c.atoms[target.k]!.sourceSolid === best.target.id &&
        Math.abs(h.t - best.t) < 1e-8;
      if (!best || h.t < best.t || ownFace) best = { ...h, target };
    };
    const x0 = Math.min(r.from.x, r.to.x) - grow.x;
    const x1 = Math.max(r.from.x, r.to.x) + grow.x;
    const y0 = Math.min(r.from.y, r.to.y) - grow.y;
    const y1 = Math.max(r.from.y, r.to.y) + grow.y;
    for (const s of level.solidsIn(x0, y0, x1, y1)) consider({ kind: "solid", id: s.id, box: { x: s.x + s.w / 2, y: s.y + s.h / 2, w: s.w, h: s.h, angle: 0 } });
    for (const prop of [...props.values()].sort((a, b) => a.id - b.id)) {
      if (prop.id === r.prop || prop.id === r.ignoreProp || prop.mode === "carried") continue;
      const c = compounds.get(prop.id);
      if (c) for (const a of c.atoms) consider({ kind: "prop", id: prop.id, box: atomBox(c, a) });
      else {
        const p = prop.body.getPosition();
        consider({ kind: "prop", id: prop.id, box: { x: px(p.x), y: px(p.y), w: prop.w, h: prop.h, angle: prop.body.getAngle() } });
      }
    }
    for (const c of [...compounds.values()].sort((a, b) => a.id - b.id)) {
      if (c.loose) continue;
      c.atoms.forEach((a, k) => consider({ kind: "piece", c, k, box: atomBox(c, a) }));
    }
    const hit = best as { t: number; nx: number; ny: number; target: Target } | null;
    if (!hit || (mode === "sensor" && impactPolicy(hit.target.kind, mode) === "blocked")) return { hit: "none" };
    // A solid landing can only break its own attached material. Keep the
    // ordinary occlusion test above, and never impulse an unrelated body.
    if (r.supportSolid !== undefined &&
        (hit.target.kind !== "piece" || hit.target.c.atoms[hit.target.k]!.sourceSolid !== r.supportSolid)) {
      return { hit: "none" };
    }
    const n = { nx: hit.nx, ny: hit.ny };
    // On the target's own face: back from the grown face by the striker's half-size along the normal.
    const back = Math.abs(n.nx) * grow.x + Math.abs(n.ny) * grow.y;
    // and along the face, onto the target (a striker taller than the target meets it on its face, not beside it).
    const at = onBox(hit.target.box, { x: lerp(r.from.x, r.to.x, hit.t) - n.nx * back, y: lerp(r.from.y, r.to.y, hit.t) - n.ny * back });
    const striker = r.prop !== undefined ? props.get(r.prop) : undefined;
    const react = (j: { x: number; y: number }) => {
      if (striker && striker.body.isDynamic()) striker.body.applyLinearImpulse({ x: m(-j.x), y: m(-j.y) }, { x: m(at.x), y: m(at.y) }, true);
    };
    const target = hit.target;
    if (target.kind === "solid") return { hit: "solid", id: target.id, at };
    if (target.kind === "prop") {
      return hitProp(target.id, at, n, r, react);
    }
    const atom = target.c.atoms[target.k]!.key;
    const j = impulseOf(r, at, n, 0, { x: 0, y: 0 });
    if (!j) return { hit: "piece", id: target.c.id, atom, at, impulse: { x: 0, y: 0 }, taken: 0, loose: null };
    const id = target.c.id;
    const loaded = loadPath(target.c, target.k, r, at, n, j);
    // A swept sensor strike loads attached material only (physics plan, L4/L5): the prop
    // pays for what it breaks, but a strike that breaks nothing gives it no second,
    // scripted impulse. Its landing stays the solver's contact, which makes the hit
    // (reaction regression from f4b700d: the reaction slowed falling props under hitSpeedMin).
    if (mode !== "sensor" || loaded.loose !== null) react(j);
    return { hit: "piece", id, atom, at, impulse: j, ...loaded };
  };

  const strike = (r: StrikeRecord, g?: FractureGate): StrikeResult => { open(g); return strikeNow(r); };

  // Props meeting attached words (sensors): noted in the solver's callback, struck after the step (L4, L5).
  const sensorMeets = new Set<number>();
  /** A contact with an attached word's sensor: noted for a prop not in the hand. True for any contact with one. */
  function pieceContact(contact: Contact): boolean {
    const a = contact.getFixtureA().getUserData() as AtomData | PropData | Geometry | null;
    const b = contact.getFixtureB().getUserData() as AtomData | PropData | Geometry | null;
    const isAtom = (d: typeof a): d is AtomData => d !== null && "atom" in d;
    if (!isAtom(a) && !isAtom(b)) return false;
    const other = isAtom(a) ? b : a;
    if (other !== null && "prop" in other) {
      const prop = props.get(other.prop);
      if (prop && prop.mode !== "carried") sensorMeets.add(prop.id);
    }
    return true;
  }
  /** After a step: each prop that met an attached word strikes along its path this step, from where the step began. */
  const strikeWithProps = (): void => {
    if (!opts.pieces) {
      sensorMeets.clear();
      return;
    }
    // Sensors have no continuous collision detection. Sweep fast moving
    // bodies even when the solver did not report a sensor contact. The nearest
    // physical obstacle still occludes the sensor, without a second impulse.
    if (!attachedAtomCount()) { sensorMeets.clear(); return; }
    const candidates = new Set(sensorMeets);
    for (const [id, v] of velocityAtStepStart) if (Math.hypot(v.x, v.y) >= physics.hitSpeedMin) candidates.add(id);
    for (const id of [...candidates].sort((a, b) => a - b)) {
      const prop = props.get(id);
      const start = posesAtStepStart.get(id)?.now;
      const v0 = velocityAtStepStart.get(id);
      if (!prop || !start || !v0 || prop.mode === "carried") continue;
      const p = prop.body.getPosition();
      const compound = compounds.get(id);
      if (PREVIEW && compound?.assembly.geometry === "fixtures") {
        note("ww-preview-sim-fixtures");
        // Sweep real fixture centres, never the empty bounding hull. At most
        // one sensor strike per rigid body per step (shared fracture budget).
        for (const a of compound.atoms) {
          const from = { x: start.x + a.lx * Math.cos(start.angle) - a.ly * Math.sin(start.angle),
            y: start.y + a.lx * Math.sin(start.angle) + a.ly * Math.cos(start.angle) };
          const to = atomBox(compound, a);
          const half = halfBounds(a.w, a.h, to.angle);
          const v = { x: v0.x - v0.omega * (from.y - v0.cy), y: v0.y + v0.omega * (from.x - v0.cx) };
          const hit = strikeNow({ from, to, v, mass: prop.body.getMass(), prop: id,
            half: { x: half.hw, y: half.hh } }, "sensor");
          if (hit.hit !== "none") break;
        }
      } else {
        const half = halfBounds(prop.w, prop.h, prop.body.getAngle());
        strikeNow({ from: { x: start.x, y: start.y }, to: { x: px(p.x), y: px(p.y) }, v: v0, mass: prop.body.getMass(), prop: id, half: { x: half.hw, y: half.hh } }, "sensor");
      }
    }
    sensorMeets.clear();
  };

  // Contact impulses on loose compounds, for their fracture (L3).
  const contactLoads = new Map<number, { x: number; y: number; jx: number; jy: number }[]>();
  world.on("post-solve", (contact: Contact, impulse) => {
    if (compounds.size === 0) return;
    const fa = contact.getFixtureA();
    const fb = contact.getFixtureB();
    const wm = contact.getWorldManifold(null);
    if (!wm) return;
    const count = contact.getManifold().pointCount;
    ([[fa, -1], [fb, 1]] as const).forEach(([f, sign]) => {
      const d = f.getUserData() as PropData | null;
      if (d === null || !("prop" in d)) return;
      const c = compounds.get(d.prop);
      if (!c || !c.loose || c.atoms.length < 2) return;
      const list = contactLoads.get(c.id) ?? [];
      for (let i = 0; i < count; i++) {
        const jn = impulse.normalImpulses[i] ?? 0;
        const pt = wm.points[i];
        if (!pt || !(jn > 0)) continue;
        // The normal points from A to B: B is pushed along it, A against it.
        // The solver's tangent is (normal.y, -normal.x). Include friction
        // for P2's axial load; P1 keeps its original normal-only behavior.
        const jt = c.atoms.some((a) => a.material.axialSpeed !== undefined) ? (impulse.tangentImpulses[i] ?? 0) : 0;
        list.push({ x: px(pt.x), y: px(pt.y), jx: px(sign * (wm.normal.x * jn + wm.normal.y * jt)), jy: px(sign * (wm.normal.y * jn - wm.normal.x * jt)) });
      }
      contactLoads.set(c.id, list);
    });
  });

  /**
   * After a step, each loose compound under contact impulses (L3): the bending moment at
   * each boundary between neighbouring atoms (plus optional P2 axial impulse), as a free body takes the impulses; the
   * boundary most over its strength splits (one a step, highest ratio first, then atom
   * order). The left part keeps the body and id; the right is a new compound with the
   * parent's velocity where it is.
   */
  const splitLoose = (c:Compound,parts:readonly number[][]) => {
    const prop=props.get(c.id)!;
    const p=c.body.getPosition(), angle=c.body.getAngle(), cos=Math.cos(angle), sin=Math.sin(angle);
    const at=(lx:number,ly:number)=>({x:px(p.x)+lx*cos-ly*sin,y:px(p.y)+lx*sin+ly*cos});
    const spin=c.body.getAngularVelocity();
    const poses=parts.map((run)=>{
      const group=recentre(run.map((i)=>c.atoms[i]!));
      const pos=at(group.cx,group.cy);
      return {group,pos,velocity:c.body.getLinearVelocityFromWorldPoint({x:m(pos.x),y:m(pos.y)}),bonds:bondsWithin(c.bonds,group.atoms)};
    });
    for(const q of poses.slice(1)){
      const nid=nextId++;
      const body=world.createBody({type:"dynamic",position:{x:m(q.pos.x),y:m(q.pos.y)},angle,allowSleep:true,bullet:true});
      const child:Compound={id:nid,body,atoms:q.group.atoms,loose:true,assembly:c.assembly,bonds:q.bonds,explicit:c.explicit};
      compounds.set(nid,child);
      buildFixtures(child);body.setLinearVelocity(q.velocity);body.setAngularVelocity(spin);
      const size=boundsOf(child.atoms);
      props.set(nid,{id:nid,kind:child.assembly.propKind,w:size.w,h:size.h,body,mode:"flying"});
      pieceEvents.push({kind:"split",from:c.id,id:nid,atoms:child.atoms.map((a)=>a.key)});
    }
    const keep=poses[0]!;
    c.atoms=keep.group.atoms;c.bonds=keep.bonds;
    c.body.setTransform({x:m(keep.pos.x),y:m(keep.pos.y)},angle);
    buildFixtures(c);c.body.setLinearVelocity(keep.velocity);c.body.setAngularVelocity(spin);
    const size=boundsOf(c.atoms);prop.w=size.w;prop.h=size.h;
    posesAtStepStart.delete(c.id);
  };

  const fractureLoose = (): void => {
    for (const id of [...contactLoads.keys()].sort((a, b) => a - b)) {
      const loads = contactLoads.get(id)!;
      const c = compounds.get(id);
      const prop = props.get(id);
      if (!c || !prop || !c.loose || c.atoms.length < 2 || prop.mode === "carried") continue;
      const p = c.body.getPosition();
      const angle = c.body.getAngle();
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const atoms = c.atoms;
      if(PREVIEW && c.explicit){
        note("ww-preview-sim-graph");
        const local=loads.map((l)=>{
          const x=l.x-px(p.x),y=l.y-px(p.y);
          return {x:x*cos+y*sin,y:-x*sin+y*cos,jx:l.jx*cos+l.jy*sin,jy:-l.jx*sin+l.jy*cos};
        });
        const edge=worstGraphBond(graphAtoms(atoms),c.bonds,local);
        if(!edge)continue;
        const surviving=c.bonds.filter((e)=>e!==edge),parts=runsOf(atoms,surviving),extra=parts.length-1;
        if(props.size+extra>physics.maxDynamicProps||extra>budgetLeft.bodies)continue;
        budgetLeft.bodies-=extra;
        c.bonds=surviving;
        pieceEvents.push({kind:"cut",a:edge.a,b:edge.b});
        if(extra)splitLoose(c,parts);
        continue;
      }
      const total = atoms.reduce((s, a) => s + a.mass, 0);
      const cbar = atoms.reduce((s, a) => s + a.mass * a.lx, 0) / total;
      const inertia = atoms.reduce((s, a) => s + a.mass * ((a.lx - cbar) ** 2 + (a.w * a.w + a.h * a.h) / 12), 0);
      let worst: { b: number; ratio: number } | null = null;
      for (let b = 0; b < atoms.length - 1; b++) {
        const axialSpeed = bondAxialSpeed(atoms[b]!, atoms[b + 1]!);
        const xb = (atoms[b]!.lx + atoms[b]!.w / 2 + atoms[b + 1]!.lx - atoms[b + 1]!.w / 2) / 2;
        let moment = 0;
        let axial = 0;
        const rightMass = axialSpeed === undefined ? 0 : atoms.slice(b + 1).reduce((sum, a) => sum + a.mass, 0);
        for (const l of loads) {
          const dx = l.x - px(p.x);
          const dy = l.y - px(p.y);
          const at = dx * cos + dy * sin; // along the run
          const jv = -l.jx * sin + l.jy * cos; // across it
          const omega = (jv * (at - cbar)) / inertia;
          let mb = 0;
          for (let i = b + 1; i < atoms.length; i++) mb += atoms[i]!.mass * (jv / total + omega * (atoms[i]!.lx - cbar)) * (atoms[i]!.lx - xb);
          if (at > xb) mb -= jv * (at - xb);
          moment += mb;
          if (axialSpeed !== undefined) {
            // Internal impulse needed to move the right sub-run with the
            // whole body. Contacts on that side supply part of it directly.
            // Gravity in free fall accelerates all atoms alike: no fake load.
            const ju = l.jx * cos + l.jy * sin;
            axial += ju * (rightMass / total - (at > xb ? 1 : 0));
          }
        }
        const bend = Math.abs(moment) / cohesionStrength(atoms[b]!, atoms[b + 1]!);
        const slip = axialSpeed !== undefined && axialSpeed > 0
          ? Math.abs(axial) / (bondMass(atoms[b]!, atoms[b + 1]!) * axialSpeed)
          : 0;
        const ratio = Math.max(bend, slip);
        if (ratio > 1 && (!worst || ratio > worst.ratio)) worst = { b, ratio };
      }
      if (!worst || props.size + 1 > physics.maxDynamicProps || budgetLeft.bodies < 1) continue;
      budgetLeft.bodies -= 1; // a split moves atoms between bodies: one body, never its atoms again
      const edge=c.bonds[worst.b]!;
      c.bonds=c.bonds.filter((e)=>e!==edge);
      const parts=runsOf(atoms,c.bonds);
      splitLoose(c,parts);

    }
    contactLoads.clear();
  };

  /** Every atom of a compound (attached or loose) where it is now: key, centre, size, angle, and whether it's attached. */
  const atomsOf = (id: number): AtomState[] => {
    const c = compounds.get(id);
    if (!c) return [];
    return c.atoms.map((a) => {
      const b = atomBox(c, a);
      return { key: a.key, x: b.x, y: b.y, w: a.w, h: a.h, angle: b.angle, attached: a.attached };
    });
  };

  /** A new carried prop at its spot (centre, px), or null when maxDynamicProps are out. */
  const addProp = (p: NewProp): number | null => {
    if (props.size >= physics.maxDynamicProps) return null;
    if (!(p.w > 0 && p.h > 0) || ![p.x,p.y,p.w,p.h].every(Number.isFinite)) throw new Error("addProp: finite position and positive size required");
    if (p.matter && !uniqueMatter([...Array.from(compounds.values(),c=>c.atoms),ordinaryMatter(),[p.matter]])) return null;
    const matter = p.matter ? { key:p.matter.key, ...(p.matter.sourceSpan ? {sourceSpan:{...p.matter.sourceSpan}} : {}) } : undefined;
    const id = nextId++;
    const body = world.createBody({ type: "kinematic", position: { x: m(p.x), y: m(p.y) }, allowSleep: true });
    body.createFixture(new Box(m(p.w / 2), m(p.h / 2)), {
      density: physics.density[p.kind], // mass = area × density (Section 5.8)
      friction: physics.friction,
      restitution: physics.restitution,
      filterCategoryBits: GROUP_PROP,
      filterMaskBits: MASK_CARRIED, // no impulses while following the hand
      userData: { prop: id } satisfies PropData,
    });
    props.set(id, { id, kind: p.kind, w: p.w, h: p.h, body, mode: "carried", ...(matter ? {matter} : {}) });
    return id;
  };

  const get = (id: number) => {
    const prop = props.get(id);
    if (!prop) throw new Error(`no prop ${id}`);
    return prop;
  };

  /** Actual shape hit for hollow fixture bodies; never select the empty cavity. */
  const fixtureBody = (id: number): boolean => PREVIEW && compounds.get(id)?.assembly.geometry === "fixtures";
  const fixtureAt = (id: number, x: number, y: number, slack = 0): boolean | null => {
    const c = compounds.get(id);
    if (!c || c.assembly.geometry !== "fixtures") return null; // legacy selection rules
    return c.atoms.some((a) => {
      const box = atomBox(c,a);
      const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
      const dx = x-box.x, dy = y-box.y;
      return Math.abs(dx*cos+dy*sin) <= a.w/2+slack && Math.abs(-dx*sin+dy*cos) <= a.h/2+slack;
    });
  };

  /** Carry: the prop follows the target (centre, px), arriving at the next step. */
  const carry = (id: number, x: number, y: number, angle?: number): void => {
    const prop = get(id);
    if (prop.mode !== "carried") {
      // Hollow shells retain real cargo contacts while carried and tilted.
      // Their translation and spin are already bounded below. Everything
      // else follows the hand without pushing, dragging or waking debris.
      maskOf(prop, fixtureBody(id) ? GROUP_PROP : MASK_CARRIED);
      prop.mode = "carried";
      prop.body.setBullet(false);
      prop.body.setType("kinematic");
      prop.body.setAngularVelocity(0);
    }
    const c = prop.body.getPosition();
    const vx = (m(x) - c.x) / FIXED_DT, vy = (m(y) - c.y) / FIXED_DT;
    const speed = px(Math.hypot(vx,vy));
    const share = PREVIEW && compounds.get(id)?.assembly.geometry === "fixtures" && speed > 600 ? 600 / speed : 1;
    prop.body.setLinearVelocity({ x:vx*share, y:vy*share });
    // Explicit tilt is continuous kinematic rotation, not setting contents'
    // poses. The ordinary carry call stops rotation exactly as before.
    const delta = angle === undefined || !Number.isFinite(angle) ? 0 : Math.atan2(Math.sin(angle - prop.body.getAngle()), Math.cos(angle - prop.body.getAngle()));
    const spinCap = opts.pieces?.maxSpinRadS;
    const limit = spinCap !== undefined && Number.isFinite(spinCap) && spinCap > 0 ? spinCap : 8;
    prop.body.setAngularVelocity(Math.max(-limit, Math.min(limit, delta / FIXED_DT)));
    prop.body.setAwake(true);
  };

  /** Throw: a dynamic bullet with the velocity (px/s), capped, plus a seeded spin. */
  const throwProp = (id: number, vx: number, vy: number): void => {
    const prop = get(id);
    const speed = Math.hypot(vx, vy);
    const k = speed > speedCapPx ? speedCapPx / speed : 1;
    prop.mode = "flying";
    maskOf(prop, MASK_ALL);
    prop.body.setType("dynamic");
    prop.body.setBullet(true);
    prop.body.setLinearVelocity({ x: m(vx * k), y: m(vy * k) });
    prop.body.setAngularVelocity((rng() * 2 - 1) * physics.throwSpin);
    prop.body.setAwake(true);
  };

  /** Put down (ADR-024, decision 1): a dynamic prop at (x, y) px, still and upright (or at `angle`), to rest where it's placed. */
  const placeProp = (id: number, x: number, y: number, angle = 0): void => {
    const prop = get(id);
    prop.mode = "flying";
    maskOf(prop, MASK_ALL);
    prop.body.setType("dynamic");
    prop.body.setBullet(false);
    prop.body.setTransform({ x: m(x), y: m(y) }, angle);
    prop.body.setLinearVelocity({ x: 0, y: 0 });
    prop.body.setAngularVelocity(0);
    prop.body.setAwake(true);
    posesAtStepStart.delete(id);
  };

  /** Heal or drop: the prop leaves the simulation. */
  const removeProp = (id: number): void => {
    const prop = get(id);
    world.destroyBody(prop.body);
    props.delete(id);
    compounds.delete(id);
    contactLoads.delete(id);
    sensorMeets.delete(id);
    posesAtStepStart.delete(id);
    velocityAtStepStart.delete(id);
    lastHit.delete(id);
    for (let i = hits.length - 1; i >= 0; i--) if (hits[i]!.prop === id) hits.splice(i, 1);
  };

  /**
   * The abort path (finding 1): a loose compound the host couldn't publish is welded
   * back where it came from, every atom attached at its home pose, the same id, no
   * longer a prop. False for anything else. A guard and for failure injection: the gate
   * makes it no normal outcome.
   */
  const reattach = (id: number): boolean => {
    const c = compounds.get(id);
    if (!c || !c.loose) return false;
    props.delete(id);
    contactLoads.delete(id);
    sensorMeets.delete(id);
    posesAtStepStart.delete(id);
    velocityAtStepStart.delete(id);
    lastHit.delete(id);
    for (let i = hits.length - 1; i >= 0; i--) if (hits[i]!.prop === id) hits.splice(i, 1);
    const home = recentre(c.atoms.map((a) => ({ ...a, lx: a.hx, ly: a.hy, attached: true })));
    c.loose = false;
    c.atoms = home.atoms;
    c.body.setBullet(false);
    c.body.setType("static");
    c.body.setTransform({ x: m(home.cx), y: m(home.cy) }, 0);
    c.body.setLinearVelocity({ x: 0, y: 0 });
    c.body.setAngularVelocity(0);
    buildFixtures(c);
    return true;
  };

  /** A rescan's new level (Section 5.5): walls now, static bodies at the next step. */
  const setLevel = (next: Level): void => {
    level = next;
    holesSeen = level.holesVersion();
    for (const body of statics.values()) world.destroyBody(body);
    statics.clear();
    platformSpans.clear();
    world.destroyBody(walls);
    walls = makeWalls();
    for (const prop of props.values()) prop.body.setAwake(true); // the ground under it may have moved
  };

  /** One fixed step of 1/60 s. */
  const step = (g?: FractureGate): void => {
    open(g);
    stepCount++;
    syncStatics();
    // A carried prop has to stop where it was taken to: its velocity holds for one step only.
    for (const prop of props.values()) {
      const c = prop.body.getPosition();
      posesAtStepStart.set(prop.id, { now: { x: px(c.x), y: px(c.y), angle: prop.body.getAngle() }, prev: posesAtStepStart.get(prop.id)?.now });
      const v = prop.body.getLinearVelocity();
      const center = prop.body.getWorldCenter();
      velocityAtStepStart.set(prop.id, { x: px(v.x), y: px(v.y), omega: prop.body.getAngularVelocity(),
        cx: px(center.x), cy: px(center.y) });
    }
    world.step(FIXED_DT, VELOCITY_ITERATIONS, POSITION_ITERATIONS);
    strikeWithProps();
    fractureLoose();
    // Limit physical angular velocity, not just the drawn angle. The same
    // contact pose is used for collisions and rendering; other props are unchanged.
    const spinCap = opts.pieces?.maxSpinRadS;
    if (spinCap !== undefined && Number.isFinite(spinCap) && spinCap > 0) {
      for (const c of compounds.values()) if (c.loose) {
        const spin = c.body.getAngularVelocity();
        if (Math.abs(spin) > spinCap) c.body.setAngularVelocity(Math.sign(spin) * spinCap);
      }
    }
    for (const prop of props.values()) {
      if (prop.mode !== "carried" && prop.body.isAwake()) catchOnLine(prop);
    }
    for (const prop of props.values()) {
      if (prop.mode === "carried") { prop.body.setLinearVelocity({ x: 0, y: 0 }); prop.body.setAngularVelocity(0); }
      else prop.mode = prop.body.isAwake() ? "flying" : "resting"; // a resting prop another one knocks flies again
    }
  };

  /** Half the bounds of a w × h box turned by `angle`. */
  const halfBounds = (w: number, h: number, angle: number) => {
    const c = Math.abs(Math.cos(angle));
    const sn = Math.abs(Math.sin(angle));
    return { hw: (w * c + h * sn) / 2, hh: (w * sn + h * c) / 2 };
  };

  /**
   * The upper edge of a w × h box centred at (x, y), turned by `angle`: left to right
   * through its highest corner (ADR-024, decision 3). Level, it's the top side.
   */
  const upperEdge = (x: number, y: number, w: number, h: number, angle: number): (readonly [number, number])[] => {
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    if (Math.abs(sn) < 1e-9 || Math.abs(c) < 1e-9) {
      const { hw, hh } = halfBounds(w, h, angle);
      return [
        [x - hw, y - hh],
        [x + hw, y - hh],
      ];
    }
    const corners = ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const).map(
      ([u, v]) => [x + u * c - v * sn, y + u * sn + v * c] as const,
    );
    const left = corners.reduce((a, b) => (b[0] < a[0] ? b : a));
    const right = corners.reduce((a, b) => (b[0] > a[0] ? b : a));
    const high = corners.reduce((a, b) => (b[1] < a[1] ? b : a));
    return [left, high, right];
  };

  /** Every uncarried prop's upper edge, in id order (a carried prop isn't a surface). */
  const surfaces = (): PropSurface[] => {
    const out: PropSurface[] = [];
    for (const prop of [...props.values()].sort((a, b) => a.id - b.id)) {
      if (prop.mode === "carried") continue;
      const compound = compounds.get(prop.id);
      if (PREVIEW && compound?.assembly.geometry === "fixtures") {
        note("ww-preview-sim-fixtures");
        const pose = posesAtStepStart.get(prop.id)?.now;
        for (const atom of compound.atoms) {
          const box = atomBox(compound, atom);
          const previous = pose ? {
            x: pose.x + atom.lx * Math.cos(pose.angle) - atom.ly * Math.sin(pose.angle),
            y: pose.y + atom.lx * Math.sin(pose.angle) + atom.ly * Math.cos(pose.angle),
            angle: pose.angle,
          } : box;
          const v = prop.body.getLinearVelocityFromWorldPoint({ x:m(box.x), y:m(box.y) });
          out.push({ id:prop.id, fixture:atom.key, edge:upperEdge(box.x,box.y,box.w,box.h,box.angle),
            previousEdge:upperEdge(previous.x,previous.y,box.w,box.h,previous.angle),
            dx:box.x-previous.x, dy:box.y-previous.y, vx:px(v.x), vy:px(v.y) });
        }
        continue;
      }
      const c = prop.body.getPosition();
      const v = prop.body.getLinearVelocity();
      const x = px(c.x);
      const y = px(c.y);
      const start = posesAtStepStart.get(prop.id)?.now ?? { x, y, angle: prop.body.getAngle() };
      out.push({ id: prop.id, edge: upperEdge(x, y, prop.w, prop.h, prop.body.getAngle()),
        previousEdge: upperEdge(start.x, start.y, prop.w, prop.h, start.angle),
        dx: x - start.x, dy: y - start.y, vx: px(v.x), vy: px(v.y) });
    }
    return out;
  };

  /** The wizard landing on a prop: a small downward impulse (px/s of speed it had), so it wobbles. */
  const push = (id: number, speed: number): void => {
    const prop = props.get(id);
    if (!prop || prop.mode === "carried" || !prop.body.isDynamic()) return;
    const dv = Math.min(speed, PUSH_MAX_PX_S) * PUSH_SHARE;
    const mass = prop.body.getMass();
    prop.body.applyLinearImpulse({ x: 0, y: m(dv) * mass }, prop.body.getWorldCenter(), true);
  };

  const state = (prop: Prop): PropState => {
    const c = prop.body.getPosition();
    const v = prop.body.getLinearVelocity();
    return {
      id: prop.id,
      kind: prop.kind,
      x: px(c.x),
      y: px(c.y),
      w: prop.w,
      h: prop.h,
      angle: prop.body.getAngle(),
      vx: px(v.x),
      vy: px(v.y),
      mode: prop.mode,
      sleeping: !prop.body.isAwake(),
    };
  };

  /**
   * Who holds whom up (A2): every touching contact between two props whose normal points
   * up into one of them, as [lower, upper] ids, in id order. From the solver's contacts,
   * never from boxes.
   */
  const supports = (): [number, number][] => {
    const idOf = new Map<Body, number>();
    for (const prop of props.values()) idOf.set(prop.body, prop.id);
    const out: [number, number][] = [];
    for (let c = world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching() || !c.isEnabled()) continue;
      const a = idOf.get(c.getFixtureA().getBody());
      const b = idOf.get(c.getFixtureB().getBody());
      if (a === undefined || b === undefined || a === b) continue;
      // The world manifold's normal points from A to B; down is +y on the page.
      const n = c.getWorldManifold(null)?.normal;
      if (!n) continue;
      if (n.y < -SUPPORT_NORMAL) out.push([a, b]);
      else if (n.y > SUPPORT_NORMAL) out.push([b, a]);
    }
    return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  };

  /** A prop's fixtures' bounds now (the union of their AABBs), page px. */
  const bounds = (id: number): { x: number; y: number; w: number; h: number } => {
    const body = get(id).body;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let f = body.getFixtureList(); f; f = f.getNext()) {
      const shape = f.getShape();
      // Planck pads a polygon's bounds by its skin radius: the body's own edge is inside it.
      const skin = shape.getRadius();
      for (let i = 0; i < shape.getChildCount(); i++) {
        const box = new AABB();
        shape.computeAABB(box, body.getTransform(), i);
        x0 = Math.min(x0, box.lowerBound.x + skin);
        y0 = Math.min(y0, box.lowerBound.y + skin);
        x1 = Math.max(x1, box.upperBound.x - skin);
        y1 = Math.max(y1, box.upperBound.y - skin);
      }
    }
    return { x: px(x0), y: px(y0), w: px(x1 - x0), h: px(y1 - y0) };
  };

  return {
    setLevel,
    addProp,
    supports,
    bounds,
    carry,
    fixtureAt,
    fixtureBody,
    throwProp,
    placeProp,
    removeProp,
    step,
    surfaces,
    push,
    addCompound,
    activateMatter,
    setSupportNetworks,
    setContainments,
    removeCompound,
    takeAtom,
    takeAtoms,
    takeCapacityDemand: () => {
      const demand = capacityDemand;
      capacityDemand = null;
      return demand;
    },
    reattach,
    strike,
    /** Every compound's atoms where they are now (attached or loose), by id. */
    atoms: atomsOf,
    /** Locate the same atom across regrouping, release, carrying and splits. */
    matterAt: (key: string): MatterState | null => {
      for (const c of compounds.values()) {
        const a = c.atoms.find((a) => a.key === key);
        if (!a) continue;
        const b = atomBox(c,a);
        const phase = !c.loose ? (a.attached ? "attached" : "suspended")
          : props.get(c.id)?.mode === "carried" ? "carried" : c.body.isAwake() ? "dynamic" : "settled";
        return { key:a.key,x:b.x,y:b.y,w:a.w,h:a.h,angle:b.angle,attached:a.attached,body:c.id,phase,
          ...(a.sourceSpan ? { sourceSpan:{ ...a.sourceSpan } } : {}) };
      }
      for (const p of props.values()) {
        if (p.matter?.key !== key) continue;
        const at=p.body.getPosition();
        return { key,body:p.id,x:px(at.x),y:px(at.y),w:p.w,h:p.h,angle:p.body.getAngle(),attached:false,
          phase:p.mode==="carried"?"carried":p.body.isAwake()?"dynamic":"settled",
          ...(p.matter.sourceSpan?{sourceSpan:{...p.matter.sourceSpan}}:{}) };
      }
      return null;
    },
    /** Stable-key connections still present in a compound (debug/tests). */
    bonds: (id: number): {a:string;b:string}[] => (compounds.get(id)?.bonds ?? []).map(({a,b})=>({a,b})),
    /** Compound ids, attached ones then loose ones, each in id order. */
    compounds: (): { attached: number[]; loose: number[] } => {
      const all = [...compounds.values()].sort((a, b) => a.id - b.id);
      return { attached: all.filter((c) => !c.loose).map((c) => c.id), loose: all.filter((c) => c.loose).map((c) => c.id) };
    },
    /** Live words now: attached atoms (against maxPieces), and compounds attached and loose. */
    pieceCount: () => ({ atoms: attachedAtomCount(), attached: [...compounds.values()].filter((c) => !c.loose).length, loose: [...compounds.values()].filter((c) => c.loose).length }),
    /** What happened to the live words since the last call, in order (and forgets it). */
    takeEvents: (): PieceEvent[] => pieceEvents.splice(0),
    /** How many dynamic or carried bodies there are (props and loose pieces). */
    propCount: (): number => props.size,
    /** Every prop, in id order. */
    props: (): PropState[] => [...props.values()].sort((a, b) => a.id - b.id).map(state),
    prop: (id: number): PropState => state(get(id)),
    mass: (id: number): number => {
      const prop = get(id);
      const c = compounds.get(id);
      if (c && prop.body.isKinematic()) return c.atoms.reduce((s, a) => s + a.mass, 0);
      return prop.body.isKinematic() ? prop.w * prop.h * physics.density[prop.kind] / (PX_PER_M * PX_PER_M) : prop.body.getMass();
    },
    /** The hits since the last call, in the order they happened (and forgets them). */
    takeHits: (): Hit[] => hits.splice(0),
    /** Static bodies alive now, and how many the props wanted before the cap. */
    statics: () => ({ alive: statics.size, wanted: staticsWanted }),
    speedCapPx,
    /** The preview paths that ran ("ww-preview-sim-<kind>"), sorted: always empty in a p1 build. */
    previewPaths: (): string[] => [...previewRan].sort(),
  };
};

export type Physics = ReturnType<typeof createPhysics>;
