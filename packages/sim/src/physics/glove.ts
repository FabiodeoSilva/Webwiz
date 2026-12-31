// The lab's glove (G2; architect's rulings, 2026-12-27): a hand of the bench's own on the
// same matter as Jay's. A mouse joint holds a body at the point it was taken by, its force
// capped (what's too heavy lags and won't lift); the target is a command applied at the next
// step, so with time stopped nothing follows. Letting go keeps the body's own velocity. The
// held body stays dynamic in its plane and collides as itself.
//
// Only builds that pass `installGlove` to createPhysics have it (the playtest build); the
// release build never imports this module, and the gate looks for GLOVE_MARKER to prove it.
import { MouseJoint, Vec2, type Body } from "planck";
import { FIXED_DT } from "../world.js";
import { PX_PER_M } from "../matter.js";
import { type Atom, type Compound, type FractureGate, type Host, m, px } from "./host.js";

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
  /**
   * G3, a cut: the stroke (document px) is a blade load above bond strength on every bond of text it
   * crosses, through the fracture path. Attached halves stay attached (L3); a loose body splits.
   * Refused, changing nothing, when what it would free has no room (the drawn-props cap, the budget).
   */
  cut(path: readonly { x: number; y: number }[], g?: FractureGate): { cut: number; refused: boolean };
  /**
   * G3, a peel: take attached text at a point with the glove's capped pull. Each step the pull is a
   * load on its attachment through the fracture path; once it beats that, it comes off and the glove
   * holds it as a body. False when no attached text is there, or while holding.
   */
  tug(x: number, y: number, maxForceN: number): boolean;
};

