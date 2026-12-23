// Hinges (P2 B2, the architect's ruling on peeling): a word's attachment is the sum of its
// atoms' attachment edges. A blow that beats it peels them from the blow's end; when the material
// has `weldBreaksTo: "hinge"`, the last edge, the farthest from the blow, becomes a revolute joint
// to the page at that atom's outer edge, holding that edge's share. The word swings from it (a
// pendulum from breaking, not a scripted prop); its letter bonds stay its own (L3). The hinge
// lets go when its reaction passes its share, or when he takes the word: the word drops whole and
// the cut between that atom and the page is reported.
import { RevoluteJoint, RopeJoint } from "planck";
import { PX_PER_M } from "../matter.js";
import { FIXED_DT } from "../world.js";
import { type Compound, type Hinge, type Host, m, px } from "./host.js";

/** The page's side of a hinge's cut event. */
export const PAGE = "page";

export const installHinges = (host: Host): void => {
  /** Join a loose compound to the page at (x, y), document px, by its atom `atom`. */
  const pin = (c: Compound, atom: string, strength: number, x: number, y: number): void => {
    // Friction at the pivot: a motor held at rest, its torque a share of the body's own weight about it.
    const friction = host.pieceTuning().hingeFriction ?? 0;
    const centre = c.body.getWorldCenter(), g = host.world.getGravity();
    const torque = friction * c.body.getMass() * Math.hypot(g.x, g.y) * Math.hypot(centre.x - m(x), centre.y - m(y));
    const anchor = host.world.createBody({ type: "static", position: { x: m(x), y: m(y) } });
    const joint = host.world.createJoint(new RevoluteJoint({ collideConnected: false,
      ...(torque > 0 ? { enableMotor: true, motorSpeed: 0, maxMotorTorque: torque } : {}) }, anchor, c.body, { x: m(x), y: m(y) }));
    if (!joint) { host.world.destroyBody(anchor); return; }
    host.hinges.set(c.id, { joint, anchor, atom, strength, x, y });
  };
  /** B2 rope (authored only): join a loose compound by its atom `atom`'s centre to the page at (x, y), at most `length` px apart. */
  const tie = (c: Compound, atom: string, strength: number, x: number, y: number, length: number): void => {
    const a = c.atoms.find((q) => q.key === atom);
    if (!a) return;
    const anchor = host.world.createBody({ type: "static", position: { x: m(x), y: m(y) } });
    const joint = host.world.createJoint(new RopeJoint({ bodyA: anchor, bodyB: c.body, collideConnected: false, maxLength: m(Math.max(0.01, length)),
      localAnchorA: { x: 0, y: 0 }, localAnchorB: { x: m(a.lx), y: m(a.ly) } }));
    if (!joint) { host.world.destroyBody(anchor); return; }
    host.hinges.set(c.id, { joint, anchor, atom, strength, x, y, rope: length });
  };
  host.hang = (c: Compound): void => {
    const r = c.assembly.rope, held = r && c.atoms.find((q) => q.key === r.atom);
    if (r && held && c.loose && !c.hinge) { tie(c, r.atom, r.strength, held.hx, held.hy, r.lengthPx); return; }
    const h = c.hinge;
    delete c.hinge;
    const a = h && c.atoms.find((q) => q.key === h.atom);
    if (!h || !a || !c.loose) return;
    // The atom's outer edge on the hinge's side, at its middle height, in world px.
    const lx = a.lx + h.side * a.w / 2, ly = a.ly;
    const p = c.body.getPosition(), t = c.body.getAngle();
    pin(c, h.atom, h.strength, px(p.x) + lx * Math.cos(t) - ly * Math.sin(t), px(p.y) + lx * Math.sin(t) + ly * Math.cos(t));
  };
  /**
   * A hanging compound splits (a letter's bond broke, L3): the hinge goes with the part that
   * holds its atom, at the same pivot. Call before the split with its id, and after with every part.
   */
  host.unpin = (id: number): Hinge | undefined => {
    const h = host.hinges.get(id);
    if (h) { host.world.destroyBody(h.anchor); host.hinges.delete(id); }
    return h;
  };
  /** Taken off its hinge (his hand, or put somewhere): the word comes off whole, with the cut. */
  host.unhook = (id: number): void => {
    const h = host.unpin(id);
    if (!h) return;
    host.compounds.get(id)?.body.setAwake(true);
    host.pieceEvents.push({ kind: "cut", a: h.atom, b: PAGE });
  };
  /** Put at (x, y, angle): off its hinge, with the cut, unless its pivot stays where it is (turned about it). */
  host.unhookIfMoved = (id: number, x: number, y: number, angle: number): void => {
    const h = host.hinges.get(id);
    if (!h) return;
    const b = (h.joint as RevoluteJoint | RopeJoint).getLocalAnchorB(), cos = Math.cos(angle), sin = Math.sin(angle);
    const at = { x: x + px(b.x * cos - b.y * sin), y: y + px(b.x * sin + b.y * cos) };
    // A rope holds anywhere within its length; a hinge only at its pivot.
    if (Math.hypot(at.x - h.x, at.y - h.y) > (h.rope ?? 0) + 1) host.unhook(id);
  };
  host.repin = (h: Hinge, parts: readonly Compound[]): void => {
    const c = parts.find((q) => q.atoms.some((a) => a.key === h.atom));
    if (c && h.rope !== undefined) tie(c, h.atom, h.strength, h.x, h.y, h.rope);
    else if (c) pin(c, h.atom, h.strength, h.x, h.y);
  };
  host.checkHinges = (): void => {
    for (const [id, h] of [...host.hinges]) {
      const c = host.compounds.get(id);
      const prop = host.props.get(id);
      // Healed, dropped or welded back: the body (and the joint with it) is gone or static. No cut: nothing broke.
      if (!c || !c.loose || !prop) { host.world.destroyBody(h.anchor); host.hinges.delete(id); continue; }
      // His hand takes the word off its hinge; otherwise the reaction impulse this step, kg·px/s, against its share.
      const f = h.joint.getReactionForce(1 / FIXED_DT);
      const impulse = Math.hypot(f.x, f.y) * FIXED_DT * PX_PER_M;
      if (prop.mode !== "carried" && impulse <= h.strength) continue;
      host.unhook(id);
    }
  };
};
