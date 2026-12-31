// Retirement (P2 A1): bodies leaving the solver, or going back to their attachment.
import { type Host, m, type PhysicsOptions } from "./host.js";

export const installRetirement = (host: Host, _opts: PhysicsOptions): void => {
  /** An attached compound leaves the simulation (the live zone moved on). A loose one is a prop: removeProp. */
  host.removeCompound = (id: number): void => {
    const c = host.compounds.get(id);
    if (!c || c.loose) return;
    host.world.destroyBody(c.body);
    host.compounds.delete(id);
  };
  /** Heal or drop: the prop leaves the simulation. */
  host.removeProp = (id: number): void => {
    if (host.forgetDormant(id)) return; // ADR-030: no body to destroy
    const prop = host.get(id);
    host.world.destroyBody(prop.body);
    host.props.delete(id);
    host.compounds.delete(id);
    host.contactLoads.delete(id);
    host.steadyLoads.delete(id);
    host.sensorMeets.delete(id);
    host.posesAtStepStart.delete(id);
    host.velocityAtStepStart.delete(id);
    host.lastHit.delete(id);
    for (let i = host.hits.length - 1; i >= 0; i--) if (host.hits[i]!.prop === id) host.hits.splice(i, 1);
  };
  /**
   * The abort path (finding 1): a loose compound the host couldn't publish is welded
   * back where it came from, every atom attached at its home pose, the same id, no
   * longer a prop. False for anything else. A guard and for failure injection: the gate
   * makes it no normal outcome.
   */
  host.reattach = (id: number): boolean => {
    host.awaken(id);
    const c = host.compounds.get(id);
    if (!c || !c.loose) return false;
    host.props.delete(id);
    host.contactLoads.delete(id);
    host.steadyLoads.delete(id);
    host.sensorMeets.delete(id);
    host.posesAtStepStart.delete(id);
    host.velocityAtStepStart.delete(id);
    host.lastHit.delete(id);
    for (let i = host.hits.length - 1; i >= 0; i--) if (host.hits[i]!.prop === id) host.hits.splice(i, 1);
    const home = host.recentre(c.atoms.map((a) => ({ ...a, lx: a.hx, ly: a.hy, attached: true })));
    c.loose = false;
    c.atoms = home.atoms;
    c.body.setBullet(false);
    c.body.setType("static");
    c.body.setTransform({ x: m(home.cx), y: m(home.cy) }, 0);
    c.body.setLinearVelocity({ x: 0, y: 0 });
    c.body.setAngularVelocity(0);
    host.buildFixtures(c);
    return true;
  };
};
