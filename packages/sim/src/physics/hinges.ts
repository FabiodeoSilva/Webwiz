// Hinges (P2 B2, the architect's ruling on peeling): a word's attachment is the sum of its
// atoms' attachment edges. A blow that beats it peels them from the blow's end; when the material
// has `weldBreaksTo: "hinge"`, the last edge, the farthest from the blow, becomes a revolute joint
// to the page at that atom's outer edge, holding that edge's share. The word swings from it (a
// pendulum from breaking, not a scripted prop); its letter bonds stay its own (L3). The hinge
// lets go when its reaction passes its share, or when he takes the word: the word drops whole and
// the cut between that atom and the page is reported.
import { RevoluteJoint } from "planck";
import { PX_PER_M } from "../matter.js";
import { FIXED_DT } from "../world.js";
import { type Compound, type Host, m, px } from "./host.js";

/** The page's side of a hinge's cut event. */
export const PAGE = "page";

export const installHinges = (host: Host): void => {
  host.hang = (c: Compound): void => {
    const h = c.hinge;
    delete c.hinge;
    const a = h && c.atoms.find((q) => q.key === h.atom);
    if (!h || !a || !c.loose) return;
    // The atom's outer edge on the hinge's side, at its middle height, in world px.
    const lx = a.lx + h.side * a.w / 2, ly = a.ly;
    const p = c.body.getPosition(), t = c.body.getAngle();
    const x = px(p.x) + lx * Math.cos(t) - ly * Math.sin(t), y = px(p.y) + lx * Math.sin(t) + ly * Math.cos(t);
    const anchor = host.world.createBody({ type: "static", position: { x: m(x), y: m(y) } });
    const joint = host.world.createJoint(new RevoluteJoint({ collideConnected: false }, anchor, c.body, { x: m(x), y: m(y) }));
    if (!joint) { host.world.destroyBody(anchor); return; }
    host.hinges.set(c.id, { joint, anchor, atom: h.atom, strength: h.strength, x, y });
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
      host.world.destroyBody(h.anchor);
      host.hinges.delete(id);
      c.body.setAwake(true);
      host.pieceEvents.push({ kind: "cut", a: h.atom, b: PAGE });
    }
  };
};
