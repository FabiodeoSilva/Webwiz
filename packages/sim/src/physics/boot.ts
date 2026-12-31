// The kick's boot (ADR-031, the architect's ruling 3): a kinematic body in Play for the
// strike's active steps only. Loose matter meets it through the solver; attached matter is
// the sweep's (kickRecord, attachedOnly). Posed here from the kick's state by a pure sim
// function (bootOf), never from a pose the extension sends.
import { Box, type Contact, type Fixture } from "planck";
import { bootOf } from "../impacts.js";
import type { Melee } from "../melee.js";
import type { Wizard } from "../world.js";
import { type Host, GROUP_JAY, GROUP_PROP, m, px, type PhysicsOptions, type PropData } from "./host.js";
import { GROUP_LEVEL, planeOfCategory } from "./planes.js";

export const installBoot = (host: Host, opts: PhysicsOptions): void => {
  const isBoot = (f: Fixture) => host.boot !== null && f.getBody() === host.boot;
  host.isBootContact = (c: Contact): boolean => isBoot(c.getFixtureA()) || isBoot(c.getFixtureB());

  /** The boot doesn't push a body through stone (P2 exit 2; statics.ts, heldByStone). */
  host.bootPreSolve = (c: Contact): void => {
    if (c.getManifold().pointCount === 0) return;
    const wm = c.getWorldManifold(null);
    if (!wm) return;
    const bootIsA = isBoot(c.getFixtureA());
    const body = (bootIsA ? c.getFixtureB() : c.getFixtureA()).getBody();
    if (!body.isDynamic()) return;
    // The manifold's normal points from A to B: the push, from the boot into the body.
    const d = bootIsA ? wm.normal : { x: -wm.normal.x, y: -wm.normal.y };
    if (host.heldByStone(body, d)) return c.setEnabled(false);
    // The architect on #305 (energy seed 5), as triage ruling 4 for Jay: a row the boot would
    // drive into stone this step is static-backed, and the boot's kinematic push into it is off.
    // Its infinite mass would pack the row into the page's side, and the solver would give the
    // overlap back as speed steps later. The kick's L4 impulse (the strike) is unchanged.
    const data = (bootIsA ? c.getFixtureB() : c.getFixtureA()).getUserData() as PropData | null;
    const prop = data !== null && "prop" in data ? host.props.get(data.prop) : undefined;
    const v = host.boot!.getLinearVelocity();
    const speed = px(v.x) * d.x + px(v.y) * d.y;
    if (prop && prop.plane === "play" && speed > 0 && host.rowHeldByStone(prop, d, speed)) c.setEnabled(false);
  };

  const drop = () => {
    if (host.boot) host.world.destroyBody(host.boot);
    host.boot = null;
    host.bootPose = null;
  };

  /** Before a step: the boot for this step from the kick's state, or none. */
  host.setKick = (w: Wizard, melee: Melee): void => {
    const pose = opts.pieces ? bootOf(w, melee, opts.pieces) : null;
    if (!pose) return drop();
    const sized = host.bootPose && host.bootPose.w === pose.w && host.bootPose.h === pose.h;
    if (!host.boot) host.boot = host.world.createBody({ type: "kinematic", position: { x: m(pose.x), y: m(pose.y) }, fixedRotation: true });
    const body = host.boot;
    if (!sized) {
      for (let f = body.getFixtureList(); f; ) { const next = f.getNext(); body.destroyFixture(f); f = next; }
      body.createFixture(new Box(m(pose.w / 2), m(pose.h / 2)), {
        friction: opts.pieces!.strikeFriction, restitution: opts.pieces!.strikeRestitution,
        filterCategoryBits: GROUP_JAY, filterMaskBits: GROUP_PROP, userData: { boot: true },
      });
    }
    body.setTransform({ x: m(pose.x), y: m(pose.y) }, 0);
    body.setLinearVelocity({ x: m(pose.vx), y: m(pose.vy) });
    host.bootPose = pose;
  };

  /**
   * PL1: touching contacts between bodies in different planes (none, by the filters). A plane's
   * ground (the Level's lines and walls, decision 7) is not a body in another plane.
   */
  host.crossPlaneContacts = (): string[] => {
    const out: string[] = [];
    for (let c = host.world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching() || !c.isEnabled()) continue;
      const a = c.getFixtureA();
      const b = c.getFixtureB();
      if (a.getFilterCategoryBits() === GROUP_LEVEL || b.getFilterCategoryBits() === GROUP_LEVEL) continue;
      const pa = planeOfCategory(a.getFilterCategoryBits());
      const pb = planeOfCategory(b.getFilterCategoryBits());
      if (pa !== pb) out.push(`${pa ?? "no plane"} meets ${pb ?? "no plane"}`);
    }
    return out.sort();
  };
};
