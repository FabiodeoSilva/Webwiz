// Jay (ADR-029, decisions 2–4): one kinematic body that follows the controller, meets only
// dynamic matter, and reports what it touched after each step. The solver never moves him:
// the controller reads the report one step later (decision 3).
import { AABB, Box, type Body, type Contact, type Fixture } from "planck";
import type { JayMatter } from "@webwiz/content";
import type { JayBody, JayContact } from "../world.js";
import { type Host, GROUP_JAY, GROUP_PROP, MASK_ALL, m, px, type PhysicsOptions, type PropData } from "./host.js";

/** A body comes at him only faster than this, px/s: a resting one reads ±1e-9 from the solver. */
const COMING_PX_S = 1;
/** Positions closer than this are the same place for his body, m (1e-6 px). */
const SAME_M = m(1e-6);
/** A body overlaps his box by more than this both ways to be inside him, m (touching is not inside). */
const INSIDE_M = m(1);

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
    if (v.x !== m(b.vx) || v.y !== m(b.vy)) body.setLinearVelocity({ x: m(b.vx), y: m(b.vy) });
    host.jayVelocity = { x: b.vx, y: b.vy };
  };

  /**
   * Before the solver: a body under him that supports him (decision 5: the normal within the
   * support angle of up, not held, resting or slower than supportSpeed) takes his weight, not a
   * kinematic shove, so the contact is off. Everything else meets him as a body.
   */
  host.jayPreSolve = (c: Contact): void => {
    const jay = host.jayMatter;
    if (!jay) return;
    const other = propOf(otherOf(c));
    const n = normalIntoJay(c);
    if (!other?.prop || !n) return;
    const v = other.prop.body.getLinearVelocity();
    const slow = other.prop.mode === "resting" || Math.hypot(px(v.x), px(v.y)) < jay.supportSpeed;
    if (-n.y >= cosSupport() && other.prop.mode !== "carried" && slow) return c.setEnabled(false);
    // A body too heavy to move (decision 6) doesn't move when he walks into it: he meets it
    // in the report and the controller stops him, so he is inside it by at most one step's
    // motion (decision 3). It still meets him as a body when it is the one coming at him.
    const heavy = other.prop.body.getMass() > jay.strainFactor * jay.pushMassKg;
    const his = host.jayVelocity.x * -n.x + host.jayVelocity.y * -n.y;
    const its = px(v.x) * n.x + px(v.y) * n.y;
    if (heavy && his > 0 && its <= COMING_PX_S) c.setEnabled(false);
  };

  /** The fixture's true box (the broad phase's is fattened by a few px). */
  const boxOf = (f: Fixture): AABB => {
    const out = new AABB();
    f.getShape().computeAABB(out, f.getBody().getTransform(), 0);
    return out;
  };
  /** Whether the prop is over, in or under him: its box and his overlap across. */
  host.inJayColumn = (prop): boolean => {
    const j = host.jay?.getFixtureList();
    if (!j) return false;
    const a = boxOf(j);
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      const b = boxOf(f);
      if (a.lowerBound.x < b.upperBound.x && b.lowerBound.x < a.upperBound.x) return true;
    }
    return false;
  };

  /**
   * A body that comes loose inside his box (a word he kicks at his boot) meets him only once
   * it is beside him, like one let go in his hands. Met at once, his kinematic body would push
   * it out along the shortest way, often down through the one-way line it lies on, which then
   * catches it back: every step, so it never sleeps.
   */
  host.bornInJay = (prop): void => {
    const j = host.jay?.getFixtureList();
    if (!j || host.leftHands.has(prop.id)) return;
    const a = boxOf(j);
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      const b = boxOf(f);
      const dx = Math.min(a.upperBound.x, b.upperBound.x) - Math.max(a.lowerBound.x, b.lowerBound.x);
      const dy = Math.min(a.upperBound.y, b.upperBound.y) - Math.max(a.lowerBound.y, b.lowerBound.y);
      if (dx > INSIDE_M && dy > INSIDE_M) {
        host.leftHands.add(prop.id);
        host.maskOf(prop, MASK_ALL & ~GROUP_JAY);
        return;
      }
    }
  };

  /** After the solver: a prop out of his hands that is beside him meets him again from now on. */
  host.clearLeftHands = (): void => {
    for (const id of host.leftHands) {
      const prop = host.props.get(id);
      if (prop && prop.mode !== "carried" && host.inJayColumn(prop)) continue;
      host.leftHands.delete(id);
      if (prop && prop.mode !== "carried") host.maskOf(prop, MASK_ALL);
    }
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
