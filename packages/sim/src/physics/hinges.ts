// Hinges (P2 B2, the architect's ruling on peeling): a word's attachment is the sum of its
// atoms' attachment edges. A blow that beats it peels them from the blow's end; when the material
// has `weldBreaksTo: "hinge"`, the last edge, the farthest from the blow, becomes a revolute joint
// to the page at that atom's outer edge, holding that edge's share. The word swings from it (a
// pendulum from breaking, not a scripted prop); its letter bonds stay its own (L3). The hinge
// lets go when its reaction passes its share, or when he takes the word: the word drops whole and
// the cut between that atom and the page is reported.
import { RevoluteJoint, RopeJoint, Settings } from "planck";
import { PX_PER_M } from "../matter.js";
import { FIXED_DT } from "../world.js";
import { type Compound, type Hinge, type Host, m, px } from "./host.js";

/** A hinge carries another body's load when its reaction passes this many times its word's own weight (#305). */
const YIELD_LOAD = 1.1;
/** The page's side of a hinge's cut event. */
export const PAGE = "page";

export const installHinges = (host: Host): void => {
  /** Join a loose compound to the page at (x, y), document px, by its atom `atom`. */
  const pin = (c: Compound, atom: string, strength: number, x: number, y: number, angle0 = c.body.getAngle(), limit = host.pieceTuning().hingeLimit): void => {
    // Friction at the pivot: a motor held at rest, its torque a share of the body's own weight about it.
    const friction = host.pieceTuning().hingeFriction ?? 0;
    // Its swing stops this far either way from where it first hung (owner, 2026-12-29: one swung 367°);
    // measured from the angle it was first pinned at, so a repin after a split keeps the same stops.
    const limited = limit !== undefined && limit > 0;
    const centre = c.body.getWorldCenter(), g = host.world.getGravity();
    const torque = friction * c.body.getMass() * Math.hypot(g.x, g.y) * Math.hypot(centre.x - m(x), centre.y - m(y));
    const anchor = host.world.createBody({ type: "static", position: { x: m(x), y: m(y) } });
    const at = { x: m(x), y: m(y) };
    const joint = host.world.createJoint(new RevoluteJoint({ bodyA: anchor, bodyB: c.body, localAnchorA: anchor.getLocalPoint(at), localAnchorB: c.body.getLocalPoint(at),
      collideConnected: false, referenceAngle: angle0,
      ...(limited ? { enableLimit: true, lowerAngle: -limit, upperAngle: limit } : {}),
      ...(torque > 0 ? { enableMotor: true, motorSpeed: 0, maxMotorTorque: torque } : {}) }));
    if (!joint) { host.world.destroyBody(anchor); return; }
    host.hinges.set(c.id, { joint, anchor, atom, strength, x, y, angle0, ...(limited ? { limit } : {}) });
  };
  /** B2 rope (authored only): join a loose compound by its atom `atom`'s centre to the page at (x, y), at most `length` px apart. */
  const tie = (c: Compound, atom: string, strength: number, x: number, y: number, length: number): void => {
    const a = c.atoms.find((q) => q.key === atom);
    if (!a) return;
    const anchor = host.world.createBody({ type: "static", position: { x: m(x), y: m(y) } });
    const joint = host.world.createJoint(new RopeJoint({ bodyA: anchor, bodyB: c.body, collideConnected: false, maxLength: m(Math.max(0.01, length)),
      localAnchorA: { x: 0, y: 0 }, localAnchorB: { x: m(a.lx), y: m(a.ly) } }));
    if (!joint) { host.world.destroyBody(anchor); return; }
    host.hinges.set(c.id, { joint, anchor, atom, strength, x, y, rope: length, angle0: c.body.getAngle() });
  };
  host.hang = (c: Compound): void => {
    const r = c.assembly.rope, held = r && c.atoms.find((q) => q.key === r.atom);
    if (r && held && c.loose && !c.hinge) { tie(c, r.atom, r.strength, held.hx, held.hy, r.lengthPx); return; }
    const h = c.hinge;
    delete c.hinge;
    const a = h && c.atoms.find((q) => q.key === h.atom);
    if (!h || !a || !c.loose) return;
    // The atom's outer edge on the hinge's side, at its middle height, in world px.
    const lx = a.lx + (h.at ? h.at.x : h.side * a.w / 2), ly = a.ly + (h.at?.y ?? 0);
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
  /** ADR-030 decision 6 (amended): a woken hanging word, back on its hinge as it was, before its first awake step. */
  host.rehang = (c, h): void => {
    if (h.rope !== undefined) tie(c, h.atom, h.strength, h.x, h.y, h.rope);
    else pin(c, h.atom, h.strength, h.x, h.y, h.angle0, h.limit);
  };
  host.repin = (h: Hinge, parts: readonly Compound[]): void => {
    const c = parts.find((q) => q.atoms.some((a) => a.key === h.atom));
    if (c && h.rope !== undefined) tie(c, h.atom, h.strength, h.x, h.y, h.rope);
    else if (c) pin(c, h.atom, h.strength, h.x, h.y, h.angle0);
  };
  /**
   * Before the step: a hinge's stop, speculative (as Box2D 2.4 does it). Planck's limit acts only
   * once the stop is reached, so a fast swing went a step past it, up to 8° at the letters' spin
   * cap, before it was pulled back (the lab read 142° against 135°). A turn that would pass the
   * stop this step is slowed to arrive at it; the rest of the swing goes, as a stop takes it.
   */
  host.stopHinges = (): void => {
    for (const [id, h] of host.hinges) {
      if (h.limit === undefined) continue;
      const body = host.compounds.get(id)?.body;
      if (!body) continue;
      const turned = body.getAngle() - h.angle0, spin = body.getAngularVelocity();
      const next = turned + spin * FIXED_DT;
      const to = spin > 0 && next > h.limit ? Math.max(0, (h.limit - turned) / FIXED_DT)
        : spin < 0 && next < -h.limit ? Math.min(0, (-h.limit - turned) / FIXED_DT) : null;
      if (to === null) continue;
      // About the pivot: the centre's speed goes with the turn (ω × r), or the pin gives the turn back.
      const c = body.getWorldCenter(), v = body.getLinearVelocity(), dw = to - spin;
      const rx = c.x - m(h.x), ry = c.y - m(h.y);
      body.setLinearVelocity({ x: v.x - dw * ry, y: v.y + dw * rx });
      body.setAngularVelocity(to);
    }
  };
  /**
   * An overloaded hinge gives way (the architect on #305): another dynamic body has lain inside
   * this word deeper than the solver's tolerance (3 × linearSlop, 0.48 px) for hingeYieldSteps
   * steps in a row, while the hinge was at its limit or carrying more than the word's own weight.
   * Planck sleeps an island only once its positions are solved, so a picture held 3 px inside a
   * hanging word kept the pile awake for good. Static matter alone never counts.
   */
  const overloaded = (body: Compound["body"], h: Hinge, impulse: number): boolean => {
    const steps = host.pieceTuning().hingeYieldSteps ?? 0;
    if (steps <= 0 || h.rope !== undefined) return false;
    let deep = false;
    for (let e = body.getContactList(); e && !deep; e = e.next) {
      const k = e.contact;
      if (!k.isTouching() || !k.isEnabled() || !e.other?.isDynamic()) continue;
      const wm = k.getWorldManifold(null);
      for (let i = 0; i < k.getManifold().pointCount && !deep; i++) deep = (wm?.separations[i] ?? 0) < -3 * Settings.linearSlop;
    }
    const g = host.world.getGravity();
    const weight = body.getMass() * Math.hypot(g.x, g.y) * FIXED_DT * PX_PER_M;
    const angle = (h.joint as RevoluteJoint).getJointAngle?.() ?? 0;
    const atLimit = h.limit !== undefined && Math.abs(angle) >= h.limit - Settings.angularSlop;
    h.crushed = deep && (atLimit || impulse > YIELD_LOAD * weight) ? (h.crushed ?? 0) + 1 : 0;
    return h.crushed >= steps;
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
      if (prop.mode !== "carried" && impulse <= h.strength && !overloaded(c.body, h, impulse)) continue;
      host.unhook(id);
    }
  };
};
