// Planes of existence (ADR-031). A plane is one number per body: its collision category.
// Bodies in different planes never touch, so no feature needs a "doesn't touch" exception.
// Changing planes is a transition: the matter key and the ledger stay put (I1, I3).
import { AABB, Box, Edge, Transform, testOverlap, type Body, type Fixture } from "planck";
import { type Compound, type Host, type Prop, type PropData, GROUP_JAY, GROUP_PIECE, GROUP_PROP, m, px } from "./host.js";

/** The five physical planes, from the camera back (the Screen has no bodies). */
export type Plane = "fore" | "near" | "play" | "far" | "back";

/** The Level's lines and walls: Planck's default category. */
export const GROUP_LEVEL = 0x0001;
/** Play's own groups: the Level, props, attached pieces and Jay's torso. */
export const PLAY_BITS = GROUP_LEVEL | GROUP_PROP | GROUP_PIECE | GROUP_JAY;
export const PLANE_BIT: Readonly<Record<Exclude<Plane, "play">, number>> = { fore: 0x0010, near: 0x0020, far: 0x0040, back: 0x0080 };
/** Every plane's bits: a fixture whose category is outside these is in no plane (I12). */
const ALL_PLANES = PLAY_BITS | PLANE_BIT.fore | PLANE_BIT.near | PLANE_BIT.far | PLANE_BIT.back;

const IDENTITY = new Transform();
/** Overlap below this (m) is touching, not inside: a body resting against him is beside him. */
const INSIDE_M = m(1);
/** Fore matter slower than this (px/s) is at rest, and may settle back. */
const FORE_REST_PX_S = 5;
/** A block of one line has no spacing to measure: its pocket is this many ems deep below the line. */
const ONE_LINE_POCKET_EM = 1.5;

/**
 * A fixture's filter in its plane. In Play, the page's own rules: attached pieces are sensors
 * that meet props only, loose matter meets all of Play. Fore, Near and Far meet themselves and
 * the Level's lines and walls (the builder's reading of "its spot in Play is clear": a body let
 * go inside him must rest on the floor, not fall through it, while it waits). Back meets itself only.
 */
export const filterFor = (plane: Plane, attached: boolean): { categoryBits: number; maskBits: number } => {
  if (plane === "play") return attached ? { categoryBits: GROUP_PIECE, maskBits: GROUP_PROP } : { categoryBits: GROUP_PROP, maskBits: PLAY_BITS };
  if (plane === "back") return { categoryBits: PLANE_BIT.back, maskBits: PLANE_BIT.back };
  return { categoryBits: PLANE_BIT[plane], maskBits: PLANE_BIT[plane] | GROUP_LEVEL };
};

/** The plane a category belongs to, or null when it is in none (I12). */
export const planeOfCategory = (bits: number): Plane | null => {
  if (bits === 0 || (bits & ~ALL_PLANES) !== 0) return null;
  if ((bits & ~PLAY_BITS) === 0) return "play";
  for (const plane of ["fore", "near", "far", "back"] as const) if (bits === PLANE_BIT[plane]) return plane;
  return null;
};

