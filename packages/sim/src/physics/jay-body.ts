// Out-of-control Jay (ADR-032, two states, one body; the spike, preview builds only). Taken by
// an outside push or a hard fall, his body is a dynamic body in the engine: a prop of his own,
// with his mass, a rounded hull and his velocity. Everything a flying prop meets, he meets the
// same way: the page's lines and solids, loose matter, and the attached words he strikes as he
// passes (L4–L6, sensors, his real path and speed). No judges. In control, the kinematic body of
// ADR-029 is untouched; this body exists only between launchJay and landJay.
import { Polygon, Vec2 } from "planck";
import type { JayBodyTuning } from "@webwiz/content";
import { type Host, PREVIEW, m, px, type PropData } from "./host.js";

/** His out-of-control body now: centre, angle, velocity, and whether something under him holds him up. */
export type LooseJay = { x: number; y: number; angle: number; vx: number; vy: number; omega: number; supported: boolean };

export const installJayBody = (host: Host): void => {
  host.jayLooseId = null;
  /**
   * Out of control: his box (centre x, y; w, h, px) becomes a dynamic body moving at (vx, vy)
   * px/s, with `massKg`, falling at `gravityScale` × the world's gravity (his fall multiplier).
   * Returns false when the engine has no room for one more body: he stays in control.
   */
  host.launchJay = (b: { x: number; y: number; w: number; h: number; vx: number; vy: number }, massKg: number, gravityScale: number, t: JayBodyTuning): boolean => {
    if (!PREVIEW) return false; // release builds: always in control
    if (host.jayLooseId !== null) return true;
    host.note("ww-preview-sim-jay-body");
    const id = host.addProp({ kind: "crate", x: b.x, y: b.y, w: b.w, h: b.h });
    if (id === null) return false;
    host.placeProp(id, b.x, b.y, 0);
    const prop = host.get(id);
    const body = prop.body;
    // The hull: his box with its corners cut by cornerPx (an octagon: Planck has no capsule),
    // with the fixture's filter, so he meets what a flying prop meets.
    const old = body.getFixtureList()!;
    const filter = { filterCategoryBits: old.getFilterCategoryBits(), filterMaskBits: old.getFilterMaskBits(), filterGroupIndex: old.getFilterGroupIndex() };
    const hw = b.w / 2, hh = b.h / 2, c = Math.min(t.cornerPx, hw / 2, hh / 2);
    const hull = [[-hw + c, -hh], [hw - c, -hh], [hw, -hh + c], [hw, hh - c], [hw - c, hh], [-hw + c, hh], [-hw, hh - c], [-hw, -hh + c]].map(([x, y]) => new Vec2(m(x!), m(y!)));
    body.destroyFixture(old);
    body.createFixture(new Polygon(hull), { density: 1, friction: host.physics.friction, restitution: host.physics.restitution, ...filter, userData: { prop: id } satisfies PropData });
    // His mass, not the hull's area × a density; the inertia of his box about its centre.
    body.setMassData({ mass: massKg, center: new Vec2(0, 0), I: (massKg * (m(b.w) ** 2 + m(b.h) ** 2)) / 12 });
    body.setGravityScale(gravityScale);
    body.setBullet(true);
    body.setLinearVelocity({ x: m(b.vx), y: m(b.vy) });
    body.setAngularVelocity(0);
    body.setAwake(true);
    // No kinematic body for him meanwhile: this one is him.
    host.setJay(null);
    host.jayLooseId = id;
    return true;
  };
  host.isLooseJayContact = (k) => {
    const mine = (f: { getUserData: () => unknown }) => (f.getUserData() as PropData | null)?.prop === host.jayLooseId;
    return host.jayLooseId !== null && (mine(k.getFixtureA()) || mine(k.getFixtureB()));
  };
  host.jayLoose = (): LooseJay | null => {
    if (host.jayLooseId === null) return null;
    const body = host.get(host.jayLooseId).body;
    const p = body.getPosition();
    const v = body.getLinearVelocity();
    // Held up: a touching contact whose normal into him points up (y grows down).
    let supported = false;
    for (let e = body.getContactList(); e && !supported; e = e.next ?? null) {
      const k = e.contact;
      if (!k.isTouching() || !k.isEnabled() || k.getManifold().pointCount === 0) continue;
      if (k.getFixtureA().isSensor() || k.getFixtureB().isSensor()) continue;
      const wm = k.getWorldManifold(null);
      if (!wm) continue;
      const intoMe = k.getFixtureB().getBody() === body ? wm.normal.y : -wm.normal.y; // A → B
      if (intoMe < -0.5) supported = true;
    }
    return { x: px(p.x), y: px(p.y), angle: body.getAngle(), vx: px(v.x), vy: px(v.y), omega: body.getAngularVelocity(), supported };
  };
  /** Back in control: his dynamic body goes; the controller's kinematic body comes back at the next setJay. */
  host.landJay = (): void => {
    if (host.jayLooseId === null) return;
    host.removeProp(host.jayLooseId);
    host.jayLooseId = null;
  };
};
