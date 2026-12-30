// Jay (ADR-029, decisions 2–4): one kinematic body that follows the controller, meets only
// dynamic matter, and reports what it touched after each step. The solver never moves him:
// the controller reads the report one step later (decision 3).
import { Box, type Body, type Contact, type Fixture } from "planck";
import type { JayMatter } from "@webwiz/content";
import { FIXED_DT, type JayBody, type JayContact } from "../world.js";
import { type Host, type Prop, GROUP_JAY, GROUP_PROP, m, px, type PhysicsOptions, type PropData } from "./host.js";

/** A body comes at him only faster than this, px/s: a resting one reads ±1e-9 from the solver. */
const COMING_PX_S = 1;
/**
 * His body's speed below this is rest, px/s: Planck's linear sleep tolerance (0.01 m/s). The
 * controller can report a hair of speed while he stands still on a prop; given to his body, the
 * solver moved it, setJay teleported it back, and Planck wakes what it teleports and what
 * touches it, so a piece leaning on him never slept (the B4 settle flake).
 */
const REST_PX_S = px(0.01);
/** Positions closer than this are the same place for his body, m (1e-6 px). */
const SAME_M = m(1e-6);
/** The pushed chain holds at most this many bodies; more is blocked (ADR-029 decision 6, amended). */
const MAX_CHAIN = 32;
/** How long a report's chain mass stands for the pre-solve, steps: the controller's strain grace (15). */
const CHAIN_MEMORY_STEPS = 15;
/** A body overlaps his box by more than this both ways to be inside him, m (touching is not inside). */

/**
 * Triage ruling 4: the depth a pushed corner may go into stone, px. Planck's contact skin (its
 * linear slop, 0.005 m) plus 0.5 px. A row ahead of him that would come nearer stone than this
 * in the step is blocked.
 */
const STONE_SKIN_PX = px(0.005) + 0.5;
/** Bodies one push reaches through, at most: a longer row is judged on its first ones. */
const CHAIN_MAX = 64;