/** Text, the only matter a cut splits (ruling 8): not images, not rules, not paint. */
const TEXT = new Set(["word", "link", "heading"]);
/** The joint's stiffness for a pull on attached text: the mouse joint's own, 5 Hz. */
const PULL_HZ = 5;
type P = { x: number; y: number };
/** Do segments ab and cd cross (touching ends don't count)? */
const crosses = (a: P, b: P, c: P, d: P): boolean => {
  const o = (p: P, q: P, r: P) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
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
    if (tug) { if (pending) { tug.to = pending; pending = null; } pull(); return; }
    const body = alive();
    if (!body || !joint) return;
    if (pending) { joint.setTarget(Vec2(m(pending.x), m(pending.y))); pending = null; }
    body.setAwake(true);
  };
  /** A pull on attached text, until it peels: the atom taken, the point, the cap. */
  let tug: { key: string; at: P; maxForceN: number; to: P } | null = null;
  const pull = () => {
    if (!tug) return;
    // By the atom's key, not the compound's id: a zone read rebuilds what a cut changed, under new ids.
    const key = tug.key;
    const c = [...host.compounds.values()].find((q) => !q.loose && q.atoms.some((a) => a.key === key));
    const k = c ? c.atoms.findIndex((a) => a.key === key) : -1;
    if (!c || k < 0 || !c.atoms[k]!.attached) { tug = null; return; } // gone, or already off by another blow
    const dx = tug.to.x - tug.at.x, dy = tug.to.y - tug.at.y, d = Math.hypot(dx, dy);
    if (d < 1e-6) return;
    // The joint's pull at this stretch, capped: the group's mass on a 5 Hz spring, N; one step of it is the load.
    const mass = c.atoms.filter((a) => a.group === undefined ? a.key === tug!.key : a.group === c.atoms[k]!.group).reduce((n, a) => n + a.mass, 0);
    const forceN = Math.min(tug.maxForceN, mass * (2 * Math.PI * PULL_HZ) ** 2 * (d / PX_PER_M));
    const load = forceN * FIXED_DT * PX_PER_M; // kg·px/s, as a blow's
    const blow = { x: (dx / d) * load, y: (dy / d) * load };
    const loaded = host.loadPath(c, k, { from: tug.at, to: tug.at, v: { x: 0, y: 0 }, mass: 0 }, tug.at, { nx: -dx / d, ny: -dy / d }, blow);
    if (loaded.loose === null) return;
    const t = tug;
    tug = null;
    const prop = host.props.get(loaded.loose);
    if (!prop) return;
    ground ??= host.world.createBody({ type: "static", userData: GLOVE_MARKER });
    joint = host.world.createJoint(new MouseJoint({ maxForce: t.maxForceN, frequencyHz: PULL_HZ, dampingRatio: 0.7, userData: GLOVE_MARKER }, ground, prop.body, Vec2(m(t.at.x), m(t.at.y))));
    heldId = joint ? loaded.loose : null;
    if (joint) joint.setTarget(Vec2(m(t.to.x), m(t.to.y)));
  };
  const textAt = (x: number, y: number): { c: Compound; a: Atom } | null => {
    for (const c of [...host.compounds.values()].sort((p, q) => p.id - q.id)) {
      if (c.loose || !TEXT.has(c.assembly.propKind) || c.assembly.fracture.mode !== "progressive") continue;
      for (const a of c.atoms) {
        if (!a.attached) continue;
        const b = host.atomBox(c, a), cos = Math.cos(-b.angle), sin = Math.sin(-b.angle);
        const lx = (x - b.x) * cos - (y - b.y) * sin, ly = (x - b.x) * sin + (y - b.y) * cos;
        if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return { c, a };
      }
    }
    return null;
  };
  return {
    cut: (path, g) => {
      host.open(g);
      const segs = path.slice(1).map((q, i) => [path[i]!, q] as const).filter(([a, b]) => [a.x, a.y, b.x, b.y].every(Number.isFinite));
      if (!segs.length) return { cut: 0, refused: false };
      if (host.dormancy) {
        const xs = path.map((q) => q.x), ys = path.map((q) => q.y);
        const x0 = Math.min(...xs), y0 = Math.min(...ys);
        host.wakeIn({ x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 }); // a cut disturbs dormant matter, as a grab does
      }
      type Plan = { c: Compound; crossed: Compound["bonds"]; runs: number[][] };
      const plans: Plan[] = [];
      let bodies = 0;
      const departing: Atom[] = [];
      for (const c of [...host.compounds.values()].sort((p, q) => p.id - q.id)) {
        if (!TEXT.has(c.assembly.propKind) || c.assembly.fracture.mode !== "progressive") continue;
        if (c.loose) {
          const prop = host.props.get(c.id);
          if (!prop || prop.mode === "carried" || prop.plane !== "play") continue; // not in Jay's hand; Play only (ADR-031)
        }
        const centre = new Map(c.atoms.map((a) => { const b = host.atomBox(c, a); return [a.key, { x: b.x, y: b.y }] as const; }));
        // A stroke crosses a bond where it crosses the line between its two atoms' centres.
        const crossed = c.bonds.filter((e) => segs.some(([a, b]) => crosses(a, b, centre.get(e.a)!, centre.get(e.b)!)));
        if (!crossed.length) continue;
        const runs = host.runsOf(c.atoms, c.bonds.filter((e) => !crossed.includes(e)));
        const off = c.loose ? runs.slice(1) : runs.filter((run) => run.every((j) => !c.atoms[j]!.attached));
        bodies += off.length;
        departing.push(...off.flat().map((j) => c.atoms[j]!));
        plans.push({ c, crossed, runs });
      }
      // Every piece the whole stroke frees is admitted together, or the stroke cuts nothing.
      if (bodies > 0 && !host.roomFor(bodies, departing)) return { cut: 0, refused: true };
      let cut = 0;
      for (const { c, crossed, runs } of plans) {
        c.bonds = c.bonds.filter((e) => !crossed.includes(e));
        for (const e of crossed) host.pieceEvents.push({ kind: "cut", a: e.a, b: e.b });
        cut += crossed.length;
        if (runs.length < 2) continue;
        if (c.loose) { host.budgetLeft.bodies -= runs.length - 1; host.splitLoose(c, runs); }
        else host.settleRuns(c, runs, 0);
      }
      return { cut, refused: false };
    },
    tug: (x, y, maxForceN) => {
      if ((heldId !== null && alive()) || tug || !(maxForceN > 0)) return false;
      const hit = textAt(x, y);
      if (!hit) return false;
      tug = { key: hit.a.key, at: { x, y }, maxForceN, to: { x, y } };
      return true;
    },
    hold: (id, x, y, maxForceN) => {
      if ((heldId !== null && alive()) || tug) return false;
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
      tug = null;
      const body = alive();
      if (!body) return null;
      const v = body.getLinearVelocity();
      drop();
      return { vx: px(v.x), vy: px(v.y) };
    },
    held: () => (alive() ? heldId : null),
  };
};
