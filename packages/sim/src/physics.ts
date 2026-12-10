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
import { Box, Edge, World, type Body, type Contact, type Fixture } from "planck";
import type { PropKind, PropPhysics } from "@webwiz/content";
import { SPEED_CAP_EM_S } from "@webwiz/protocol";
import type { Level } from "./level.js";
import { FIXED_DT, type PropSurface } from "./world.js";

export const PX_PER_M = 32;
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

export type NewProp = { kind: PropKind; x: number; y: number; w: number; h: number };

type Geometry = { kind: "platform" | "solid" | "wall"; id: number; /** A platform piece's span (holes cut platforms, ADR-023). */ x0?: number; x1?: number };
type PropData = { prop: number };

export type PhysicsOptions = {
  level: Level;
  physics: PropPhysics;
  /** Gravity, px/s² (the wizard's, so props and wizard fall alike). */
  gravityPx: number;
  /** The seeded generator (CLAUDE.md rule 3). */
  rng: () => number;
};

export const createPhysics = (opts: PhysicsOptions) => {
  const { physics, rng } = opts;
  let level = opts.level;
  const world = new World({ gravity: { x: 0, y: m(opts.gravityPx) }, allowSleep: true });
  const speedCapPx = Math.min(physics.throwSpeedMax, SPEED_CAP_EM_S * level.contentEmPx);

  type Prop = { id: number; kind: PropKind; w: number; h: number; body: Body; mode: PropMode };
  const props = new Map<number, Prop>();
  let nextId = 1;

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
    const now: Pose = { x: px(body.getPosition().x), y: px(body.getPosition().y), angle: body.getAngle() };
    const poses = posesAtStepStart.get(prop.id);
    let from = poses?.now;
    if (from && from.x === now.x && from.y === now.y && from.angle === now.angle) from = poses?.prev; // begun before this step moved anything
    const x0 = geo.x0 ?? platform.x0;
    const x1 = geo.x1 ?? platform.x1;
    const t = from ? entryTime(from, now, prop.w, prop.h, x0, x1) : 1;
    const at: Pose = from ? { x: lerp(from.x, now.x, t), y: lerp(from.y, now.y, t), angle: lerp(from.angle, now.angle, t) } : now;
    const bottom = lowestPointOverPx(at, prop.w, prop.h, x0, x1);
    return bottom === null || bottom <= platform.y + ONE_WAY_TOLERANCE_PX;
  };
  type Pose = { x: number; y: number; angle: number };
  /** Each prop's pose when the current step began, and when the one before began. */
  const posesAtStepStart = new Map<number, { now: Pose; prev: Pose | undefined }>();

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
    if (geo.kind === "platform") {
      const p = level.platforms[geo.id];
      if (!p || top !== true || px(v.y) < physics.hitSpeedMin) return;
      pushHit({ prop: prop.id, on: "platform", id: p.id, blockId: p.blockId, x: clamp(cx, p.x0, p.x1), y: p.y, speed: px(v.y) });
    } else if (geo.kind === "solid") {
      const s = level.solids[geo.id];
      if (!s) return;
      // The nearest point of the solid's box, and the speed along the line to it.
      const x = clamp(cx, s.x, s.x + s.w);
      const y = clamp(cy, s.y, s.y + s.h);
      const d = Math.hypot(x - cx, y - cy);
      const speed = d > 0 ? (px(v.x) * (x - cx) + px(v.y) * (y - cy)) / d : Math.hypot(px(v.x), px(v.y));
      if (speed < physics.hitSpeedMin) return;
      pushHit({ prop: prop.id, on: "solid", id: s.id, blockId: s.blockId, x, y, speed });
    }
  };

  world.on("begin-contact", (contact: Contact) => {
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
    // Holes changed (ADR-023): platform bodies are rebuilt from their pieces, and props wake.
    if (level.holesVersion() !== holesSeen) {
      holesSeen = level.holesVersion();
      for (const [key, body] of statics) {
        if (!key.startsWith("platform:")) continue;
        world.destroyBody(body);
        statics.delete(key);
      }
      for (const prop of props.values()) if (prop.mode !== "carried") prop.body.setAwake(true);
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
      }
    }
    for (const key of [...wanted].sort()) {
      if (statics.has(key)) continue;
      const [kind, idText] = key.split(":") as ["platform" | "solid", string];
      const id = Number(idText);
      const body = world.createBody({ type: "static" });
      if (kind === "platform") {
        const p = level.platforms[id]!;
        for (const [x0, x1] of level.piecesOf(p)) {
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

  /** A new carried prop at its spot (centre, px), or null when maxDynamicProps are out. */
  const addProp = (p: NewProp): number | null => {
    if (props.size >= physics.maxDynamicProps) return null;
    if (!(p.w > 0 && p.h > 0)) throw new Error("addProp: w and h must be positive");
    const id = nextId++;
    const body = world.createBody({ type: "kinematic", position: { x: m(p.x), y: m(p.y) }, allowSleep: true });
    body.createFixture(new Box(m(p.w / 2), m(p.h / 2)), {
      density: physics.density[p.kind], // mass = area × density (Section 5.8)
      friction: physics.friction,
      restitution: physics.restitution,
      userData: { prop: id } satisfies PropData,
    });
    props.set(id, { id, kind: p.kind, w: p.w, h: p.h, body, mode: "carried" });
    return id;
  };

  const get = (id: number) => {
    const prop = props.get(id);
    if (!prop) throw new Error(`no prop ${id}`);
    return prop;
  };

  /** Carry: the prop follows the target (centre, px), arriving at the next step. */
  const carry = (id: number, x: number, y: number): void => {
    const prop = get(id);
    if (prop.mode !== "carried") {
      prop.mode = "carried";
      prop.body.setBullet(false);
      prop.body.setType("kinematic");
      prop.body.setAngularVelocity(0);
    }
    const c = prop.body.getPosition();
    prop.body.setLinearVelocity({ x: (m(x) - c.x) / FIXED_DT, y: (m(y) - c.y) / FIXED_DT });
    prop.body.setAwake(true);
  };

  /** Throw: a dynamic bullet with the velocity (px/s), capped, plus a seeded spin. */
  const throwProp = (id: number, vx: number, vy: number): void => {
    const prop = get(id);
    const speed = Math.hypot(vx, vy);
    const k = speed > speedCapPx ? speedCapPx / speed : 1;
    prop.mode = "flying";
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
    posesAtStepStart.delete(id);
    lastHit.delete(id);
    for (let i = hits.length - 1; i >= 0; i--) if (hits[i]!.prop === id) hits.splice(i, 1);
  };

  /** A rescan's new level (Section 5.5): walls now, static bodies at the next step. */
  const setLevel = (next: Level): void => {
    level = next;
    holesSeen = level.holesVersion();
    for (const body of statics.values()) world.destroyBody(body);
    statics.clear();
    world.destroyBody(walls);
    walls = makeWalls();
    for (const prop of props.values()) prop.body.setAwake(true); // the ground under it may have moved
  };

  /** One fixed step of 1/60 s. */
  const step = (): void => {
    stepCount++;
    syncStatics();
    // A carried prop has to stop where it was taken to: its velocity holds for one step only.
    for (const prop of props.values()) {
      const c = prop.body.getPosition();
      posesAtStepStart.set(prop.id, { now: { x: px(c.x), y: px(c.y), angle: prop.body.getAngle() }, prev: posesAtStepStart.get(prop.id)?.now });
    }
    world.step(FIXED_DT, VELOCITY_ITERATIONS, POSITION_ITERATIONS);
    for (const prop of props.values()) {
      if (prop.mode !== "carried" && prop.body.isAwake()) catchOnLine(prop);
    }
    for (const prop of props.values()) {
      if (prop.mode === "carried") prop.body.setLinearVelocity({ x: 0, y: 0 });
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
      const c = prop.body.getPosition();
      const v = prop.body.getLinearVelocity();
      const x = px(c.x);
      const y = px(c.y);
      const start = posesAtStepStart.get(prop.id)?.now ?? { x, y, angle: 0 };
      out.push({ id: prop.id, edge: upperEdge(x, y, prop.w, prop.h, prop.body.getAngle()), dx: x - start.x, dy: y - start.y, vx: px(v.x), vy: px(v.y) });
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

  return {
    setLevel,
    addProp,
    carry,
    throwProp,
    placeProp,
    removeProp,
    step,
    surfaces,
    push,
    /** Every prop, in id order. */
    props: (): PropState[] => [...props.values()].sort((a, b) => a.id - b.id).map(state),
    prop: (id: number): PropState => state(get(id)),
    mass: (id: number): number => {
      const prop = get(id);
      return prop.body.isKinematic() ? prop.w * prop.h * physics.density[prop.kind] / (PX_PER_M * PX_PER_M) : prop.body.getMass();
    },
    /** The hits since the last call, in the order they happened (and forgets them). */
    takeHits: (): Hit[] => hits.splice(0),
    /** Static bodies alive now, and how many the props wanted before the cap. */
    statics: () => ({ alive: statics.size, wanted: staticsWanted }),
    speedCapPx,
  };
};

export type Physics = ReturnType<typeof createPhysics>;