export const installPlanes = (host: Host): void => {
  const boxOf = (f: Fixture): AABB => {
    const out = new AABB();
    f.getShape().computeAABB(out, f.getBody().getTransform(), 0);
    return out;
  };
  const depth = (a: AABB, b: AABB) => Math.min(
    Math.min(a.upperBound.x, b.upperBound.x) - Math.max(a.lowerBound.x, b.lowerBound.x),
    Math.min(a.upperBound.y, b.upperBound.y) - Math.max(a.lowerBound.y, b.lowerBound.y),
  );
  const inside = (f: Fixture, g: Fixture) =>
    depth(boxOf(f), boxOf(g)) > INSIDE_M && testOverlap(f.getShape(), 0, g.getShape(), 0, f.getBody().getTransform(), g.getBody().getTransform());

  /** Move a prop (and its fixtures) to a plane. A rebuild of its fixtures keeps it (`buildFixtures` reads `prop.plane`). */
  host.setPlane = (prop: Prop, plane: Plane): void => {
    prop.plane = plane;
    const attached = host.compounds.get(prop.id)?.loose === false;
    const filter = filterFor(plane, attached);
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      if (f.getFilterCategoryBits() !== filter.categoryBits || f.getFilterMaskBits() !== filter.maskBits) f.setFilterData({ groupIndex: 0, ...filter });
    }
    // A contact the new filter forbids ends now (I12), not at the next step's collide: a move made
    // after the solver (settlePlanes, a split) would otherwise leave a touching contact across planes.
    for (let e = prop.body.getContactList(); e; e = e.next ?? null) {
      const c = e.contact;
      if (c.isEnabled() && !c.getFixtureA().shouldCollide(c.getFixtureB())) c.setEnabled(false);
    }
  };

  /** Whether the prop's spot in Play is clear: inside no Play body that moves (his torso or loose matter). */
  host.clearInPlay = (prop: Prop): boolean => {
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      let blocked = false;
      host.world.queryAABB(boxOf(f), (g) => {
        const body: Body = g.getBody();
        if (body === prop.body || g.isSensor()) return true;
        const jay = body === host.jay;
        const data = g.getUserData() as PropData | null;
        const other = !jay && data && "prop" in data ? host.props.get(data.prop) : undefined;
        if (!jay && (other?.plane !== "play" || (g.getFilterCategoryBits() & GROUP_PROP) === 0)) return true;
        if (inside(f, g)) blocked = true;
        return !blocked;
      });
      if (blocked) return false;
    }
    return true;
  };

  /**
   * Whether a release may put the prop into Play where it is (triage ruling 3, F6): inside
   * nothing in Play that is solid, moving or not: his torso, loose matter, the Level's walls,
   * a waiting dormant island's ground. (A line is an edge: resting on it is not inside it.)
   */
  const clearForRelease = (prop: Prop): boolean => {
    if (!host.clearInPlay(prop)) return false;
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      let blocked = false;
      host.world.queryAABB(boxOf(f), (g) => {
        const body: Body = g.getBody();
        if (body === prop.body || g.isSensor() || !body.isStatic()) return true;
        if ((g.getFilterCategoryBits() & PLAY_BITS) === 0) return true; // a pocket, or another plane
        if (inside(f, g)) blocked = true;
        return !blocked;
      });
      if (blocked) return false;
      // The Level's walls from the scan itself: their static bodies exist only near moving matter.
      const b = boxOf(f);
      for (const w of host.level.solidsIn(px(b.lowerBound.x), px(b.lowerBound.y), px(b.upperBound.x), px(b.upperBound.y))) {
        const wall = new Box(m(w.w / 2), m(w.h / 2), { x: m(w.x + w.w / 2), y: m(w.y + w.h / 2) });
        const wb = new AABB({ x: m(w.x), y: m(w.y) }, { x: m(w.x + w.w), y: m(w.y + w.h) });
        if (depth(b, wb) > INSIDE_M && testOverlap(f.getShape(), 0, wall, 0, f.getBody().getTransform(), IDENTITY)) return false;
      }
    }
    return true;
  };
  /**
   * Where a release may enter Play (ruling 3, amended 2026-12-31): where it is if that is clear;
   * else the nearest clear spot, 1 px apart, along the throw (one prop size), then in front of him
   * (his facing side), behind, down, and up last; else null (refused). The body is left where it was.
   */
  host.releaseSpot = (prop: Prop, vx: number, vy: number, facing: 1 | -1 = vx < 0 ? -1 : 1): { x: number; y: number } | null => {
    const at = prop.body.getPosition(), angle = prop.body.getAngle(), x0 = px(at.x), y0 = px(at.y);
    const try_ = (x: number, y: number): boolean => {
      prop.body.setTransform({ x: m(x), y: m(y) }, angle);
      return clearForRelease(prop);
    };
    // Ruling 3 as amended (2026-12-31): where it is; a throw along the throw; then in front of
    // him (his facing side), behind, down, and up last. Sideways it reaches one prop size, or
    // past his torso plus 8 px, whichever is larger. Fixed order, nearest first in each.
    const size = Math.max(prop.w, prop.h), sp = Math.hypot(vx, vy);
    const torso = host.jay?.getFixtureList()?.getAABB(0);
    const past = (side: 1 | -1): number => {
      if (!torso) return 0;
      const edge = px(side > 0 ? torso.upperBound.x : torso.lowerBound.x);
      return Math.max(0, side * (edge - x0) + 8 + prop.w / 2);
    };
    const ways: [number, number, number][] = [];
    if (sp > 0) ways.push([vx / sp, vy / sp, size]);
    ways.push([facing, 0, Math.max(size, past(facing))], [-facing, 0, Math.max(size, past(-facing as 1 | -1))], [0, 1, size], [0, -1, size]);
    let found: { x: number; y: number } | null = try_(x0, y0) ? { x: x0, y: y0 } : null;
    for (const [dx, dy, reach] of ways) {
      for (let s = 1; s <= reach && !found; s++) if (try_(x0 + dx * s, y0 + dy * s)) found = { x: x0 + dx * s, y: y0 + dy * s };
      if (found) break;
    }
    prop.body.setTransform(at, angle);
    return found;
  };

  /** Whether any of the prop's fixtures is inside his torso. */
  host.insideJay = (prop: Prop): boolean => {
    const j = host.jay?.getFixtureList();
    if (!j) return false;
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) if (inside(f, j)) return true;
    return false;
  };

  /**
   * Let go or throw (Near or Far → Play): the item enters Play now if its spot is clear, and
   * otherwise stays in its plane, moving with its velocity, until it is (`settlePlanes`).
   */
  host.letGo = (prop: Prop): void => {
    if (host.clearInPlay(prop)) host.setPlane(prop, "play");
  };

  /**
   * Knocked toward the camera (Play → Fore): matter that comes loose inside his torso, such as a
   * word his boot knocks free, passes in front of him instead of being pushed out through its line.
   */
  host.looseInJay = (prop: Prop): void => {
    if (prop.plane === "play" && host.insideJay(prop)) host.setPlane(prop, "fore");
  };

  /**
   * After the solver, in matter-key order: what was let go enters Play once its spot is clear,
   * and Fore matter settles back once it is at rest and its spot is clear (I6).
   */
  host.settlePlanes = (): void => {
    for (const prop of [...host.props.values()].sort((a, b) => a.id - b.id)) {
      if (prop.plane === "play" && prop.mode !== "carried" && prop.body.isDynamic()) host.fallThrough(prop);
      if (prop.mode === "carried" || prop.plane === "play" || prop.plane === "back") continue;
      if (prop.plane === "fore" && prop.body.isAwake() && prop.mode !== "resting") {
        const v = prop.body.getLinearVelocity();
        if (Math.hypot(v.x, v.y) > m(FORE_REST_PX_S)) continue;
      }
      if (host.clearInPlay(prop)) host.setPlane(prop, "play");
    }
    // A pocket lasts while Back matter is in it.
    const held = new Set<number>();
    for (const prop of host.props.values()) if (prop.plane === "back" && prop.pocket !== undefined) held.add(prop.pocket);
    // Dormant Back matter keeps its pocket too: the pocket is part of its record (ruling 1, F1).
    for (const { prop } of host.dormantProps()) if (prop.plane === "back" && prop.pocket !== undefined) held.add(prop.pocket);
    for (const [block, pocket] of host.pockets) {
      if (held.has(block)) continue;
      host.world.destroyBody(pocket);
      host.pockets.delete(block);
    }
  };

  /**
   * A block's pocket (decision 7): its box behind the page, from the scan's own lines and solids
   * (no new reads). Its floor is the last line's bottom (the last line plus the block's line
   * spacing) or its lowest solid's; walls at its sides. Back meets it; nothing else does.
   */
  /** Each pocket's box (page px): its floor and its walls. */
  const pocketBox = new Map<number, { x0: number; x1: number; floor: number }>();
  const pocketOf = (blockId: number): Body => {
    const made = host.pockets.get(blockId);
    if (made) return made;
    const lines = host.level.platforms.filter((p) => p.blockId === blockId);
    const solids = host.level.solids.filter((s) => s.blockId === blockId);
    const ys = [...new Set(lines.map((p) => p.y))].sort((a, b) => a - b);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]!).sort((a, b) => a - b);
    const spacing = gaps.length ? gaps[Math.floor(gaps.length / 2)]! : ONE_LINE_POCKET_EM * host.level.contentEmPx;
    const x0 = Math.min(...lines.map((p) => p.x0), ...solids.map((s) => s.x));
    const x1 = Math.max(...lines.map((p) => p.x1), ...solids.map((s) => s.x + s.w));
    const top = Math.min(...lines.map((p) => p.y), ...solids.map((s) => s.y));
    const floor = Math.max(...lines.map((p) => p.y + spacing), ...solids.map((s) => s.y + s.h));
    const body = host.world.createBody({ type: "static" });
    const BACK = filterFor("back", false);
    const corners = [[x0, top], [x0, floor], [x1, floor], [x1, top]] as const;
    for (let i = 0; i < 3; i++) {
      const [a, b] = [corners[i]!, corners[i + 1]!];
      body.createFixture(new Edge({ x: m(a[0]), y: m(a[1]) }, { x: m(b[0]), y: m(b[1]) }), { friction: host.physics.friction, filterCategoryBits: BACK.categoryBits, filterMaskBits: BACK.maskBits, userData: { pocket: blockId } });
    }
    host.pockets.set(blockId, body);
    pocketBox.set(blockId, { x0, x1, floor });
    return body;
  };
  host.pocketFor = pocketOf;

  /**
   * Fall through (Play → Back): a loose body whose centre crossed a holed line this step, all
   * of it inside one of the line's holes, goes behind the page into its block's pocket. One
   * that doesn't fit never crosses: it rests on the hole's edges, the line's pieces.
   */
  host.fallThrough = (prop: Prop): void => {
    const start = host.posesAtStepStart.get(prop.id)?.now;
    const c = prop.body.getPosition();
    const y1 = px(c.y);
    if (!start || y1 <= start.y) return;
    const box = { x0: Infinity, x1: -Infinity };
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      const b = boxOf(f);
      box.x0 = Math.min(box.x0, px(b.lowerBound.x));
      box.x1 = Math.max(box.x1, px(b.upperBound.x));
    }
    for (const line of host.level.platformsIn(box.x0, start.y, box.x1, y1)) {
      if (line.y <= start.y || line.y > y1 || !host.level.holed(line)) continue;
      // The holes: the line's span minus its pieces.
      let at = line.x0;
      const holes: [number, number][] = [];
      for (const [a, b] of host.level.piecesOf(line)) {
        if (a > at) holes.push([at, a]);
        at = Math.max(at, b);
      }
      if (at < line.x1) holes.push([at, line.x1]);
      if (!holes.some(([a, b]) => a <= box.x0 && box.x1 <= b)) continue;
      pocketOf(line.blockId);
      prop.pocket = line.blockId;
      host.setPlane(prop, "back");
      // Resolved at the moment of crossing (triage ruling 2, F2): the rest of this step's motion
      // happens in Back, so it meets the pocket it has just entered. The solver moved the body as
      // if the pocket weren't there; whatever of that motion passes the pocket's floor or walls is
      // taken back, and the speed into them goes, as the pocket's contact would have done.
      const pb = pocketBox.get(line.blockId)!;
      let bx0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
        const b = boxOf(f);
        bx0 = Math.min(bx0, px(b.lowerBound.x)); bx1 = Math.max(bx1, px(b.upperBound.x)); by1 = Math.max(by1, px(b.upperBound.y));
      }
      const x = px(c.x), v = prop.body.getLinearVelocity();
      let nx = x, ny = y1, vx = v.x, vy = v.y;
      if (by1 > pb.floor) { ny = y1 - (by1 - pb.floor); vy = Math.min(0, vy); }
      if (bx0 < pb.x0) { nx = x + (pb.x0 - bx0); vx = Math.max(0, vx); }
      if (bx1 > pb.x1) { nx = x - (bx1 - pb.x1); vx = Math.min(0, vx); }
      if (nx !== x || ny !== y1) {
        prop.body.setTransform({ x: m(nx), y: m(ny) }, prop.body.getAngle());
        prop.body.setLinearVelocity({ x: vx, y: vy });
      }
      return;
    }
  };

  /** I12: every simulated body is in exactly one plane, and its fixtures agree with its record. */
  host.planeViolations = (): string[] => {
    const out: string[] = [];
    for (const prop of [...host.props.values()].sort((a, b) => a.id - b.id)) {
      for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
        const plane = planeOfCategory(f.getFilterCategoryBits());
        if (plane !== prop.plane) out.push(`prop ${prop.id} is in ${prop.plane} but a fixture is in ${plane ?? "no plane"}`);
      }
    }
    for (const c of [...host.compounds.values()].sort((a, b) => a.id - b.id)) {
      if (host.props.has(c.id)) continue;
      for (let f = c.body.getFixtureList(); f; f = f.getNext()) {
        if (planeOfCategory(f.getFilterCategoryBits()) !== "play") out.push(`attached ${c.id} is not in Play`);
      }
    }
    for (const [block, pocket] of host.pockets) {
      for (let f = pocket.getFixtureList(); f; f = f.getNext()) if (planeOfCategory(f.getFilterCategoryBits()) !== "back") out.push(`pocket ${block} is not in Back`);
    }
    for (let f = host.jay?.getFixtureList() ?? null; f; f = f.getNext()) {
      if (planeOfCategory(f.getFilterCategoryBits()) !== "play") out.push("his torso is not in Play");
    }
    return out;
  };

  /** The loose matter in a hollow shell's cavity: Play bodies whose centre is inside its box. */
  host.cargoOf = (shell: Prop): Prop[] => {
    const box = { lowerBound: { x: Infinity, y: Infinity }, upperBound: { x: -Infinity, y: -Infinity } };
    for (let f = shell.body.getFixtureList(); f; f = f.getNext()) {
      const b = boxOf(f);
      box.lowerBound = { x: Math.min(box.lowerBound.x, b.lowerBound.x), y: Math.min(box.lowerBound.y, b.lowerBound.y) };
      box.upperBound = { x: Math.max(box.upperBound.x, b.upperBound.x), y: Math.max(box.upperBound.y, b.upperBound.y) };
    }
    const out: Prop[] = [];
    for (const prop of [...host.props.values()].sort((a, b) => a.id - b.id)) {
      if (prop === shell || prop.plane !== "play" || !prop.body.isDynamic()) continue;
      const c = prop.body.getWorldCenter();
      if (c.x > box.lowerBound.x && c.x < box.upperBound.x && c.y > box.lowerBound.y && c.y < box.upperBound.y) out.push(prop);
    }
    return out;
  };

  /** A compound's plane when its fixtures are rebuilt. */
  host.planeOfCompound = (c: Compound): Plane => host.props.get(c.id)?.plane ?? "play";
};
