// Bodies (P2 A1): ordinary props and the views the rest of the engine reads: carry, throw,
// place, surfaces, poses, supports.
import { AABB, Box, type Body } from "planck";
import { FIXED_DT, type PropSurface } from "../world.js";
import { type Host, SUPPORT_NORMAL, PREVIEW, m, px, type PropState, type NewProp, type AtomState, type PropData, type AtomData, type PhysicsOptions, type Prop } from "./host.js";
import type { JayLoad } from "../world.js";
import { filterFor } from "./planes.js";

export const installBodies = (host: Host, opts: PhysicsOptions): void => {
  /** Every atom of a compound (attached or loose) where it is now: key, centre, size, angle, and whether it's attached. */
  host.atomsOf = (id: number): AtomState[] => {
    const c = host.compounds.get(id) ?? host.dormantCompound(id)?.compound;
    if (!c) return [];
    return c.atoms.map((a) => {
      const b = host.atomBox(c, a);
      return { key: a.key, x: b.x, y: b.y, w: a.w, h: a.h, angle: b.angle, attached: a.attached };
    });
  };
  /** A new carried prop at its spot (centre, px), or null when maxDynamicProps are out. */
  host.addProp = (p: NewProp): number | null => {
    if (host.props.size >= host.physics.maxDynamicProps) return null;
    if (!(p.w > 0 && p.h > 0) || ![p.x,p.y,p.w,p.h].every(Number.isFinite)) throw new Error("addProp: finite position and positive size required");
    if (p.matter && !host.uniqueMatter([...Array.from(host.compounds.values(),c=>c.atoms),...host.dormantMatter(),host.ordinaryMatter(),[p.matter]])) return null;
    const matter = p.matter ? { key:p.matter.key, ...(p.matter.sourceSpan ? {sourceSpan:{...p.matter.sourceSpan}} : {}) } : undefined;
    const id = host.nextId++;
    const body = host.world.createBody({ type: "kinematic", position: { x: m(p.x), y: m(p.y) }, allowSleep: true });
    body.createFixture(new Box(m(p.w / 2), m(p.h / 2)), {
      density: host.physics.density[p.kind], // mass = area × density (Section 5.8)
      friction: host.physics.friction,
      restitution: host.physics.restitution,
      filterCategoryBits: filterFor("near", false).categoryBits, // in his hand: Near (ADR-031), so it pushes nothing in Play
      filterMaskBits: filterFor("near", false).maskBits,
      userData: { prop: id } satisfies PropData,
    });
    host.props.set(id, { id, kind: p.kind, w: p.w, h: p.h, body, mode: "carried", plane: "near", ...(matter ? {matter} : {}) });
    return id;
  };
  host.get = (id: number) => {
    const prop = host.props.get(id);
    if (!prop) throw new Error(`no prop ${id}`);
    return prop;
  };
  /** Actual shape hit for hollow fixture bodies; never select the empty cavity. */
  host.fixtureBody = (id: number): boolean => PREVIEW && (host.compounds.get(id) ?? host.dormantCompound(id)?.compound)?.assembly.geometry === "fixtures";
  host.fixtureAt = (id: number, x: number, y: number, slack = 0): boolean | null => {
    const c = host.compounds.get(id) ?? host.dormantCompound(id)?.compound;
    if (!c || c.assembly.geometry !== "fixtures") return null; // legacy selection rules
    return c.atoms.some((a) => {
      const box = host.atomBox(c,a);
      const cos = Math.cos(box.angle), sin = Math.sin(box.angle);
      const dx = x-box.x, dy = y-box.y;
      return Math.abs(dx*cos+dy*sin) <= a.w/2+slack && Math.abs(-dx*sin+dy*cos) <= a.h/2+slack;
    });
  };
  /** Carry: the prop follows the target (centre, px), arriving at the next step. */
  host.carry = (id: number, x: number, y: number, angle?: number): void => {
    host.awaken(id); // ADR-030: moving it wakes its island
    const prop = host.get(id);
    host.unhook(id); // in his hand: off its hinge at once (B2)
    if (prop.mode !== "carried") {
      // Pick up (Play → Near, ADR-031): in his hand it meets nothing in Play, so it follows
      // the hand without pushing, dragging or waking debris.
      host.setPlane(prop, "near");
      prop.mode = "carried";
      prop.body.setBullet(false);
      prop.body.setType("kinematic");
      prop.body.setAngularVelocity(0);
    }
    // A hollow shell in his hand takes the loose matter in its cavity with it (cargo released
    // with it may come loose a step later), so cargo rides in it and can spill: into Near,
    // then back into Play once its spot is clear.
    if (host.fixtureBody(id)) for (const cargo of host.cargoOf(prop)) host.setPlane(cargo, "near");
    const c = prop.body.getPosition();
    const vx = (m(x) - c.x) / FIXED_DT, vy = (m(y) - c.y) / FIXED_DT;
    const speed = px(Math.hypot(vx,vy));
    const share = PREVIEW && host.compounds.get(id)?.assembly.geometry === "fixtures" && speed > 600 ? 600 / speed : 1;
    prop.body.setLinearVelocity({ x:vx*share, y:vy*share });
    // Explicit tilt is continuous kinematic rotation, not setting contents'
    // poses. The ordinary carry call stops rotation exactly as before.
    const delta = angle === undefined || !Number.isFinite(angle) ? 0 : Math.atan2(Math.sin(angle - prop.body.getAngle()), Math.cos(angle - prop.body.getAngle()));
    const spinCap = opts.pieces?.maxSpinRadS;
    const limit = spinCap !== undefined && Number.isFinite(spinCap) && spinCap > 0 ? spinCap : 8;
    prop.body.setAngularVelocity(Math.max(-limit, Math.min(limit, delta / FIXED_DT)));
    prop.body.setAwake(true);
  };
  /**
   * Throw: a dynamic bullet with the velocity (px/s), capped, plus a seeded spin. One in his
   * hand is let go only where there's room (triage ruling 3, amended): where it is, or the nearest
   * clear spot along the throw, then in front of him, behind, down and up; with none, it stays in
   * his hand and false comes back.
   */
  host.throwProp = (id: number, vx: number, vy: number, facing?: 1 | -1): boolean => {
    host.awaken(id); // ADR-030: moving it wakes its island
    const prop = host.get(id);
    if (prop.mode === "carried") {
      const spot = host.releaseSpot(prop, vx, vy, facing);
      if (!spot) return false;
      prop.body.setTransform({ x: m(spot.x), y: m(spot.y) }, prop.body.getAngle());
    }
    const speed = Math.hypot(vx, vy);
    const k = speed > host.speedCapPx ? host.speedCapPx / speed : 1;
    prop.mode = "flying";
    prop.body.setType("dynamic");
    host.letGo(prop); // Near → Play once its spot is clear (ADR-031)
    prop.body.setBullet(true);
    prop.body.setLinearVelocity({ x: m(vx * k), y: m(vy * k) });
    prop.body.setAngularVelocity((host.rng() * 2 - 1) * host.physics.throwSpin);
    prop.body.setAwake(true);
    return true;
  };
  /** Whether a throw from the hand would be let go (ruling 3), without moving anything. */
  host.mayRelease = (id: number, vx: number, vy: number, facing?: 1 | -1): boolean => {
    const prop = host.props.get(id);
    return !prop || prop.mode !== "carried" || host.releaseSpot(prop, vx, vy, facing) !== null;
  };
  /** Put down (ADR-024, decision 1): a dynamic prop at (x, y) px, still and upright (or at `angle`), to rest where it's placed. */
  host.placeProp = (id: number, x: number, y: number, angle = 0): void => {
    host.awaken(id); // ADR-030: moving it wakes its island
    const prop = host.get(id);
    host.unhookIfMoved(id, x, y, angle); // put somewhere: off its hinge unless turned about its pivot (B2)
    prop.mode = "flying";
    prop.body.setType("dynamic");
    prop.body.setBullet(false);
    prop.body.setTransform({ x: m(x), y: m(y) }, angle);
    // Its contacts outlive the move, but not their one-way verdicts: a line it was on top
    // of may be over it now. Judged again where it is put, at the next pre-solve.
    for (let e = prop.body.getContactList(); e; e = e.next) host.onTop.delete(e.contact);
    host.letGo(prop); // where it is put: Near → Play once its spot is clear (ADR-031)
    prop.body.setLinearVelocity({ x: 0, y: 0 });
    prop.body.setAngularVelocity(0);
    prop.body.setAwake(true);
    host.posesAtStepStart.delete(id);
  };
  /** Half the bounds of a w × h box turned by `angle`. */
  host.halfBounds = (w: number, h: number, angle: number) => {
    const c = Math.abs(Math.cos(angle));
    const sn = Math.abs(Math.sin(angle));
    return { hw: (w * c + h * sn) / 2, hh: (w * sn + h * c) / 2 };
  };
  /**
   * The upper edge of a w × h box centred at (x, y), turned by `angle`: left to right
   * through its highest corner (ADR-024, decision 3). Level, it's the top side.
   */
  host.upperEdge = (x: number, y: number, w: number, h: number, angle: number): (readonly [number, number])[] => {
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    if (Math.abs(sn) < 1e-9 || Math.abs(c) < 1e-9) {
      const { hw, hh } = host.halfBounds(w, h, angle);
      return [
        [x - hw, y - hh],
        [x + hw, y - hh],
      ];
    }
    const corners = ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const).map(
      ([u, v]) => [x + u * c - v * sn, y + u * sn + v * c] as const,
    );
    const left = corners.reduce((a, b) => (b[0] < a[0] ? b : a));
    const right = corners.reduce((a, b) => (b[0] > a[0] ? b : a));
    const high = corners.reduce((a, b) => (b[1] < a[1] ? b : a));
    return [left, high, right];
  };
  /** Every uncarried prop's upper edge, in id order (a carried prop isn't a surface). */
  host.surfaces = (): PropSurface[] => {
    const out: PropSurface[] = [];
    for (const prop of [...host.props.values()].sort((a, b) => a.id - b.id)) {
      if (prop.mode === "carried") continue;
      const compound = host.compounds.get(prop.id);
      if (PREVIEW && compound?.assembly.geometry === "fixtures") {
        host.note("ww-preview-sim-fixtures");
        const pose = host.posesAtStepStart.get(prop.id)?.now;
        for (const atom of compound.atoms) {
          const box = host.atomBox(compound, atom);
          const previous = pose ? {
            x: pose.x + atom.lx * Math.cos(pose.angle) - atom.ly * Math.sin(pose.angle),
            y: pose.y + atom.lx * Math.sin(pose.angle) + atom.ly * Math.cos(pose.angle),
            angle: pose.angle,
          } : box;
          const v = prop.body.getLinearVelocityFromWorldPoint({ x:m(box.x), y:m(box.y) });
          out.push({ id:prop.id, fixture:atom.key, edge:host.upperEdge(box.x,box.y,box.w,box.h,box.angle),
            previousEdge:host.upperEdge(previous.x,previous.y,box.w,box.h,previous.angle),
            dx:box.x-previous.x, dy:box.y-previous.y, vx:px(v.x), vy:px(v.y) });
        }
        continue;
      }
      const c = prop.body.getPosition();
      const v = prop.body.getLinearVelocity();
      const x = px(c.x);
      const y = px(c.y);
      const start = host.posesAtStepStart.get(prop.id)?.now ?? { x, y, angle: prop.body.getAngle() };
      out.push({ id: prop.id, edge: host.upperEdge(x, y, prop.w, prop.h, prop.body.getAngle()),
        previousEdge: host.upperEdge(start.x, start.y, prop.w, prop.h, start.angle),
        dx: x - start.x, dy: y - start.y, vx: px(v.x), vy: px(v.y) });
    }
    return out;
  };
  /** Jay stands on a prop (ADR-029, decision 5): his weight presses it at his feet during the next step. */
  host.bear = (load: JayLoad | null): void => {
    host.jayLoad = load;
  };
  /**
   * His weight, massKg × g, shared between the points where his feet meet the prop. Off its
   * centre of mass that is a torque: a rule across a support tips toward his end (T9).
   * Nothing on a held prop, or on matter that isn't dynamic.
   */
  /** The most his weight presses a body with, as a multiple of its own mass (the solver's stable range). */
  const LOAD_RATIO = 10;
  /**
   * His weight comes on over this many steps when he steps onto a body (P3 B2, architect on #327):
   * all at once, ten times a light body's weight sank one end into its support and the solver
   * popped the other up. A landing's blow is the impact's, not his weight's.
   */
  const LOAD_RAMP_STEPS = 6;
  let ramp = { id: -1, steps: 0 };
  /**
   * The most his weight reaches a lighter body under that one with, as a multiple of its own mass
   * (the solver's stable mass ratio across a stack: past it the upper body's corner sinks into
   * the lower one, T6).
   */
  const SUPPORT_RATIO = 4;
  /** The lightest dynamic body holding `id` up, through any depth of the stack under it (kg); Infinity if none. */
  const lightestUnder = (id: number): number => {
    const pairs = host.supports();
    let lightest = Infinity;
    const seen = new Set([id]);
    const queue = [id];
    while (queue.length > 0) {
      const upper = queue.shift()!;
      for (const [lower, up] of pairs) {
        if (up !== upper || seen.has(lower)) continue;
        seen.add(lower);
        const body = host.props.get(lower)?.body;
        if (!body?.isDynamic()) continue;
        lightest = Math.min(lightest, body.getMass());
        queue.push(lower);
      }
    }
    return lightest;
  };
  /** Something other than him or his boot touches the body from below: the floor, a line, a body under it. */
  const heldFromBelow = (body: Body): boolean => {
    for (let e = body.getContactList(); e; e = e.next ?? null) {
      const c = e.contact;
      if (!c.isTouching() || !c.isEnabled() || e.other === host.jay || e.other === host.boot || c.getManifold().pointCount === 0) continue;
      const wm = c.getWorldManifold(null);
      if (!wm) continue;
      // The manifold's normal points from A to B: here, from the body into what it touches.
      const into = c.getFixtureA().getBody() === body ? wm.normal : { x: -wm.normal.x, y: -wm.normal.y };
      if (into.y >= SUPPORT_NORMAL) return true;
    }
    return false;
  };
  /** The same weight on the same prop at the same points (within half a px) as last step. */
  const sameLoad = (a: JayLoad | null, b: JayLoad): boolean => {
    if (!a || !("id" in a) || !("id" in b) || a.id !== b.id || a.massKg !== b.massKg || a.points.length !== b.points.length) return false;
    return a.points.every((p, i) => Math.abs(p.x - b.points[i]!.x) <= 0.5 && Math.abs(p.y - b.points[i]!.y) <= 0.5);
  };
  host.applyJayLoad = (): void => {
    const load = host.jayLoad;
    const borne = host.jayLoadBorne;
    host.jayLoadBorne = load;
    const prop = load && "id" in load ? host.props.get(load.id) : undefined;
    if (!load || !("id" in load)) { ramp = { id: -1, steps: 0 }; return; }
    if (!prop || prop.mode === "carried" || !prop.body.isDynamic() || load.points.length === 0) return;
    // P2 exit 2 (owner, 2026-12-29: letters at 23.87 and 30.55 m/s): his weight presses a body only
    // while something holds it up. A letter falling with him under his feet was pushed down by ten
    // times its own weight, eleven g in all, and reached Planck's per-step clamp; falling together,
    // nothing presses.
    if (!heldFromBelow(prop.body)) return;
    // The solver stays stable only within a mass ratio: on a body much lighter than him his
    // weight is that body's LOAD_RATIO times its own, and a 70 kg wizard on a 0.5 kg word
    // doesn't shove the stack under it apart.
    // And through it, a lighter body under it takes at most SUPPORT_RATIO times its own (T6).
    const massKg = Math.min(load.massKg, LOAD_RATIO * prop.body.getMass(), SUPPORT_RATIO * lightestUnder(load.id));
    ramp = ramp.id === load.id ? { id: load.id, steps: Math.min(LOAD_RAMP_STEPS, ramp.steps + 1) } : { id: load.id, steps: 1 };
    const share = (massKg * host.world.getGravity().y) / load.points.length * (ramp.steps / LOAD_RAMP_STEPS);
    // His weight wakes a resting prop (decision 5) when it is new or has changed: he stepped
    // on, moved along it, or his mass changed. A prop that fell asleep under the same weight is
    // in balance with it and stays asleep. Waking it each time it slept kept it from ever
    // resting (the B4 settle flake: asleep for a step every half second).
    // While it ramps on, his weight is still changing: it wakes the prop each step.
    const wake = !sameLoad(borne, load) || ramp.steps < LOAD_RAMP_STEPS;
    for (const p of load.points) prop.body.applyForce({ x: 0, y: share }, { x: m(p.x), y: m(p.y) }, wake);
    // A loose compound's fracture (L3) balances every load on it this step: the contacts the
    // solver reports and, here, his weight where his feet press. Without it the support's push
    // against his weight bent the body alone, and a rule across a support broke under him at once.
    const c = host.compounds.get(load.id);
    // A sleeping body's contacts aren't solved this step: its support's push isn't reported, and
    // his weight alone would bend it.
    if (c?.loose && c.atoms.length > 1 && prop.body.isAwake()) {
      const list = host.contactLoads.get(c.id) ?? [];
      for (const p of load.points) list.push({ x: p.x, y: p.y, jx: 0, jy: px(share * FIXED_DT), weight: true });
      host.contactLoads.set(c.id, list);
    }
  };
  /** A dormant compound's state from its record: where it went dormant, at rest (ADR-030). */
  host.dormantState = (id: number): PropState | null => {
    const d = host.dormantProp(id);
    if (!d) return null;
    return { id, kind: d.prop.kind, x: d.pose.x, y: d.pose.y, w: d.prop.w, h: d.prop.h, angle: d.pose.angle, vx: 0, vy: 0, mode: "resting", plane: d.prop.plane, sleeping: true, dormant: true };
  };
  host.state = (prop: Prop): PropState => {
    const c = prop.body.getPosition();
    const v = prop.body.getLinearVelocity();
    return {
      id: prop.id,
      kind: prop.kind,
      x: px(c.x),
      y: px(c.y),
      w: prop.w,
      h: prop.h,
      angle: prop.body.getAngle(),
      vx: px(v.x),
      vy: px(v.y),
      mode: prop.mode,
      plane: prop.plane,
      ...(prop.plane === "back" && prop.pocket !== undefined ? { pocket: prop.pocket } : {}),
      sleeping: !prop.body.isAwake(),
    };
  };
  /**
   * Who holds whom up (A2): every touching contact between two props whose normal points
   * up into one of them, as [lower, upper] ids, in id order. From the solver's contacts,
   * never from boxes.
   */
  host.supports = (): [number, number][] => {
    const idOf = new Map<Body, number>();
    for (const prop of host.props.values()) idOf.set(prop.body, prop.id);
    const out: [number, number][] = [];
    for (let c = host.world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching() || !c.isEnabled()) continue;
      const a = idOf.get(c.getFixtureA().getBody());
      const b = idOf.get(c.getFixtureB().getBody());
      if (a === undefined || b === undefined || a === b) continue;
      // The world manifold's normal points from A to B; down is +y on the page.
      const n = c.getWorldManifold(null)?.normal;
      if (!n) continue;
      if (n.y < -SUPPORT_NORMAL) out.push([a, b]);
      else if (n.y > SUPPORT_NORMAL) out.push([b, a]);
    }
    return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  };
  /** A prop's fixtures' bounds now (the union of their AABBs), page px. */
  host.bounds = (id: number): { x: number; y: number; w: number; h: number } => {
    const rest = host.dormantCompound(id);
    if (rest) return host.dormantBounds(rest.compound);
    const body = host.get(id).body;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let f = body.getFixtureList(); f; f = f.getNext()) {
      const shape = f.getShape();
      // Planck pads a polygon's bounds by its skin radius: the body's own edge is inside it.
      const skin = shape.getRadius();
      for (let i = 0; i < shape.getChildCount(); i++) {
        const box = new AABB();
        shape.computeAABB(box, body.getTransform(), i);
        x0 = Math.min(x0, box.lowerBound.x + skin);
        y0 = Math.min(y0, box.lowerBound.y + skin);
        x1 = Math.max(x1, box.upperBound.x - skin);
        y1 = Math.max(y1, box.upperBound.y - skin);
      }
    }
    return { x: px(x0), y: px(y0), w: px(x1 - x0), h: px(y1 - y0) };
  };
  /**
   * The props whose bounds meet a box (page px, edges included), in id order: Planck's
   * broadphase finds the candidates, so no query looks at every body (P2 A3).
   */
  host.bodiesIn = (b: { x: number; y: number; w: number; h: number }): number[] => {
    const found = new Set<number>();
    host.world.queryAABB(new AABB({ x: m(b.x), y: m(b.y) }, { x: m(b.x + b.w), y: m(b.y + b.h) }), (f) => {
      const data = f.getUserData() as Partial<PropData & AtomData> | null;
      const id = data?.prop ?? data?.piece;
      if (id !== undefined && host.props.has(id)) found.add(id);
      return true;
    });
    // Dormant matter (ADR-030) has no body but is still there: a restore must not land under it (I6).
    for (const d of host.dormantCompounds()) found.add(d.compound.id);
    return [...found].filter((id) => {
      const r = host.bounds(id);
      return r.x <= b.x + b.w && b.x <= r.x + r.w && r.y <= b.y + b.h && b.y <= r.y + r.h;
    }).sort((x, y) => x - y);
  };
};
