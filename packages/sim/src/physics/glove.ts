// The lab's glove (G2; architect's rulings, 2026-12-27): a hand of the bench's own on the
// same matter as Jay's. A mouse joint holds a body at the point it was taken by, its force
// capped (what's too heavy lags and won't lift); the target is a command applied at the next
// step, so with time stopped nothing follows. Letting go keeps the body's own velocity. The
// held body stays dynamic in its plane and collides as itself.
//
// Only builds that pass `installGlove` to createPhysics have it (the playtest build); the
// release build never imports this module, and the gate looks for GLOVE_MARKER to prove it.
import { MouseJoint, Vec2, type Body } from "planck";
import { type Host, m, px } from "./host.js";

export const GLOVE_MARKER = "ww-lab-glove";

export type GloveApi = {
  /** Take a body at a point on it (document px), with a force cap (N): false off the body, or while holding. */
  hold(id: number, x: number, y: number, maxForceN: number): boolean;
  /** Where the glove pulls to (document px), from the next step on. */
  target(x: number, y: number): void;
  /** Let go: the body's own velocity (px/s), or null when nothing was held. */
  release(): { vx: number; vy: number } | null;
  /** The body held, or null. */
  held(): number | null;
};

export const installGlove = (host: Host): GloveApi => {
  let ground: Body | null = null;
  let joint: MouseJoint | null = null;
  let heldId: number | null = null;
  let pending: { x: number; y: number } | null = null;
  const drop = () => {
    if (joint) host.world.destroyJoint(joint);
    joint = null;
    heldId = null;
    pending = null;
  };
  const alive = (): Body | null => {
    if (heldId === null) return null;
    const prop = host.props.get(heldId);
    if (!prop || !joint || joint.getBodyB() !== prop.body) { if (joint && !prop) joint = null; drop(); return null; }
    return prop.body;
  };
  host.gloveStep = () => {
    const body = alive();
    if (!body || !joint) return;
    if (pending) { joint.setTarget(Vec2(m(pending.x), m(pending.y))); pending = null; }
    body.setAwake(true);
  };
  return {
    hold: (id, x, y, maxForceN) => {
      if (heldId !== null && alive()) return false;
      const prop = host.props.get(id);
      if (!prop || !prop.body.isDynamic() || !(maxForceN > 0)) return false;
      const at = Vec2(m(x), m(y));
      let on = false;
      for (let f = prop.body.getFixtureList(); f && !on; f = f.getNext()) on = f.testPoint(at);
      if (!on) return false;
      ground ??= host.world.createBody({ type: "static", userData: GLOVE_MARKER });
      prop.body.setAwake(true);
      joint = host.world.createJoint(new MouseJoint({ maxForce: maxForceN, frequencyHz: 5, dampingRatio: 0.7, userData: GLOVE_MARKER }, ground, prop.body, at));
      heldId = joint ? id : null;
      return joint !== null;
    },
    target: (x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) pending = { x, y }; },
    release: () => {
      const body = alive();
      if (!body) return null;
      const v = body.getLinearVelocity();
      drop();
      return { vx: px(v.x), vy: px(v.y) };
    },
    held: () => (alive() ? heldId : null),
  };
};
