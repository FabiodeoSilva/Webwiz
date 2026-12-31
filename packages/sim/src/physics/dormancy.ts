// Dormancy (ADR-030, P2 B5, step 1: the sim). A whole island of sleeping loose matter gives up
// its bodies; the matter graph and the source ledger don't change (I1, I3). The island's record
// keeps each compound as it was (its atoms, bonds and assembly), each body's pose, and who rests
// on whom, keyed by matter, never by body. It wakes when Jay's box, or an awake body's box plus
// the margin, meets its box, or when the host asks (a strike, a grab, a layout change): bottom
// up, each body rebuilt at its recorded pose, at rest, only after the bodies it rests on exist,
// so stacks don't pop. Decisions depend only on sim state, in step counts, never clocks (rule 3);
// islands are ordered by their lowest matter key (decision 8). Off until the host turns it on.
import { Box as BoxShape, type Body, type Contact, type Fixture } from "planck";
import { FIXED_DT } from "../world.js";
import { PAGE } from "./hinges.js";
import { type Compound, type Hinge, type Host, type Pose, type Prop, m, px } from "./host.js";
import { filterFor } from "./planes.js";

/** ADR-030's settings: how long an island sleeps first, the wake margin, and the dormant-atom cap. */
export type DormancyOptions = {
  dormantAfterMs: number;
  wakeMarginPx: number;
  /** Owner decision (proposed 2,000): at it, the host reclaims dormant islands first, oldest then farthest. */
  maxDormantAtoms: number;
};
export const DEFAULT_DORMANCY: DormancyOptions = { dormantAfterMs: 1000, wakeMarginPx: 24, maxDormantAtoms: 2000 };

type Box = { x: number; y: number; w: number; h: number };
/** listIndex: the body's place in Planck's body list at rest, the order its solver visited it in. */
type Sleeper = { compound: Compound; prop: Omit<Prop, "body">; pose: Pose; listIndex: number; hinge?: HingeRecord };
/**
 * A hanging word's hinge while it is dormant (amended 2026-12-29): the atom it holds by (the matter
 * key of the attachment it hangs from) and, in 24 bytes, its anchor in the body's own frame (px),
 * the angle its stops are measured from, its stop (NaN: none), its strength and a rope's length
 * (NaN: a hinge). The body doesn't move while dormant, so its pose gives the pivot back exactly.
 */
type HingeRecord = { atom: string; f: Float32Array };
const recordOf = (h: Hinge, pose: Pose): HingeRecord => {
  const dx = h.x - pose.x, dy = h.y - pose.y, cos = Math.cos(pose.angle), sin = Math.sin(pose.angle);
  return { atom: h.atom, f: Float32Array.of(dx * cos + dy * sin, -dx * sin + dy * cos, h.angle0, h.limit ?? NaN, h.strength, h.rope ?? NaN) };
};
const hingeOf = (r: HingeRecord, pose: Pose): Omit<Hinge, "joint" | "anchor"> => {
  const [lx, ly, angle0, limit, strength, rope] = r.f as unknown as [number, number, number, number, number, number];
  const cos = Math.cos(pose.angle), sin = Math.sin(pose.angle);
  return { atom: r.atom, strength, x: pose.x + lx * cos - ly * sin, y: pose.y + lx * sin + ly * cos, angle0,
    ...(Number.isNaN(limit) ? {} : { limit }), ...(Number.isNaN(rope) ? {} : { rope }) };
};
/**
 * A touching pair's contact impulses at rest, keyed by matter (or by the static geometry's kind
 * and id), so that waking hands the solver back the weight each contact was carrying: without
 * them every fresh contact starts at zero and the stack sags and bounces while it finds its
 * weight again (the pop D3 forbids).
 */
