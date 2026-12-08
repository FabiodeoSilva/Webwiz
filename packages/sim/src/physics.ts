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
import { FIXED_DT } from "./world.js";

export const PX_PER_M = 32;
const VELOCITY_ITERATIONS = 8;
const POSITION_ITERATIONS = 3;
/** How far, in px, a prop's bottom may sit below a platform and still land on it (Planck's contact slop is ~0.3 px). */
const ONE_WAY_TOLERANCE_PX = 2;

const m = (px: number) => px / PX_PER_M;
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

export type NewProp = { kind: PropKind; x: number; y: number; w: number; h: number };

type Geometry = { kind: "platform" | "solid" | "wall"; id: number };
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
  const { level, physics, rng } = opts;
  const world = new World({ gravity: { x: 0, y: m(opts.gravityPx) }, allowSleep: true });
  const speedCapPx = Math.min(physics.throwSpeedMax, SPEED_CAP_EM_S * level.contentEmPx);

  type Prop = { id: number; kind: PropKind; w: number; h: number; body: Body; mode: PropMode };
  const props = new Map<number, Prop>();
  let nextId = 1;

  // The page's sides and bottom: always there, not counted against the cap.
  const walls = world.createBody({ type: "static" });
  const W = m(level.width);
  const H = m(level.height);
  const wall = (id: number, a: { x: number; y: number }, b: { x: number; y: number }) =>
    walls.createFixture(new Edge(a, b), { friction: physics.friction, userData: { kind: "wall", id } satisfies Geometry });
  wall(0, { x: 0, y: 0 }, { x: 0, y: H });
  wall(1, { x: W, y: 0 }, { x: W, y: H });
  wall(2, { x: 0, y: H }, { x: W, y: H });

  /** Static bodies by "platform:id" / "solid:id". */
  const statics = new Map<string, Body>();
  let staticsWanted = 0;

  const geometryOf = (f: Fixture) => f.getUserData() as Geometry | PropData | null;
  const isProp = (d: Geometry | PropData | null): d is PropData => d !== null && "prop" in d;

  // One-way platforms: a contact counts only while the prop's bottom is at or above the platform.
  world.on("pre-solve", (contact: Contact) => {
    const a = geometryOf(contact.getFixtureA());
    const b = geometryOf(contact.getFixtureB());
    const [geo, propFixture] = isProp(a) ? [b, contact.getFixtureA()] : [a, contact.getFixtureB()];
    if (geo === null || isProp(geo) || geo.kind !== "platform") return;
    const platform = level.platforms[geo.id];
    if (!platform) return;
    const body = propFixture.getBody();
    const prop = props.get((propFixture.getUserData() as PropData).prop);
    if (!prop) return;
    const bottom = lowestPointOverPx(body, prop.w, prop.h, platform.x0, platform.x1);
    // Position only (Box2D's one-way sample): a prop rising past the line with its
    // bottom already above it is separating, so the contact pushes nothing. A
    // velocity test would flicker on the solver's ±1e-15 at rest and wake it.
    // Only the part over the line counts: a prop tipping at the line's end hangs a
    // corner past the end, below the line, while it still rests on it (slice 3f).
    if (bottom !== null && bottom > platform.y + ONE_WAY_TOLERANCE_PX) contact.setEnabled(false);
  });

  /** The prop's lowest point, px, among the parts of it between x0 and x1; null if none. */
  const lowestPointOverPx = (body: Body, w: number, h: number, x0: number, x1: number): number | null => {
    const c = body.getPosition();
    const cx = px(c.x);
    const cy = px(c.y);
    const cos = Math.cos(body.getAngle());
    const sin = Math.sin(body.getAngle());
    const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([u, v]) => [cx + u! * cos - v! * sin, cy + u! * sin + v! * cos] as const);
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

  /** Keeps static bodies for the Level geometry near props, in id order, up to the cap. */
  const syncStatics = () => {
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
        body.createFixture(new Edge({ x: m(p.x0), y: m(p.y) }, { x: m(p.x1), y: m(p.y) }), {
          friction: physics.friction,
          userData: { kind, id } satisfies Geometry,
        });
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

  /** Heal or drop: the prop leaves the simulation. */
  const removeProp = (id: number): void => {
    const prop = get(id);
    world.destroyBody(prop.body);
    props.delete(id);
  };

  /** One fixed step of 1/60 s. */
  const step = (): void => {
    syncStatics();
    // A carried prop has to stop where it was taken to: its velocity holds for one step only.
    world.step(FIXED_DT, VELOCITY_ITERATIONS, POSITION_ITERATIONS);
    for (const prop of props.values()) {
      if (prop.mode === "carried") prop.body.setLinearVelocity({ x: 0, y: 0 });
      else prop.mode = prop.body.isAwake() ? "flying" : "resting"; // a resting prop another one knocks flies again
    }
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
    addProp,
    carry,
    throwProp,
    removeProp,
    step,
    /** Every prop, in id order. */
    props: (): PropState[] => [...props.values()].sort((a, b) => a.id - b.id).map(state),
    prop: (id: number): PropState => state(get(id)),
    mass: (id: number): number => {
      const prop = get(id);
      return prop.body.isKinematic() ? prop.w * prop.h * physics.density[prop.kind] / (PX_PER_M * PX_PER_M) : prop.body.getMass();
    },
    /** Static bodies alive now, and how many the props wanted before the cap. */
    statics: () => ({ alive: statics.size, wanted: staticsWanted }),
    speedCapPx,
  };
};

export type Physics = ReturnType<typeof createPhysics>;