export const installJay = (host: Host, opts: PhysicsOptions): void => {
  host.jayMatter = opts.jay ?? null;
  const cosSupport = () => (opts.maxSlopeDeg !== undefined ? Math.cos((opts.maxSlopeDeg * Math.PI) / 180) : 1);
  /** The six values can change while he plays (the playtest panel); a game without them has no body for him. */
  host.setJayMatter = (next: JayMatter): void => {
    if (host.jayMatter) host.jayMatter = next;
  };
  const isJay = (f: Fixture) => f.getBody() === host.jay;
  host.isJayContact = (c: Contact): boolean => host.jay !== null && (isJay(c.getFixtureA()) || isJay(c.getFixtureB()));
  /** The contact's normal from the other body into him, or null while it has no manifold. */
  const normalIntoJay = (c: Contact): { x: number; y: number } | null => {
    if (c.getManifold().pointCount === 0) return null;
    const wm = c.getWorldManifold(null);
    if (!wm) return null;
    const sign = isJay(c.getFixtureA()) ? -1 : 1; // the manifold's normal points from A to B
    return { x: sign * wm.normal.x, y: sign * wm.normal.y };
  };
  /**
   * How fast the body comes at him where they touch: its surface's velocity there, px/s along the
   * normal into him (negative: moving away). His own motion is left out: landing on a still body is support.
   */
  const closing = (c: Contact, body: Body, n: { x: number; y: number }): number => {
    const wm = c.getWorldManifold(null);
    const count = c.getManifold().pointCount;
    if (!wm || count === 0) return Infinity;
    let worst = -Infinity;
    for (let i = 0; i < count; i++) {
      const v = body.getLinearVelocityFromWorldPoint(wm.points[i]!);
      worst = Math.max(worst, px(v.x) * n.x + px(v.y) * n.y);
    }
    return worst;
  };
  const otherOf = (c: Contact) => (isJay(c.getFixtureA()) ? c.getFixtureB() : c.getFixtureA());
  const propOf = (f: Fixture) => {
    const d = f.getUserData() as PropData | null;
    return d !== null && "prop" in d ? { d, prop: host.props.get(d.prop) } : null;
  };

  /**
   * The pushed chain from the body he touches, pushing along `dir` (−1 or 1) (ADR-029 decision
   * 6, amended): the body, every dynamic body a member presses on in the push direction (the
   * contact's normal from the member within 45° of it), and every body riding on a member. Its
   * mass, or Infinity when it is blocked: it reaches static matter (a solid, a wall, a line's
   * end), a held body, or more than MAX_CHAIN bodies. Walked in matter-key order, so the same
   * world gives the same chain. Dormant islands need no count of their own: wakeNear wakes an
   * island an awake body comes within wakeMarginPx of before the solve, so a chain meets the
   * island's bodies, which carry its recorded mass (ADR-030, decision 6).
   */
  const chainMass = (start: Body, dir: number): number => {
    const seen = new Set<Body>([start]);
    const queue: Body[] = [start];
    let kg = 0;
    while (queue.length > 0) {
      const body = queue.shift()!;
      kg += body.getMass();
      const next: { key: string; body: Body }[] = [];
      for (let e = body.getContactList(); e; e = e.next ?? null) {
        const c = e.contact;
        if (!c.isTouching() || !c.isEnabled() || c.getManifold().pointCount === 0) continue;
        const fa = c.getFixtureA(), fb = c.getFixtureB();
        if (fa.isSensor() || fb.isSensor()) continue;
        const mine = fa.getBody() === body ? fa : fb;
        const other = mine === fa ? fb : fa;
        const ob = other.getBody();
        if (ob === host.jay || seen.has(ob)) continue;
        const wm = c.getWorldManifold(null);
        if (!wm) continue;
        const sign = mine === fa ? 1 : -1; // the manifold's normal points from A to B: here, from this member to the other
        const nx = sign * wm.normal.x, ny = sign * wm.normal.y;
        const ahead = Math.abs(nx) >= Math.abs(ny) && Math.sign(nx) === dir;
        const riding = -ny > Math.abs(nx); // the other is on top of this member
        if (!ahead && !riding) continue;
        const data = other.getUserData() as PropData | null;
        const prop = data !== null && typeof data === "object" && "prop" in data ? host.props.get(data.prop) : undefined;
        const key = prop ? data!.fixtureAtom ?? `prop:${prop.id}` : "";
        if (!prop || !ob.isDynamic()) {
          if (ahead) return Infinity; // static matter ahead holds the row
          continue; // nothing to carry on top
        }
        if (prop.mode === "carried") {
          if (ahead) return Infinity;
          continue;
        }
        next.push({ key, body: ob });
      }
      next.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      for (const n of next) {
        if (seen.has(n.body)) continue;
        seen.add(n.body);
        if (seen.size > MAX_CHAIN) return Infinity;
        queue.push(n.body);
      }
    }
    return kg;
  };
  /**
   * Each prop's chain mass when a report last found him beside it, and that step, for the
   * pre-solve: a blocked or heavy chain he strains against touches him only now and then (he
   * stops, so the contact can lapse), and must not get one free shove each time it comes back.
   */
  const lastChain = new Map<number, { kg: number; step: number }>();
  const chainOf = (id: number): number | undefined => {
    const c = lastChain.get(id);
    return c && host.stepCount - c.step <= CHAIN_MEMORY_STEPS ? c.kg : undefined;
  };

  /** Where his body is this step: the controller's box, moving at its velocity. Null removes him. */
  host.setJay = (b: JayBody | null): void => {
    if (!host.jayMatter) return;
    if (b === null) {
      if (host.jay) host.world.destroyBody(host.jay);
      host.jay = null;
      host.jaySize = null;
      return;
    }
    if (!host.jay) host.jay = host.world.createBody({ type: "kinematic", position: { x: m(b.x), y: m(b.y) }, fixedRotation: true });
    const body: Body = host.jay;
    if (!host.jaySize || host.jaySize.w !== b.w || host.jaySize.h !== b.h) {
      // A crouch changes his box: the body keeps its place, with a new fixture.
      for (let f = body.getFixtureList(); f; ) { const next = f.getNext(); body.destroyFixture(f); f = next; }
      body.createFixture(new Box(m(b.w / 2), m(b.h / 2)), { friction: 0, filterCategoryBits: GROUP_JAY, filterMaskBits: GROUP_PROP, userData: { jay: true } });
      host.jaySize = { w: b.w, h: b.h };
    }
    // Planck wakes a body it teleports, and every prop touching an awake body stays awake: move
    // him only when he is somewhere else, so a prop resting against him still in place can sleep.
    const at = body.getPosition();
    if (Math.abs(at.x - m(b.x)) > SAME_M || Math.abs(at.y - m(b.y)) > SAME_M) body.setTransform({ x: m(b.x), y: m(b.y) }, 0);
    const v = body.getLinearVelocity();
    const want = Math.hypot(b.vx, b.vy) < REST_PX_S ? { x: 0, y: 0 } : { x: m(b.vx), y: m(b.vy) };
    if (v.x !== want.x || v.y !== want.y) body.setLinearVelocity(want);
    host.jayVelocity = { x: b.vx, y: b.vy };
  };

  /**
   * Before the solver: a body under him that supports him (decision 5: the normal within the
   * support angle of up, not held, and resting or closing on him slower than supportSpeed) takes
   * his weight, not a kinematic shove, so the contact is off. Everything else meets him as a body.
   * Closing speed is the surface's own velocity where it meets him, along the normal into him,
   * not its centre's speed: a body flung up at his feet comes at him and hits him, while one he
   * rides as it tips or drops away doesn't, and still holds him up. Were its contact on, his
   * kinematic body (infinite mass) would drive it into whatever is under it (T6).
   */
  /**
   * Whether the row he pushes from `start` along `d` (unit) is held by stone (ruling 4): one of
   * the bodies it touches onward along `d`, or `start` itself, would reach a Level solid or the
   * page's edge within this step's push (`speed` px/s) plus the skin. Read from the geometry
   * itself, before the solver, so the blocked push never reaches the row.
   */
  const chainBlocked = (start: Prop, d: { x: number; y: number }, speed: number): boolean => {
    const reach = speed * FIXED_DT + STONE_SKIN_PX;
    const seen = new Set<number>([start.id]);
    const queue: Prop[] = [start];
    while (queue.length) {
      const p = queue.shift()!;
      const b = host.bounds(p.id);
      // Ahead of it by `reach` along d, 1 px inside its other sides: what it rests on or brushes is not ahead.
      const x0 = b.x + Math.min(0, d.x * reach) + (Math.abs(d.x) < 0.5 ? 1 : 0);
      const x1 = b.x + b.w + Math.max(0, d.x * reach) - (Math.abs(d.x) < 0.5 ? 1 : 0);
      const y0 = b.y + Math.min(0, d.y * reach) + (Math.abs(d.y) < 0.5 ? 1 : 0);
      const y1 = b.y + b.h + Math.max(0, d.y * reach) - (Math.abs(d.y) < 0.5 ? 1 : 0);
      if (x0 < 0 || x1 > host.level.width) return true;
      for (const s of host.level.solidsIn(x0, y0, x1, y1)) if (s.x < x1 && s.x + s.w > x0 && s.y < y1 && s.y + s.h > y0) return true;
      if (seen.size >= CHAIN_MAX) continue;
      for (let e = p.body.getContactList(); e; e = e.next ?? null) {
        const k = e.contact;
        if (!k.isTouching() || !k.isEnabled()) continue;
        const mine = k.getFixtureA().getBody() === p.body;
        const far = propOf(mine ? k.getFixtureB() : k.getFixtureA());
        if (!far?.prop || seen.has(far.prop.id) || far.prop.plane !== "play") continue;
        const wm = k.getWorldManifold(null);
        if (!wm || k.getManifold().pointCount === 0) continue;
        const s = mine ? 1 : -1; // the manifold's normal points from A to B: from p to the next one
        if (s * (wm.normal.x * d.x + wm.normal.y * d.y) < 0.5) continue;
        seen.add(far.prop.id);
        queue.push(far.prop);
      }
    }
    return false;
  };

  host.jayPreSolve = (c: Contact): void => {
    const jay = host.jayMatter;
    if (!jay) return;
    const other = propOf(otherOf(c));
    const n = normalIntoJay(c);
    if (!other?.prop || !n) return;
    const v = other.prop.body.getLinearVelocity();
    const slow = other.prop.mode === "resting" || closing(c, other.prop.body, n) < jay.supportSpeed;
    if (-n.y >= cosSupport() && slow) return c.setEnabled(false);
    // A body too heavy to move (decision 6) doesn't move when he walks into it: he meets it
    // in the report and the controller stops him, so he is inside it by at most one step's
    // motion (decision 3). It still meets him as a body when it is the one coming at him.
    const heavy = (chainOf(other.prop.id) ?? other.prop.body.getMass()) > jay.strainFactor * jay.pushMassKg;
    const his = host.jayVelocity.x * -n.x + host.jayVelocity.y * -n.y;
    const its = px(v.x) * n.x + px(v.y) * n.y;
    if (heavy && his > 0 && its <= COMING_PX_S) return c.setEnabled(false);
    // A row held by stone (ruling 4) is the same: his push is off in this step's solve, so no
    // corner is driven into the stone, and the controller finds it doesn't give and stops him.
    if (his > 0 && its <= COMING_PX_S && other.prop.plane === "play" && chainBlocked(other.prop, { x: -n.x, y: -n.y }, his)) {
      c.setEnabled(false);
      host.jayBlocked.add(c);
    }
  };

  /** After the solver: each body touching him, its normal into him and the step's normal impulse, by matter key. */
  host.jayContacts = (): JayContact[] => {
    const out: JayContact[] = [];
    for (const [id, c] of lastChain) if (host.stepCount - c.step > CHAIN_MEMORY_STEPS) lastChain.delete(id);
    if (!host.jay) return out;
    for (let e = host.jay.getContactList(); e; e = e.next ?? null) {
      const c = e.contact;
      if (!c.isTouching()) continue;
      const other = propOf(otherOf(c));
      const n = normalIntoJay(c);
      if (!other?.prop || !n) continue;
      const { d, prop } = other;
      const start = host.velocityAtStepStart.get(prop.id);
      const now = prop.body.getLinearVelocity();
      const velocity = start ? { x: start.x, y: start.y } : { x: px(now.x), y: px(now.y) };
      // Beside him (the normal more across than up or down): what he would push weighs as the chain.
      const across = Math.abs(n.x) >= Math.abs(n.y) && prop.mode !== "carried";
      const pushKg = across ? chainMass(prop.body, n.x > 0 ? -1 : 1) : prop.body.getMass();
      if (across) lastChain.set(prop.id, { kg: pushKg, step: host.stepCount });
      out.push({
        key: d.fixtureAtom ?? `prop:${prop.id}`,
        id: prop.id,
        ...(d.fixtureAtom !== undefined ? { fixture: d.fixtureAtom } : {}),
        normal: n,
        impulse: c.isEnabled() ? (host.jayImpulses.get(c) ?? 0) : 0,
        velocity,
        after: { x: px(now.x), y: px(now.y) },
        relative: { x: velocity.x - host.jayVelocity.x, y: velocity.y - host.jayVelocity.y },
        massKg: prop.body.getMass(),
        pushKg,
        state: prop.mode === "carried" ? "held" : prop.mode === "resting" ? "resting" : "moving",
        ...(host.jayBlocked.has(c) ? { blocked: true as const } : {}),
      });
    }
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  };
};