type Warm = { a: string; points: { key: number; n: number; t: number }[] };
/** One dormant island: its compounds without bodies, who rests on whom (matter keys), its contacts' impulses, its box, and when it went dormant (step). */
export type DormantIsland = {
  id: number; key: string; sleepers: Sleeper[]; supports: [string, string][]; warm: Map<string, Warm>; box: Box; since: number;
  /**
   * Triage ruling 1 (F4): a wake that would pass the body cap waits, whole. Meanwhile its recorded
   * boxes are static solid ground (one static body, in its plane), so nothing falls into it.
   */
  ground: Body | null;
};
/** What the host sees of an island. */
export type DormantInfo = { id: number; key: string; compounds: number[]; atoms: number; box: Box; since: number };

/** A compound's matter key: its lowest atom key (decision 8). */
const keyOf = (c: Compound): string => c.atoms.map((a) => a.key).sort()[0] ?? "";
const meets = (a: Box, b: Box, margin = 0): boolean =>
  a.x - margin < b.x + b.w && b.x - margin < a.x + a.w && a.y - margin < b.y + b.h && b.y - margin < a.y + a.h;

export const installDormancy = (host: Host): void => {
  let nextIsland = 1;
  /** Impulses to hand back in the first solve after a wake, by fixture pair (cleared after it). */
  const warming = new Map<string, Warm>();
  /**
   * Woken bodies, not yet bullets again. Loose matter is a bullet (publication.ts), but Planck's
   * time-of-impact pass meets a re-created bullet's contacts as impacts and moves it: a resting
   * stack re-created as bullets twists by about a milliradian a step and wobbles for seconds
   * (D3's 5-high stack reached 39 px/s). A woken body is an ordinary body until it moves faster
   * than hitSpeedMin (2.5 px a step at 150 px/s, far under a word's thickness); then a bullet
   * again, checked before each solve, so a strike or a throw gets its continuous collision that
   * same step.
   */
  const unbulleted = new Set<Body>();
  /** From initHost, once the world exists. */
  host.initDormancy = () => {
    host.dormancy = null;
    host.dormant = new Map();
    host.sleepSince = new Map();
    host.activeRegion = null;
    host.bodyPressure = false;
    nextIsland = 1;
    warming.clear();
    unbulleted.clear();
    host.world.on("pre-solve", warmStart);
    host.world.on("post-solve", rebulletStruck);
  };
  /**
   * A strike in the solve (#271, the Architect's condition 3): a resting body that is no bullet,
   * struck hard by one touching it, is made fast and moved in the same step, before rebullet()
   * looks again. Planck reports post-solve after the island solve and before its time-of-impact
   * pass, so making it a bullet here gives that same step its continuous collision: a thin wall
   * or a thin body in its way stops it.
   */
  const rebulletStruck = (c: Contact): void => {
    for (const b of [c.getFixtureA().getBody(), c.getFixtureB().getBody()]) {
      if (!unbulleted.has(b)) continue;
      const v = b.getLinearVelocity();
      if (Math.hypot(px(v.x), px(v.y)) > host.physics.hitSpeedMin) { b.setBullet(true); unbulleted.delete(b); }
    }
  };

  /** One side of a contact, by matter: a loose compound's matter key and fixture index, or the static geometry's kind and id. */
  const sideOf = (f: Fixture): string | null => {
    const d = f.getUserData() as { prop?: number; kind?: string; id?: number } | null;
    if (d && typeof d.prop === "number") {
      const c = host.compounds.get(d.prop);
      if (!c) return null;
      let i = 0;
      for (let g = c.body.getFixtureList(); g && g !== f; g = g.getNext()) i++;
      return `${keyOf(c)}#${i}`;
    }
    if (d && typeof d.kind === "string" && typeof d.id === "number" && f.getBody().isStatic()) return `${d.kind}:${d.id}`;
    // A pocket's edges (ruling 1, F1): by block and edge, so a Back stack's floor contacts warm too.
    const pk = f.getUserData() as { pocket?: number } | null;
    if (pk && typeof pk.pocket === "number" && f.getBody().isStatic()) {
      let i = 0;
      for (let g = f.getBody().getFixtureList(); g && g !== f; g = g.getNext()) i++;
      return `pocket:${pk.pocket}#${i}`;
    }
    return null;
  };
  const pairOf = (c: Contact): { key: string; a: string } | null => {
    const a = sideOf(c.getFixtureA()), b = sideOf(c.getFixtureB());
    return a && b ? { key: a < b ? `${a}|${b}` : `${b}|${a}`, a } : null;
  };
  const warmStart = (contact: Contact): void => {
    if (warming.size === 0) return;
    const pair = pairOf(contact);
    const warm = pair && warming.get(pair.key);
    if (!pair || !warm) return;
    warming.delete(pair.key);
    const mf = contact.getManifold();
    const same = pair.a === warm.a;
    for (let i = 0; i < mf.pointCount; i++) {
      const pt = mf.points[i]!;
      const from = same ? warm.points.find((q) => q.key === pt.id.key) ?? warm.points[i] : warm.points[i];
      if (!from) continue;
      pt.normalImpulse = from.n;
      pt.tangentImpulse = same ? from.t : 0; // the other way round, the tangent's sign isn't the record's
    }
  };

  /** The union of a body's fixture bounds, page px. */
  const boxOfBody = (body: Body): Box | null => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let f = body.getFixtureList(); f; f = f.getNext()) {
      for (let i = 0; i < f.getShape().getChildCount(); i++) {
        const b = f.getAABB(i);
        x0 = Math.min(x0, px(b.lowerBound.x)); y0 = Math.min(y0, px(b.lowerBound.y));
        x1 = Math.max(x1, px(b.upperBound.x)); y1 = Math.max(y1, px(b.upperBound.y));
      }
    }
    return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  };
  const union = (boxes: readonly Box[]): Box => {
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    return { x: x0, y: y0, w: Math.max(...boxes.map((b) => b.x + b.w)) - x0, h: Math.max(...boxes.map((b) => b.y + b.h)) - y0 };
  };
  const looseCompound = (id: number): Compound | undefined => {
    const c = host.compounds.get(id);
    return c?.loose ? c : undefined;
  };

  /** Sleeping loose compounds joined by touching contacts, each island in matter-key order. */
  const islands = (): number[][] => {
    const asleep = new Set<number>();
    for (const prop of host.props.values()) if (looseCompound(prop.id) && prop.body.isDynamic() && !prop.body.isAwake() && prop.mode === "resting") asleep.add(prop.id);
    const idOf = new Map<Body, number>();
    for (const prop of host.props.values()) idOf.set(prop.body, prop.id);
    const links = new Map<number, Set<number>>();
    for (let c = host.world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching()) continue;
      const a = idOf.get(c.getFixtureA().getBody()), b = idOf.get(c.getFixtureB().getBody());
      if (a === undefined || b === undefined || a === b) continue;
      if (!links.has(a)) links.set(a, new Set());
      if (!links.has(b)) links.set(b, new Set());
      links.get(a)!.add(b); links.get(b)!.add(a);
    }
    const seen = new Set<number>(), out: number[][] = [];
    const order = [...asleep].sort((a, b) => (keyOf(host.compounds.get(a)!) < keyOf(host.compounds.get(b)!) ? -1 : 1));
    for (const start of order) {
      if (seen.has(start)) continue;
      // An island holds every prop it touches: one that is awake, or not loose matter, keeps it awake.
      const island: number[] = [], stack = [start];
      let whole = true;
      seen.add(start);
      while (stack.length) {
        const id = stack.pop()!;
        island.push(id);
        for (const n of links.get(id) ?? []) {
          if (!asleep.has(n)) { whole = false; continue; }
          if (!seen.has(n)) { seen.add(n); stack.push(n); }
        }
      }
      if (whole) out.push(island.sort((a, b) => (keyOf(host.compounds.get(a)!) < keyOf(host.compounds.get(b)!) ? -1 : 1)));
    }
    return out;
  };

  const steps = (ms: number) => Math.ceil(ms / 1000 / FIXED_DT);

  /** Decision 2: may this island go dormant now? */
  const mayRest = (ids: readonly number[], o: DormancyOptions): Box | null => {
    const inside = new Set(ids);
    for (const id of ids) {
      const since = host.sleepSince.get(id);
      // A hinge never bars it (amended 2026-12-29): asleep this long, its swing has stopped, and its
      // hinge is a support from attached matter, so it holds up nothing outside the island.
      if (since === undefined || host.stepCount - since < steps(o.dormantAfterMs)) return null;
    }
    // None supports a body outside the island.
    for (const [lower, upper] of host.supports()) if (inside.has(lower) && !inside.has(upper)) return null;
    const boxes = ids.map((id) => boxOfBody(host.get(id).body));
    if (boxes.some((b) => !b)) return null;
    const box = union(boxes as Box[]);
    // Not touching Jay (his box plus a pixel).
    const jay = host.jay ? boxOfBody(host.jay) : null;
    if (jay && meets(box, jay, 1)) return null;
    // Outside the active region, or the bodies are under pressure.
    if (host.activeRegion && meets(box, host.activeRegion, o.wakeMarginPx) && !host.bodyPressure) return null;
    return box;
  };

  const rest = (ids: readonly number[], box: Box): void => {
    const inside = new Set(ids);
    const keyById = new Map(ids.map((id) => [id, keyOf(host.compounds.get(id)!)] as const));
    const supports = host.supports().filter(([a, b]) => inside.has(a) && inside.has(b)).map(([a, b]) => [keyById.get(a)!, keyById.get(b)!] as [string, string]);
    const warm = new Map<string, Warm>();
    const bodies = new Set(ids.map((id) => host.get(id).body));
    for (let c = host.world.getContactList(); c; c = c.getNext()) {
      if (!c.isTouching() || !c.isEnabled()) continue;
      if (!bodies.has(c.getFixtureA().getBody()) && !bodies.has(c.getFixtureB().getBody())) continue;
      const pair = pairOf(c);
      if (!pair) continue;
      const mf = c.getManifold();
      warm.set(pair.key, { a: pair.a, points: mf.points.slice(0, mf.pointCount).map((pt) => ({ key: pt.id.key, n: pt.normalImpulse, t: pt.tangentImpulse })) });
    }
    const listIndex = new Map<Body, number>();
    let i = 0;
    for (let b = host.world.getBodyList(); b; b = b.getNext()) listIndex.set(b, i++);
    const sleepers: Sleeper[] = ids.map((id) => {
      const prop = host.get(id), c = host.compounds.get(id)!, p = prop.body.getPosition();
      const { body: _body, ...rest } = prop;
      const pose = { x: px(p.x), y: px(p.y), angle: prop.body.getAngle() }, h = host.hinges.get(id);
      return { compound: c, prop: rest, pose, listIndex: listIndex.get(prop.body)!, ...(h ? { hinge: recordOf(h, pose) } : {}) };
    });
    for (const id of ids) {
      const prop = host.get(id);
      const h = host.hinges.get(id);
      if (h) { host.world.destroyBody(h.anchor); host.hinges.delete(id); } // its joint goes with its body
      host.world.destroyBody(prop.body);
      host.props.delete(id);
      host.compounds.delete(id);
      host.sleepSince.delete(id);
      host.contactLoads.delete(id);
      host.steadyLoads.delete(id);
      host.sensorMeets.delete(id);
      host.posesAtStepStart.delete(id);
      host.velocityAtStepStart.delete(id);
      host.lastHit.delete(id);
    }
    const key = [...keyById.values()].sort()[0]!;
    const id = nextIsland++;
    host.dormant.set(id, { id, key, sleepers, supports, warm, box, since: host.stepCount, ground: null });
    host.pieceEvents.push({ kind: "dormant", island: id, ids: [...ids] });
  };

  /** Decision 6: the whole island, bottom up in support order, each body at its pose, at rest. */
  host.wakeIsland = (id: number): number[] => {
    const island = host.dormant.get(id);
    if (!island) return [];
    // Never past the body cap, never part of an island (ruling 1, F4): it waits, whole, as ground.
    if (host.props.size + island.sleepers.length > host.physics.maxDynamicProps) {
      if (!island.ground) island.ground = groundOf(island);
      return [];
    }
    dropGround(island);
    host.dormant.delete(id);
    const byKey = new Map(island.sleepers.map((s) => [keyOf(s.compound), s] as const));
    const made = new Set<string>(), order: Sleeper[] = [];
    const below = (k: string) => island.supports.filter(([, upper]) => upper === k).map(([lower]) => lower);
    const visit = (k: string, path: Set<string>) => {
      if (made.has(k) || path.has(k)) return;
      path.add(k);
      for (const lower of below(k).sort()) visit(lower, path);
      made.add(k);
      order.push(byKey.get(k)!);
    };
    for (const k of [...byKey.keys()].sort()) visit(k, new Set());
    // Planck prepends each new body to its list, and its solver visits bodies (and so contacts)
    // in list order: re-created last-first, they come back in the order they were solved in,
    // where the impulses handed back balance. In any other order they don't quite, and the
    // stack creeps (about 1 px/s within 10 steps in D3).
    for (const s of [...island.sleepers].sort((a, b) => b.listIndex - a.listIndex)) {
      const c = s.compound;
      // Its pocket first (ruling 1, F1): a Back island wakes on the same pocket floor.
      if (s.prop.plane === "back" && s.prop.pocket !== undefined) host.pocketFor(s.prop.pocket);
      c.body = host.world.createBody({ type: "dynamic", position: { x: m(s.pose.x), y: m(s.pose.y) }, angle: s.pose.angle, bullet: false });
      unbulleted.add(c.body);
      // In its record before its fixtures, so they are built in its own plane, not Play's.
      host.props.set(c.id, { ...s.prop, body: c.body, mode: "resting" });
      host.buildFixtures(c);
      c.body.setLinearVelocity({ x: 0, y: 0 });
      c.body.setAngularVelocity(0);
      c.body.setAwake(true);
      host.compounds.set(c.id, c);
      // On its hinge again before its first awake step, at the recorded pivot, angle, stops and strength.
      // Its atom is the hinge's anchor key: without it the hinge can't be re-made, so it lets go, with the cut.
      if (s.hinge && c.atoms.some((a) => a.key === s.hinge!.atom)) host.rehang(c, hingeOf(s.hinge, s.pose));
      else if (s.hinge) host.pieceEvents.push({ kind: "cut", a: s.hinge.atom, b: PAGE });
    }
    for (const [k, w] of island.warm) warming.set(k, w);
    host.pieceEvents.push({ kind: "woken", island: id, ids: order.map((s) => s.compound.id) });
    return order.map((s) => s.compound.id);
  };

  /** A waiting island's ground: each atom's recorded box, static, in the island's plane. */
  const groundOf = (island: DormantIsland): Body => {
    const body = host.world.createBody({ type: "static" });
    for (const s of island.sleepers) {
      const filter = filterFor(s.prop.plane, false);
      for (const a of s.compound.atoms) {
        const b = host.atomBox(s.compound, a);
        body.createFixture(new BoxShape(m(a.w / 2), m(a.h / 2), { x: m(b.x), y: m(b.y) }, b.angle), {
          friction: host.physics.friction, filterCategoryBits: filter.categoryBits, filterMaskBits: filter.maskBits, userData: { dormant: island.id },
        });
      }
    }
    return body;
  };
  const dropGround = (island: DormantIsland): void => {
    if (island.ground) host.world.destroyBody(island.ground);
    island.ground = null;
  };

  /** Woken bodies moving fast, or in his hand, are bullets again; gone ones are forgotten. */
  const rebullet = (): void => {
    for (const b of [...unbulleted]) {
      const prop = [...host.props.values()].find((q) => q.body === b);
      if (!prop) { unbulleted.delete(b); continue; }
      const v = b.getLinearVelocity();
      if (prop.mode === "carried" || Math.hypot(px(v.x), px(v.y)) > host.physics.hitSpeedMin) { b.setBullet(true); unbulleted.delete(b); }
    }
  };

  /** Wakes every island Jay's box, or an awake body's box plus the margin, meets (before the solve). */
  host.wakeNear = (): void => {
    rebullet();
    const o = host.dormancy;
    if (!o || host.dormant.size === 0) return;
    const near: Box[] = [];
    const jay = host.jay ? boxOfBody(host.jay) : null;
    if (jay) near.push(jay);
    for (const prop of host.props.values()) if (prop.body.isAwake() && prop.body.isDynamic()) { const b = boxOfBody(prop.body); if (b) near.push(b); }
    for (const island of [...host.dormant.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      if (near.some((b) => meets(island.box, b, o.wakeMarginPx))) host.wakeIsland(island.id);
    }
  };

  /** Wakes every island a box meets: a strike, a grab or a changed source (decision 6). */
  host.wakeIn = (box: Box): number[] => {
    const woken: number[] = [];
    for (const island of [...host.dormant.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) if (meets(island.box, box)) woken.push(...host.wakeIsland(island.id));
    return woken;
  };

  /** After the solve: who has slept how long, and which islands go dormant. */
  host.restIslands = (): void => {
    warming.clear(); // only the first solve after a wake
    rebullet();
    // A slow body needs no continuous collision, and a bullet at rest pressed into what it
    // touches gets a time-of-impact event every step, which wakes it in Planck (setAwake resets
    // its sleep timer): it never sleeps. Off below hitSpeedMin; rebullet() puts it back once fast.
    for (const prop of host.props.values()) {
      const b = prop.body;
      if (prop.mode === "carried" || !b.isDynamic() || !b.isBullet() || unbulleted.has(b)) continue;
      const v = b.getLinearVelocity();
      if (Math.hypot(px(v.x), px(v.y)) <= host.physics.hitSpeedMin) { b.setBullet(false); unbulleted.add(b); }
    }
    const o = host.dormancy;
    for (const prop of host.props.values()) {
      if (prop.body.isAwake() || prop.mode === "carried") host.sleepSince.delete(prop.id);
      else if (!host.sleepSince.has(prop.id)) host.sleepSince.set(prop.id, host.stepCount);
    }
    if (!o) return;
    for (const ids of islands()) {
      const box = mayRest(ids, o);
      if (box) rest(ids, box);
    }
  };

  /** Islands waiting for room under the body cap (the debug status counts them). */
  host.wakeDeferred = (): number => [...host.dormant.values()].filter((i) => i.ground).length;
  /** Every dormant atom's matter: still owned while its body is gone (ruling 1, F3; I1). */
  host.dormantMatter = () => [...host.dormant.values()].flatMap((i) => i.sleepers.map((s) => s.compound.atoms));

  /** Atoms held dormant now (the dormant-atom cap). */
  host.dormantAtoms = (): number => {
    let n = 0;
    for (const island of host.dormant.values()) for (const s of island.sleepers) n += s.compound.atoms.length;
    return n;
  };

  /**
   * Decision 5: dormant islands in the order the host reclaims them: oldest first, then
   * farthest from Jay, then by matter key. (An island never supports active matter: one that
   * did wouldn't have gone dormant, and active matter near it wakes it.)
   */
  host.dormantReclaimOrder = (): number[] => {
    const jay = host.jay ? boxOfBody(host.jay) : null;
    const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    const far = (b: Box) => (jay ? Math.hypot(centre(b).x - centre(jay).x, centre(b).y - centre(jay).y) : 0);
    return [...host.dormant.values()].sort((a, b) => a.since - b.since || far(b.box) - far(a.box) || (a.key < b.key ? -1 : 1)).map((i) => i.id);
  };

  /** The host restored an island's matter (L8 at a cap): its record goes; its compound ids for the host. */
  host.dropDormant = (id: number): number[] => {
    const island = host.dormant.get(id);
    if (!island) return [];
    dropGround(island);
    host.dormant.delete(id);
    return island.sleepers.map((s) => s.compound.id);
  };

  /** A dormant compound and its recorded pose, by compound id. */
  host.dormantCompound = (id: number): { compound: Compound; pose: Pose } | undefined => {
    for (const island of host.dormant.values()) for (const s of island.sleepers) if (s.compound.id === id) return { compound: s.compound, pose: s.pose };
    return undefined;
  };
  host.dormantHinge = (id: number) => {
    for (const island of host.dormant.values()) for (const s of island.sleepers) if (s.compound.id === id) return s.hinge ? hingeOf(s.hinge, s.pose) : undefined;
    return undefined;
  };
  host.dormantProp = (id: number): { prop: Omit<Prop, "body">; pose: Pose } | undefined => {
    for (const island of host.dormant.values()) for (const s of island.sleepers) if (s.compound.id === id) return { prop: s.prop, pose: s.pose };
    return undefined;
  };
  /** Its atoms' bounds, page px (the same edges a body's fixtures would have). */
  host.dormantBounds = (c: Compound): Box => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const a of c.atoms) {
      const b = host.atomBox(c, a);
      const cos = Math.abs(Math.cos(b.angle)), sin = Math.abs(Math.sin(b.angle));
      const hw = (a.w * cos + a.h * sin) / 2, hh = (a.w * sin + a.h * cos) / 2;
      x0 = Math.min(x0, b.x - hw); x1 = Math.max(x1, b.x + hw); y0 = Math.min(y0, b.y - hh); y1 = Math.max(y1, b.y + hh);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  /** Before anything moves or takes a dormant compound: its whole island wakes. False if it wasn't dormant. */
  host.awaken = (id: number): boolean => {
    for (const island of host.dormant.values()) if (island.sleepers.some((s) => s.compound.id === id)) { host.wakeIsland(island.id); return true; }
    return false;
  };
  /** The host restored one dormant compound (heal, L8, dismiss): out of its island's record, nothing woken. */
  host.forgetDormant = (id: number): boolean => {
    for (const island of host.dormant.values()) {
      const i = island.sleepers.findIndex((s) => s.compound.id === id);
      if (i < 0) continue;
      const key = keyOf(island.sleepers[i]!.compound);
      island.sleepers.splice(i, 1);
      island.supports = island.supports.filter(([a, b]) => a !== key && b !== key);
      for (const k of [...island.warm.keys()]) if (k.split("|").some((side) => side.startsWith(`${key}#`))) island.warm.delete(k);
      dropGround(island);
      if (island.sleepers.length === 0) host.dormant.delete(island.id);
      host.compounds.delete(id);
      return true;
    }
    return false;
  };
  host.dormantProps = (): { prop: Omit<Prop, "body">; pose: Pose }[] =>
    [...host.dormant.values()].flatMap((i) => i.sleepers.map((s) => ({ prop: s.prop, pose: s.pose })));
  host.dormantCompounds = (): { compound: Compound; pose: Pose }[] =>
    [...host.dormant.values()].flatMap((i) => i.sleepers.map((s) => ({ compound: s.compound, pose: s.pose })));

  host.dormantInfo = (): DormantInfo[] =>
    [...host.dormant.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map((i) => ({
      id: i.id, key: i.key, compounds: i.sleepers.map((s) => s.compound.id),
      atoms: i.sleepers.reduce((n, s) => n + s.compound.atoms.length, 0), box: { ...i.box }, since: i.since,
    }));
};
