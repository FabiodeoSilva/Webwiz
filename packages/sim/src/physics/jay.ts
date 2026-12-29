// Jay (ADR-029, decisions 2–4): one kinematic body that follows the controller, meets only
// dynamic matter, and reports what it touched after each step. The solver never moves him:
// the controller reads the report one step later (decision 3).
import { Box, type Body, type Contact, type Fixture } from "planck";
import type { JayMatter } from "@webwiz/content";
import type { JayBody, JayContact } from "../world.js";
import { type Host, GROUP_JAY, GROUP_PROP, m, px, type PhysicsOptions, type PropData } from "./host.js";

/** A body comes at him only faster than this, px/s: a resting one reads ±1e-9 from the solver. */
const COMING_PX_S = 1;
/**
 * His body's speed below this is rest, px/s. The controller can report a hair of speed while he
 * stands still on a prop; given to his body, the solver moved it, setJay teleported it back, and
 * Planck wakes what it teleports and what touches it, so a piece leaning on him never slept (the
 * B4 settle flake). It was Planck's linear sleep tolerance (0.01 m/s, 0.32 px/s), but standing on
 * a letter he rides it at about 0.35 px/s, and the two rock each other awake for good: 1 px/s is
 * still far below anything the eye sees (P2 exit, the pieces.spec.ts:144 flake).
 */
const REST_PX_S = 1;
/** Positions closer than this are the same place for his body, m (0.05 px: what a ride at REST_PX_S moves in 3 steps). */
const SAME_M = m(0.05);
/** A body overlaps his box by more than this both ways to be inside him, m (touching is not inside). */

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
    const heavy = other.prop.body.getMass() > jay.strainFactor * jay.pushMassKg;
    const his = host.jayVelocity.x * -n.x + host.jayVelocity.y * -n.y;
    const its = px(v.x) * n.x + px(v.y) * n.y;
    if (heavy && his > 0 && its <= COMING_PX_S) c.setEnabled(false);
  };

  /** After the solver: each body touching him, its normal into him and the step's normal impulse, by matter key. */
  host.jayContacts = (): JayContact[] => {
    const out: JayContact[] = [];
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
        state: prop.mode === "carried" ? "held" : prop.mode === "resting" ? "resting" : "moving",
      });
    }
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  };
};
