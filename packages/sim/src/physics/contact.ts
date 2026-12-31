// Contact (P2 A1): contacts and what they mean: one-way edges, hits on the page, strikes
// (L4–L6) by the wizard and by props, and the impulses they carry.
import { type Body, type Contact, type Fixture } from "planck";
import { closingSpeed, contactImpulse, impactPolicy, type ContactNormal } from "../contact.js";
import { bondCrackCarry, cohesionStrength, groupAttachment, shatterThreshold } from "../matter.js";
import { graphHinge, planGraphImpact } from "../matter-graph.js";
import { type Host, PREVIEW, ONE_WAY_TOLERANCE_PX, m, lerp, px, type Hit, MAX_HITS, HIT_REPEAT_STEPS, type PieceEvent, type StrikeRecord, type StrikeResult, type Geometry, type PropData, type AtomData, type PhysicsOptions, type FractureGate, type Pose, type Atom, type Compound, type Box2, type Prop } from "./host.js";

/** How far a solid's top may sit above his feet and still be the floor he stands on, px (rounding, not a kerb). */
const FLOOR_SLACK_PX = 0.5;

export const installContact = (host: Host, opts: PhysicsOptions): void => {
  host.geometryOf = (f: Fixture) => f.getUserData() as Geometry | PropData | null;
  host.isProp = (d: Geometry | PropData | null): d is PropData => d !== null && "prop" in d;
  /** For a prop–platform contact, whether the prop is on top of the line now; null for any other contact. */
  host.propOnTop = (contact: Contact): boolean | null => {
    const a = host.geometryOf(contact.getFixtureA());
    const b = host.geometryOf(contact.getFixtureB());
    const [geo, propFixture] = host.isProp(a) ? [b, contact.getFixtureA()] : [a, contact.getFixtureB()];
    if (geo === null || host.isProp(geo) || geo.kind !== "platform") return null;
    const platform = host.level.platforms[geo.id];
    if (!platform) return null;
    const prop = host.props.get((propFixture.getUserData() as PropData).prop);
    if (!prop) return null;
    // Position only (Box2D's one-way sample): a velocity test would flicker on the
    // solver's ±1e-15 at rest. Only the part of the prop over the line counts, taken
    // when the prop's box first overlapped the line's span during the last step. That
    // is where it is now, unless it came in from beside the line's end: Planck can
    // miss the time of impact when a fast prop's corner meets a line's end (its
    // manifold at the impact pose is empty), and the contact then begins with the
    // prop already a few px into the line (slice 3f). From beside the end, it's on
    // top if its bottom was above the line when it entered the span; one that reached
    // the line's height beside the end goes under, as a one-way line allows.
    const body = propFixture.getBody();
    const bodyNow: Pose = { x: px(body.getPosition().x), y: px(body.getPosition().y), angle: body.getAngle() };
    const key = (propFixture.getUserData() as PropData).fixtureAtom;
    const fixtureAtom = key === undefined ? undefined : host.compounds.get(prop.id)?.atoms.find((a) => a.key === key);
    const local = (pose: Pose): Pose => fixtureAtom ? {
      x: pose.x + fixtureAtom.lx * Math.cos(pose.angle) - fixtureAtom.ly * Math.sin(pose.angle),
      y: pose.y + fixtureAtom.lx * Math.sin(pose.angle) + fixtureAtom.ly * Math.cos(pose.angle), angle: pose.angle,
    } : pose;
    const w = fixtureAtom?.w ?? prop.w, h = fixtureAtom?.h ?? prop.h;
    const now = local(bodyNow);
    const poses = host.posesAtStepStart.get(prop.id);
    let fromBody = poses?.now;
    if (fromBody && fromBody.x === bodyNow.x && fromBody.y === bodyNow.y && fromBody.angle === bodyNow.angle) fromBody = poses?.prev; // begun before this step moved anything
    const from = fromBody ? local(fromBody) : undefined;
    const x0 = geo.x0 ?? platform.x0;
    const x1 = geo.x1 ?? platform.x1;
    const t = from ? host.entryTime(from, now, w, h, x0, x1) : 1;
    const at: Pose = from ? { x: lerp(from.x, now.x, t), y: lerp(from.y, now.y, t), angle: lerp(from.angle, now.angle, t) } : now;
    const bottom = host.lowestPointOverPx(at, w, h, x0, x1);
    return bottom === null || bottom <= platform.y + ONE_WAY_TOLERANCE_PX;
  };
  host.clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  host.pushHit = (hit: Hit) => {
    const key = `${hit.on}:${hit.id}`;
    const last = host.lastHit.get(hit.prop);
    if (last && last.key === key && host.stepCount - last.step <= HIT_REPEAT_STEPS) return;
    host.lastHit.set(hit.prop, { key, step: host.stepCount });
    if (host.hits.length < MAX_HITS) host.hits.push(hit);
  };
  /** A hit for a contact between a flying prop and a platform (on top) or a solid, if it closes fast enough. */
  host.hitOf = (contact: Contact, top: boolean | null): void => {
    const a = host.geometryOf(contact.getFixtureA());
    const b = host.geometryOf(contact.getFixtureB());
    const [geo, propData] = host.isProp(a) ? [b, a] : host.isProp(b) ? [a, b] : [null, null];
    if (geo === null || propData === null || host.isProp(geo)) return;
    const prop = host.props.get(propData.prop);
    if (!prop || prop.plane !== "play") return; // hits on the page are Play's
    const c = prop.body.getPosition();
    const v = prop.body.getLinearVelocity();
    const cx = px(c.x);
    const cy = px(c.y);
    const incoming = host.velocityAtStepStart.get(prop.id);
    const speedAt = (x: number, y: number, n: ContactNormal) => {
      const now = prop.body.getLinearVelocityFromWorldPoint({ x: m(x), y: m(y) });
      const before = incoming ? { x: incoming.x - incoming.omega * (y - incoming.cy),
        y: incoming.y + incoming.omega * (x - incoming.cx) } : { x: px(v.x), y: px(v.y) };
      const zero = { x: 0, y: 0 };
      return Math.max(closingSpeed(before, zero, n), closingSpeed({ x: px(now.x), y: px(now.y) }, zero, n));
    };
    if (geo.kind === "platform") {
      const p = host.level.platforms[geo.id];
      if (!p || top !== true) return;
      const x = host.clamp(cx, geo.x0 ?? p.x0, geo.x1 ?? p.x1);
      const speed = speedAt(x, p.y, { nx: 0, ny: -1 });
      if (speed < host.physics.hitSpeedMin) return;
      host.pushHit({ prop: prop.id, on: "platform", id: p.id, blockId: p.blockId, x, y: p.y, speed });
    } else if (geo.kind === "solid") {
      const s = host.level.solids[geo.id];
      if (!s) return;
      // The nearest point of the solid's box, and the speed along the line to it.
      const x = host.clamp(cx, s.x, s.x + s.w);
      const y = host.clamp(cy, s.y, s.y + s.h);
      const d = Math.hypot(x - cx, y - cy);
      const wm = contact.getWorldManifold(null);
      // The manifold normal points from A to B; orient it toward the striker.
      const sign = host.isProp(a) ? -1 : 1;
      const n = d > 0 ? { nx: (cx - x) / d, ny: (cy - y) / d }
        : wm ? { nx: sign * wm.normal.x, ny: sign * wm.normal.y } : { nx: 0, ny: -1 };
      const speed = speedAt(x, y, n);
      if (speed < host.physics.hitSpeedMin) return;
      host.pushHit({ prop: prop.id, on: "solid", id: s.id, blockId: s.blockId, x, y, speed });
    }
  };
  host.atomBox = (c: Compound, a: Atom): Box2 => {
    // A dormant compound (ADR-030) has no body: its atoms are where its record put them.
    const rest = host.dormantCompound(c.id);
    const p = rest ? { x: m(rest.pose.x), y: m(rest.pose.y) } : c.body.getPosition();
    const angle = rest ? rest.pose.angle : c.body.getAngle();
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return { x: px(p.x) + a.lx * cos - a.ly * sin, y: px(p.y) + a.lx * sin + a.ly * cos, w: a.w, h: a.h, angle };
  };
  /**
   * Where the segment from `a` to `b` first meets a box grown by `grow` px each way (in the box's frame): t in [0, 1]
   * and the outward normal of the face it enters by (from inside at the start, the face
   * it came from). Null if it never does.
   */
  /** The point of `box` (its outline or inside) nearest `p`. */
  host.onBox = (box: Box2, p: { x: number; y: number }): { x: number; y: number } => {
    const cos = Math.cos(box.angle);
    const sin = Math.sin(box.angle);
    const lx = Math.max(-box.w / 2, Math.min(box.w / 2, (p.x - box.x) * cos + (p.y - box.y) * sin));
    const ly = Math.max(-box.h / 2, Math.min(box.h / 2, -(p.x - box.x) * sin + (p.y - box.y) * cos));
    return { x: box.x + lx * cos - ly * sin, y: box.y + lx * sin + ly * cos };
  };
  host.rayBox = (a: { x: number; y: number }, b: { x: number; y: number }, box: Box2, grow: { x: number; y: number }): { t: number; nx: number; ny: number } | null => {
    const cos = Math.cos(box.angle);
    const sin = Math.sin(box.angle);
    const local = (p: { x: number; y: number }) => ({ x: (p.x - box.x) * cos + (p.y - box.y) * sin, y: -(p.x - box.x) * sin + (p.y - box.y) * cos });
    const p0 = local(a);
    const p1 = local(b);
    const d = { x: p1.x - p0.x, y: p1.y - p0.y };
    const hx = box.w / 2 + grow.x;
    const hy = box.h / 2 + grow.y;
    const world = (nx: number, ny: number) => ({ nx: nx * cos - ny * sin, ny: nx * sin + ny * cos });
    if (Math.abs(p0.x) <= hx && Math.abs(p0.y) <= hy) {
      const len = Math.hypot(d.x, d.y);
      return len > 0 ? { t: 0, ...world(-d.x / len, -d.y / len) } : { t: 0, ...world(0, -1) };
    }
    let t0 = 0;
    let t1 = 1;
    let n = { x: 0, y: 0 };
    for (const axis of ["x", "y"] as const) {
      const h = axis === "x" ? hx : hy;
      const o = p0[axis];
      const dv = d[axis];
      if (Math.abs(dv) < 1e-12) {
        if (Math.abs(o) > h) return null;
        continue;
      }
      const enter = Math.min((-h - o) / dv, (h - o) / dv);
      const exit = Math.max((-h - o) / dv, (h - o) / dv);
      if (enter > t0) {
        t0 = enter;
        n = axis === "x" ? { x: -Math.sign(dv), y: 0 } : { x: 0, y: -Math.sign(dv) };
      }
      t1 = Math.min(t1, exit);
      if (t0 > t1) return null;
    }
    return { t: t0, ...world(n.x, n.y) };
  };
  /** The impulse a striker gives at a contact (L4): along the normal from its closing speed, friction-capped sideways. */
  host.impulseOf = (r: StrikeRecord, at: { x: number; y: number }, n: { nx: number; ny: number }, invTarget: number, vt: { x: number; y: number }): { x: number; y: number } | null => {
    const t = host.pieceTuning();
    return contactImpulse({ at, normal: n, strikerVelocity: r.v, targetVelocity: vt,
      strikerMass: r.mass, targetInverseMass: invTarget }, t.strikeRestitution, t.strikeFriction);
  };
  /** A dynamic body's inverse mass at a point along a normal (1/kg), and its velocity there (px/s). */
  host.bodyAt = (body: Body, at: { x: number; y: number }, n: { nx: number; ny: number }) => {
    const c = body.getWorldCenter();
    const rx = m(at.x) - c.x;
    const ry = m(at.y) - c.y;
    const rn = rx * n.ny - ry * n.nx;
    const mass = body.getMass();
    const inertia = body.getInertia();
    const inv = mass > 0 ? 1 / mass + (inertia > 0 ? (rn * rn) / inertia : 0) : 0;
    const v = body.getLinearVelocityFromWorldPoint({ x: m(at.x), y: m(at.y) });
    return { inv, v: { x: px(v.x), y: px(v.y) } };
  };
  host.capSpeed = (body: Body) => {
    const v = body.getLinearVelocity();
    const s = px(Math.hypot(v.x, v.y));
    if (s > host.speedCapPx) body.setLinearVelocity({ x: (v.x * host.speedCapPx) / s, y: (v.y * host.speedCapPx) / s });
  };
  /**
   * The blow on an attached compound's atom `k` at `at` (L3): its attachment takes what
   * it can; the rest goes along the run each way (half each way when both have atoms).
   * Each boundary on the way bends under that load × its lever from the contact: over
   * its strength, it splits and that side's load is spent; else the next atom's
   * attachment takes what it can, breaking and passing the rest on when it can't. The
   * struck atom's run, if no attachment is left in it, is loose. Returns its id or null.
   */
  host.loadPath = (c: Compound, k: number, r: StrikeRecord, at: { x: number; y: number }, n: { nx: number; ny: number }, blow: { x: number; y: number }): { loose: number | null; taken: number } => {
    const atoms = c.atoms;
    const total = Math.hypot(blow.x, blow.y);
    // Shatter releases an authored cohort in one transaction. Only the
    // impacted atom takes residual contact impulse; other pieces fall freely.
    const fracture = c.assembly.fracture;
    if (PREVIEW && fracture.mode !== "progressive") {
      host.note("ww-preview-sim-shatter");
      const count = atoms.length;
      const support = host.supportPlan(c);
      if (!support) return { loose: null, taken: total };
      const threshold = shatterThreshold(fracture, atoms, k) * support.strength;
      const contents = host.attachedContents(c);
      if (!contents) return { loose: null, taken: total };
      const cascade = [c, ...support.collapse, ...contents];
      const releasing = cascade.flatMap((q) => q.atoms);
      const bodies = cascade.reduce((sum,q)=>sum+(q.assembly.fracture.mode === "shatter" ? q.atoms.length : 1),0);
      // Reserve the entire cascade before touching any flags, bonds, or body.
      if (count !== fracture.count || total <= threshold || !host.roomFor(bodies, releasing)) return { loose: null, taken: total };
      const release = (q: Compound, keep: number) => {
        for (const a of q.atoms) {
          if (a.attached) host.pieceEvents.push({ kind: "cracked", atom: a.key });
          a.attached = false;
        }
        if (q.assembly.fracture.mode === "release") { host.loosen(q, c.id); return; }
        for (const e of q.bonds) host.pieceEvents.push({ kind: "cut", a: e.a, b: e.b });
        q.bonds = [];
        host.settleRuns(q, host.runsOf(q.atoms,q.bonds), keep, c.id);
      };
      release(c, k);
      for (const q of cascade.slice(1)) release(q, 0);
      const free = host.impulseOf(r, at, n, host.bodyAt(c.body, at, n).inv, { x: 0, y: 0 });
      const share = Math.min(total - threshold, free ? Math.hypot(free.x, free.y) : 0) / total;
      if (share > 0) c.body.applyLinearImpulse({ x: m(blow.x * share), y: m(blow.y * share) }, { x: m(at.x), y: m(at.y) }, true);
      host.capSpeed(c.body);
      return { loose: c.id, taken: Math.min(total, threshold + share * total) };
    }
    if (PREVIEW && c.explicit) {
      host.note("ww-preview-sim-graph");
      const origin = c.body.getPosition();
      const plan = planGraphImpact(host.graphAtoms(atoms),c.bonds,k,total,{ x:at.x-px(origin.x), y:at.y-px(origin.y) });
      if (!plan.cracked.length && !plan.cuts.length && plan.components.length === 1 && plan.attached.some(Boolean)) return { loose:null,taken:total };
      const off=plan.components.filter((run)=>run.every((j)=>!plan.attached[j]));
      if(off.length && !host.roomFor(off.length,off.flat().map((j)=>atoms[j]!))) return { loose:null,taken:total };
      atoms.forEach((a,i)=>a.attached=plan.attached[i]!);
      c.bonds = plan.surviving;
      // A part that comes off at a hinge material's corner hangs from it (P3 B3).
      delete c.hinge;
      const hinge=graphHinge(host.graphAtoms(atoms),plan,{ x:at.x-px(origin.x), y:at.y-px(origin.y) });
      if (hinge) c.hinge={ atom:hinge.atom, side:1, strength:hinge.strength, at:hinge.at };
      for(const key of plan.cracked) host.pieceEvents.push({kind:"cracked",atom:key});
      for(const e of plan.cuts) host.pieceEvents.push({kind:"cut",a:e.a,b:e.b});
      const mine=plan.components.findIndex((run)=>run.includes(k));
      host.settleRuns(c,plan.components,mine,c.id);
      if(!c.loose) return {loose:null,taken:total};
      const free=host.impulseOf(r,at,n,host.bodyAt(c.body,at,n).inv,{x:0,y:0});
      const share=total>0?Math.min(Math.max(0,total-plan.absorbed),free?Math.hypot(free.x,free.y):0)/total:0;
      if(share>0)c.body.applyLinearImpulse({x:m(blow.x*share),y:m(blow.y*share)},{x:m(at.x),y:m(at.y)},true);
      host.capSpeed(c.body);
      return {loose:c.id,taken:Math.min(total,plan.absorbed+share*total)};
    }
    // Compatibility load distribution on a horizontal run. Connectivity is
    // now represented by the same graph, rather than inferred during release.
    const attached = atoms.map((a) => a.attached);
    const events: PieceEvent[] = [];
    let load = total;
    let absorbed = 0;
    const lx = at.x - px(c.body.getPosition().x);
    delete c.hinge;
    // A letter's attachment is its word's (L3): the whole group cracks together, or none of it.
    // Peeling (B2): its edges go from the blow's end; with a hinge material the last, the
    // farthest from the blow, waits to hold the compound to the page when it comes off.
    const crack = (j: number, left: number): number | null => {
      const { strength, members, edges } = groupAttachment(atoms.map((x, i) => ({ ...x, attached: attached[i]! })), j);
      if (left <= strength) return null;
      absorbed += strength;
      for (const i of members) { attached[i] = false; events.push({ kind: "cracked", atom: atoms[i]!.key }); }
      if (atoms[j]!.material.weldBreaksTo === "hinge") {
        const far = members.reduce((best, i) => Math.abs(atoms[i]!.lx - lx) > Math.abs(atoms[best]!.lx - lx) ? i : best, members[0]!);
        const d = atoms[far]!.lx - lx;
        if (!c.hinge || Math.abs(d) > Math.abs((atoms.find((q) => q.key === c.hinge!.atom)?.lx ?? lx) - lx))
          c.hinge = { atom: atoms[far]!.key, side: d < 0 ? -1 : 1, strength: edges[members.indexOf(far)]! };
      }
      return left - strength;
    };
    if (attached[k]) {
      const rest = crack(k, load);
      if (rest === null) return { loose: null, taken: load };
      load = rest;
    }
    const cuts: number[] = [];
    const sides = ([-1, 1] as const).filter((dir) => (dir < 0 ? k > 0 : k < atoms.length - 1));
    for (const dir of sides) {
      let side = load / sides.length;
      // Where the lever is measured from: the blow, then (a running crack) the last break.
      let from = lx;
      for (let j = k + dir; j >= 0 && j < atoms.length; j += dir) {
        const b = dir > 0 ? j - 1 : j; // the boundary between atoms b and b + 1
        const left = atoms[b]!;
        const right = atoms[b + 1]!;
        const bx = (left.lx + left.w / 2 + right.lx - right.w / 2) / 2;
        // The lever: from the blow to the boundary, never under half its height (the boundary bends about its edge).
        if (side * Math.max(Math.abs(bx - from), Math.min(left.h, right.h) / 2) > cohesionStrength(left, right)) {
          cuts.push(b);
          events.push({ kind: "cut", a: left.key, b: right.key });
          // A brittle material's crack runs on (P3 B1): `crackCarry` of the load goes past the
          // break, levered from it. Without it (words) the first break on a side ends the crack.
          const carry = bondCrackCarry(left, right);
          if (carry <= 0) break;
          side *= carry;
          from = bx;
          continue;
        }
        if (!attached[j]) continue;
        const rest = crack(j, side);
        if (rest === null) break;
        side = rest;
      }
    }
    const removed = new Set(cuts.map((b)=>c.bonds[b]));
    const surviving=c.bonds.filter((e)=>!removed.has(e));
    const runs=host.runsOf(atoms,surviving);
    // What would come off: each run with no attachment left. All of it may, or the line takes the whole blow, as a solid would.
    const off = runs.filter((run) => run.every((j) => !attached[j]));
    if (off.length > 0 && !host.roomFor(off.length, off.flat().map((j) => atoms[j]!))) return { loose: null, taken: total };
    atoms.forEach((a, j) => (a.attached = attached[j]!));
    c.bonds=surviving;
    host.pieceEvents.push(...events);
    const mine = runs.findIndex((run) => run.includes(k));
    // Hung by settleRuns if its run came off; a run still attached keeps no pending hinge.
    for (const id of host.settleRuns(c, runs, mine)) delete host.compounds.get(id)?.hinge;
    if (!c.loose) return { loose: null, taken: total };
    // The part of the blow its attachments didn't take, and no more than this free body would take from the striker.
    const free = host.impulseOf(r, at, n, host.bodyAt(c.body, at, n).inv, { x: 0, y: 0 });
    const share = total > 0 ? Math.min(Math.max(0, total - absorbed), free ? Math.hypot(free.x, free.y) : 0) / total : 0;
    if (share > 0) c.body.applyLinearImpulse({ x: m(blow.x * share), y: m(blow.y * share) }, { x: m(at.x), y: m(at.y) }, true);
    host.capSpeed(c.body);
    return { loose: c.id, taken: Math.min(total, absorbed + share * total) };
  };
  /**
   * A strike (L4, L5): the first thing along the path from `from` to `to` takes it — a
   * solid, a prop (not the striker, not one in the hand) or a live word — at the
   * contact point, with the impulse along that face's normal. A prop takes it as a
   * body; a live word through its attachment and cohesion (loadPath). A striking prop
   * gets the reaction.
   */
  /** Internal strikes during a step share that step's remaining budget. */
  host.hitProp = (id: number, at: { x: number; y: number }, n: ContactNormal, r: StrikeRecord,
    react: (j: { x: number; y: number }) => void): StrikeResult => {
    const body = host.props.get(id)!.body;
    if (!body.isDynamic()) return { hit: "prop", id, at, impulse: { x: 0, y: 0 } };
    const b = host.bodyAt(body, at, n);
    const j = host.impulseOf(r, at, n, b.inv, b.v);
    if (!j) return { hit: "prop", id, at, impulse: { x: 0, y: 0 } };
    body.applyLinearImpulse({ x: m(j.x), y: m(j.y) }, { x: m(at.x), y: m(at.y) }, true);
    host.capSpeed(body);
    const struck = host.compounds.get(id);
    if (struck?.loose && struck.atoms.length > 1) host.contactLoads.set(struck.id, [...(host.contactLoads.get(struck.id) ?? []), { x: at.x, y: at.y, jx: j.x, jy: j.y, impact: true }]);
    react(j);
    return { hit: "prop", id, at, impulse: j };
  };
  /**
   * One solid contact for a striker at its sweep's contact (ruling 5): back where the sweep met the
   * face, its closing speed along the face's normal reversed by the strike's restitution, the rest kept.
   */
  const solidResponse = (striker: Prop, r: StrikeRecord, t: number, n: { nx: number; ny: number }, at: { x: number; y: number }, back: number): void => {
    const body = striker.body;
    if (!body.isDynamic()) return;
    // Only a striker coming from outside the face meets it: one that starts on it, or past it, already did.
    if ((r.from.x - at.x) * n.nx + (r.from.y - at.y) * n.ny < back - 1e-6) return;
    const v = body.getLinearVelocity();
    const into = v.x * n.nx + v.y * n.ny; // negative: closing on the face
    if (into >= 0) return;
    const e = host.pieceTuning().strikeRestitution;
    body.setTransform({ x: m(lerp(r.from.x, r.to.x, t)), y: m(lerp(r.from.y, r.to.y, t)) }, body.getAngle());
    body.setLinearVelocity({ x: v.x - (1 + e) * into * n.nx, y: v.y - (1 + e) * into * n.ny });
  };
  host.strikeNow = (r: StrikeRecord, mode: "manual" | "sensor" = "manual"): StrikeResult => {
    const grow = r.half ?? { x: 0, y: 0 };
    type Target = { kind: "solid"; id: number; box: Box2 } | { kind: "prop"; id: number; box: Box2 } | { kind: "piece"; c: Compound; k: number; box: Box2 };
    let best: { t: number; nx: number; ny: number; target: Target } | null = null;
    const consider = (target: Target) => {
      const h = host.rayBox(r.from, r.to, target.box, grow);
      if (!h) return;
      // A live surface can also be a static scanner solid. Only its own exact face
      // may be replaced on a tie; an unrelated nearer wall still blocks it.
      const ownFace = best && best.target.kind === "solid" && target.kind === "piece" &&
        target.c.atoms[target.k]!.sourceSolid === best.target.id &&
        Math.abs(h.t - best.t) < 1e-8;
      if (!best || h.t < best.t || ownFace) best = { ...h, target };
    };
    const x0 = Math.min(r.from.x, r.to.x) - grow.x;
    const x1 = Math.max(r.from.x, r.to.x) + grow.x;
    const y0 = Math.min(r.from.y, r.to.y) - grow.y;
    const y1 = Math.max(r.from.y, r.to.y) + grow.y;
    // The boot reaches a little below his feet (to the line he stands on): the solid under him
    // would take every kick at its start. A solid rising above his feet (a kerb, a wall) still does.
    const floor = r.floor === undefined ? Infinity : r.floor - FLOOR_SLACK_PX;
    for (const s of host.level.solidsIn(x0, y0, x1, y1)) if (s.y < floor) consider({ kind: "solid", id: s.id, box: { x: s.x + s.w / 2, y: s.y + s.h / 2, w: s.w, h: s.h, angle: 0 } });
    for (const prop of [...host.props.values()].sort((a, b) => a.id - b.id)) {
      if (r.attachedOnly || prop.id === r.prop || prop.plane !== "play") continue;
      const c = host.compounds.get(prop.id);
      if (c) for (const a of c.atoms) consider({ kind: "prop", id: prop.id, box: host.atomBox(c, a) });
      else {
        const p = prop.body.getPosition();
        consider({ kind: "prop", id: prop.id, box: { x: px(p.x), y: px(p.y), w: prop.w, h: prop.h, angle: prop.body.getAngle() } });
      }
    }
    for (const c of [...host.compounds.values()].sort((a, b) => a.id - b.id)) {
      if (c.loose) continue;
      c.atoms.forEach((a, k) => consider({ kind: "piece", c, k, box: host.atomBox(c, a) }));
    }
    const hit = best as { t: number; nx: number; ny: number; target: Target } | null;
    if (!hit || (mode === "sensor" && impactPolicy(hit.target.kind, mode) === "blocked")) return { hit: "none" };
    // A solid landing can only break its own attached material. Keep the
    // ordinary occlusion test above, and never impulse an unrelated body.
    if (r.supportSolid !== undefined &&
        (hit.target.kind !== "piece" || hit.target.c.atoms[hit.target.k]!.sourceSolid !== r.supportSolid)) {
      return { hit: "none" };
    }
    const n = { nx: hit.nx, ny: hit.ny };
    // On the target's own face: back from the grown face by the striker's half-size along the normal.
    const back = Math.abs(n.nx) * grow.x + Math.abs(n.ny) * grow.y;
    // and along the face, onto the target (a striker taller than the target meets it on its face, not beside it).
    const at = host.onBox(hit.target.box, { x: lerp(r.from.x, r.to.x, hit.t) - n.nx * back, y: lerp(r.from.y, r.to.y, hit.t) - n.ny * back });
    const striker = r.prop !== undefined ? host.props.get(r.prop) : undefined;
    const react = (j: { x: number; y: number }) => {
      if (striker && striker.body.isDynamic()) striker.body.applyLinearImpulse({ x: m(-j.x), y: m(-j.y) }, { x: m(at.x), y: m(at.y) }, true);
    };
    const target = hit.target;
    if (target.kind === "solid") return { hit: "solid", id: target.id, at };
    if (target.kind === "prop") {
      return host.hitProp(target.id, at, n, r, react);
    }
    const atom = target.c.atoms[target.k]!.key;
    const j = host.impulseOf(r, at, n, 0, { x: 0, y: 0 });
    if (!j) return { hit: "piece", id: target.c.id, atom, at, impulse: { x: 0, y: 0 }, taken: 0, loose: null };
    const id = target.c.id;
    host.refusedForRoom = false;
    const loaded = host.loadPath(target.c, target.k, r, at, n, j);
    // Refused for want of room (L8, triage ruling 5): the word stays, so it meets the prop as solid
    // matter, once. Not when a real fixture is there (a scanned solid under the word): the solver resolved it.
    if (mode === "sensor" && loaded.loose === null && host.refusedForRoom && striker && target.c.atoms[target.k]!.sourceSolid === undefined) {
      solidResponse(striker, r, hit.t, n, at, back);
    }
    // A swept sensor strike loads attached material only (physics plan, L4/L5): the prop
    // pays for what it breaks, but a strike that breaks nothing gives it no second,
    // scripted impulse. Its landing stays the solver's contact, which makes the hit
    // (reaction regression from f4b700d: the reaction slowed falling props under hitSpeedMin).
    if (mode !== "sensor" || loaded.loose !== null) react(j);
    return { hit: "piece", id, atom, at, impulse: j, ...loaded };
  };
  host.strike = (r: StrikeRecord, g?: FractureGate): StrikeResult => { host.open(g); return host.strikeNow(r); };
  /** A contact with an attached word's sensor: noted for a prop not in the hand. True for any contact with one. */
  host.pieceContact = (contact: Contact): boolean => {
    const a = contact.getFixtureA().getUserData() as AtomData | PropData | Geometry | null;
    const b = contact.getFixtureB().getUserData() as AtomData | PropData | Geometry | null;
    const isAtom = (d: typeof a): d is AtomData => d !== null && "atom" in d;
    if (!isAtom(a) && !isAtom(b)) return false;
    const other = isAtom(a) ? b : a;
    if (other !== null && "prop" in other) {
      const prop = host.props.get(other.prop);
      if (prop) host.sensorMeets.add(prop.id); // only Play props meet pieces (ADR-031)
    }
    return true;
  };
  /** After a step: each prop that met an attached word strikes along its path this step, from where the step began. */
  host.strikeWithProps = (): void => {
    if (!opts.pieces) {
      host.sensorMeets.clear();
      return;
    }
    // Sensors have no continuous collision detection. Sweep fast moving
    // bodies even when the solver did not report a sensor contact. The nearest
    // physical obstacle still occludes the sensor, without a second impulse.
    if (!host.attachedAtomCount()) { host.sensorMeets.clear(); return; }
    const candidates = new Set(host.sensorMeets);
    for (const [id, v] of host.velocityAtStepStart) if (Math.hypot(v.x, v.y) >= host.physics.hitSpeedMin) candidates.add(id);
    for (const id of [...candidates].sort((a, b) => a - b)) {
      const prop = host.props.get(id);
      const start = host.posesAtStepStart.get(id)?.now;
      const v0 = host.velocityAtStepStart.get(id);
      if (!prop || !start || !v0 || prop.plane !== "play") continue;
      const p = prop.body.getPosition();
      const compound = host.compounds.get(id);
      if (PREVIEW && compound?.assembly.geometry === "fixtures") {
        host.note("ww-preview-sim-fixtures");
        // Sweep real fixture centres, never the empty bounding hull. At most
        // one sensor strike per rigid body per step (shared fracture budget).
        for (const a of compound.atoms) {
          const from = { x: start.x + a.lx * Math.cos(start.angle) - a.ly * Math.sin(start.angle),
            y: start.y + a.lx * Math.sin(start.angle) + a.ly * Math.cos(start.angle) };
          const to = host.atomBox(compound, a);
          const half = host.halfBounds(a.w, a.h, to.angle);
          const v = { x: v0.x - v0.omega * (from.y - v0.cy), y: v0.y + v0.omega * (from.x - v0.cx) };
          const hit = host.strikeNow({ from, to, v, mass: prop.body.getMass(), prop: id,
            half: { x: half.hw, y: half.hh } }, "sensor");
          if (hit.hit !== "none") break;
        }
      } else {
        const half = host.halfBounds(prop.w, prop.h, prop.body.getAngle());
        host.strikeNow({ from: { x: start.x, y: start.y }, to: { x: px(p.x), y: px(p.y) }, v: v0, mass: prop.body.getMass(), prop: id, half: { x: half.hw, y: half.hh } }, "sensor");
      }
    }
    host.sensorMeets.clear();
  };
};
