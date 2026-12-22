// Statics (P2 A1): the page's geometry near the props (Level platforms, solids, walls),
// rebuilt each step, and a prop caught on a line it crossed.
import { Box, Edge } from "planck";
import type { Level } from "../level.js";
import { FIXED_DT } from "../world.js";
import { type Host, PREVIEW, ONE_WAY_TOLERANCE_PX, m, lerp, px, GROUP_PROP, type Geometry, type PhysicsOptions, type Prop, type Pose } from "./host.js";

export const installStatics = (host: Host, _opts: PhysicsOptions): void => {
  // The page's sides and bottom: always there, not counted against the cap.
  host.makeWalls = () => {
    const body = host.world.createBody({ type: "static" });
    const W = m(host.level.width);
    const H = m(host.level.height);
    const wall = (id: number, a: { x: number; y: number }, b: { x: number; y: number }) =>
      body.createFixture(new Edge(a, b), { friction: host.physics.friction, userData: { kind: "wall", id } satisfies Geometry });
    wall(0, { x: 0, y: 0 }, { x: 0, y: H });
    wall(1, { x: W, y: 0 }, { x: W, y: H });
    wall(2, { x: 0, y: H }, { x: W, y: H });
    return body;
  };
  host.halfWidth = (angle: number, w: number, h: number) => (Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * h) / 2;
  /** The first moment in [0, 1] of the move from `a` to `b` when the box overlaps x0..x1 (1 if never). */
  host.entryTime = (a: Pose, b: Pose, w: number, h: number, x0: number, x1: number): number => {
    const ha = host.halfWidth(a.angle, w, h);
    const hb = host.halfWidth(b.angle, w, h);
    const right = (t: number) => lerp(a.x + ha, b.x + hb, t);
    const left = (t: number) => lerp(a.x - ha, b.x - hb, t);
    if (right(0) >= x0 && left(0) <= x1) return 0;
    // Coming from the left, the right side reaches x0; from the right, the left side reaches x1.
    const [f0, f1, edge] = right(0) < x0 ? [right(0), right(1), x0] : [left(0), left(1), x1];
    return f1 === f0 ? 1 : Math.min(1, Math.max(0, (edge - f0) / (f1 - f0)));
  };
  /** The prop's lowest point, px, among the parts of it between x0 and x1; null if none. */
  host.lowestPointOverPx = (pose: Pose, w: number, h: number, x0: number, x1: number): number | null => {
    const cos = Math.cos(pose.angle);
    const sin = Math.sin(pose.angle);
    const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([u, v]) => [pose.x + u! * cos - v! * sin, pose.y + u! * sin + v! * cos] as const);
    let lowest: number | null = null;
    const consider = (y: number) => {
      if (lowest === null || y > lowest) lowest = y;
    };
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i]!;
      const [bx, by] = corners[(i + 1) % 4]!;
      if (ax >= x0 && ax <= x1) consider(ay);
      // Where this side crosses the span's ends.
      for (const x of [x0, x1]) {
        if ((ax - x) * (bx - x) < 0) consider(ay + ((x - ax) / (bx - ax)) * (by - ay));
      }
    }
    return lowest;
  };
  host.poseAt = (a: Pose, b: Pose, t: number): Pose => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), angle: lerp(a.angle, b.angle, t) });
  // One-way platforms, swept after each step (slice 3f). When a prop's lowest corner
  // passes through a line's end, Box2D clips the prop's bottom face to the line and
  // keeps under two points: the impact pose has no manifold, Planck skips the contact
  // for the rest of the step, and the contact begins only once the prop's centre is
  // below the line, where the two-sided edge pushes it down. So: a prop whose centre
  // went from above a line to below it this step, still over the line, and that was
  // on top of the line when it entered its span (the same test as the contact's), is
  // put back where its lowest point over the line reached the line, its fall stopped.
  // The time of impact Planck missed, found by our own sweep.
  host.catchOnLine = (prop: Prop): void => {
    const from = host.posesAtStepStart.get(prop.id)?.now;
    if (!from) return;
    const c = prop.body.getPosition();
    const to: Pose = { x: px(c.x), y: px(c.y), angle: prop.body.getAngle() };
    const compound = host.compounds.get(prop.id);
    if (PREVIEW && compound?.assembly.geometry === "fixtures") {
      host.note("ww-preview-sim-fixtures");
      // Test each actual fixture's swept lower edge. A hollow object's centre
      // is not a collision surface. Use the earliest missed crossing for the
      // entire rigid body, preserving the cavity and relative fixture poses.
      let best: { t: number; correction: number; platform: number; x: number } | null = null;
      for (const a of compound.atoms) {
        const local = (p: Pose): Pose => ({ x:p.x+a.lx*Math.cos(p.angle)-a.ly*Math.sin(p.angle),
          y:p.y+a.lx*Math.sin(p.angle)+a.ly*Math.cos(p.angle), angle:p.angle });
        const start=local(from), end=local(to);
        if (end.y <= start.y) continue;
        const reach=Math.hypot(a.w,a.h);
        for (const p of host.level.platformsIn(Math.min(start.x,end.x)-reach,start.y-reach,Math.max(start.x,end.x)+reach,end.y+reach)) {
          if (start.y > p.y || end.y <= p.y) continue;
          for (const [x0,x1] of host.level.piecesOf(p)) {
            if (end.x < x0 || end.x > x1) continue;
            const t0=host.entryTime(start,end,a.w,a.h,x0,x1);
            const below=(t:number)=>(host.lowestPointOverPx(local(host.poseAt(from,to,t)),a.w,a.h,x0,x1) ?? -Infinity)-p.y;
            if (below(t0)>ONE_WAY_TOLERANCE_PX || below(1)<0) continue;
            let lo=t0, hi=1;
            if (below(lo)<0) for(let i=0;i<30;i++) {
              const mid=(lo+hi)/2;
              if(below(mid)<0) lo=mid; else hi=mid;
            }
            if (!best || lo<best.t) best={t:lo,correction:Math.max(0,below(lo)),platform:p.id,x:host.clamp(local(host.poseAt(from,to,lo)).x,x0,x1)};
          }
        }
      }
      if (best) {
        const at=host.poseAt(from,to,best.t);
        const p=host.level.platforms[best.platform]!;
        prop.body.setTransform({x:m(at.x),y:m(at.y-best.correction)},at.angle);
        const v=prop.body.getLinearVelocity();
        if(px(v.y)>=host.physics.hitSpeedMin) host.pushHit({prop:prop.id,on:"platform",id:p.id,blockId:p.blockId,x:best.x,y:p.y,speed:px(v.y)});
        prop.body.setLinearVelocity({x:v.x,y:Math.min(0,v.y)});
      }
      return;
    }
    if (to.y <= from.y) return; // rising: a one-way line lets it through
    const reach = Math.max(prop.w, prop.h);
    const crossed = host.level
      .platformsIn(Math.min(from.x, to.x) - reach, from.y - reach, Math.max(from.x, to.x) + reach, to.y + reach)
      .filter((p) => from.y <= p.y && to.y > p.y)
      .flatMap((p) => host.level.piecesOf(p).map(([x0, x1]) => ({ p, x0, x1 })))
      .filter(({ x0, x1 }) => to.x >= x0 && to.x <= x1)
      .sort((a, b) => a.p.y - b.p.y || a.p.id - b.p.id || a.x0 - b.x0);
    for (const { p, x0, x1 } of crossed) {
      const t0 = host.entryTime(from, to, prop.w, prop.h, x0, x1);
      const below = (t: number) => (host.lowestPointOverPx(host.poseAt(from, to, t), prop.w, prop.h, x0, x1) ?? -Infinity) - p.y;
      if (below(t0) > ONE_WAY_TOLERANCE_PX) continue; // it came from beside the line's end, below its top
      // The first moment its lowest point over the line reaches the line.
      let lo = t0;
      let hi = 1;
      if (below(lo) < 0) {
        for (let i = 0; i < 30; i++) {
          const mid = (lo + hi) / 2;
          if (below(mid) < 0) lo = mid;
          else hi = mid;
        }
      }
      const at = host.poseAt(from, to, lo);
      at.y -= Math.max(0, below(lo));
      prop.body.setTransform({ x: m(at.x), y: m(at.y) }, at.angle);
      const v = prop.body.getLinearVelocity();
      if (px(v.y) >= host.physics.hitSpeedMin) host.pushHit({ prop: prop.id, on: "platform", id: p.id, blockId: p.blockId, x: host.clamp(at.x, x0, x1), y: p.y, speed: px(v.y) });
      prop.body.setLinearVelocity({ x: v.x, y: Math.min(0, v.y) });
      return;
    }
  };
  /** Keeps static bodies for the Level geometry near props, in id order, up to the cap. */
  host.syncStatics = () => {
    // Keep intact fixtures and sleeping islands when a different source changes.
    const changed = host.level.holesVersion() !== host.holesSeen;
    host.holesSeen = host.level.holesVersion();
    if (changed) {
      for (const [key, previous] of host.platformSpans) {
        const platform = host.level.platforms[Number(key.slice("platform:".length))]!;
        const next = host.level.piecesOf(platform);
        if (previous.length === next.length && previous.every(([a,b], i) => a === next[i]![0] && b === next[i]![1])) continue;
        host.world.destroyBody(host.statics.get(key)!);
        host.statics.delete(key);
        host.platformSpans.delete(key);
      }
    }
    const wanted = new Set<string>();
    const margin = host.physics.staticMarginPx;
    const order: string[] = [];
    for (const prop of [...host.props.values()].sort((a, b) => a.id - b.id)) {
      if (prop.mode === "carried") continue; // kinematic: Planck doesn't collide it with statics
      const c = prop.body.getPosition();
      const v = prop.body.getLinearVelocity();
      const reach = Math.max(prop.w, prop.h) / 2 + margin + Math.hypot(px(v.x), px(v.y)) * FIXED_DT;
      const x0 = px(c.x) - reach;
      const x1 = px(c.x) + reach;
      const y0 = px(c.y) - reach;
      const y1 = px(c.y) + reach;
      for (const p of host.level.platformsIn(x0, y0, x1, y1)) order.push(`platform:${p.id}`);
      for (const s of host.level.solidsIn(x0, y0, x1, y1)) order.push(`solid:${s.id}`);
    }
    for (const key of order) {
      if (wanted.size >= host.physics.maxStaticBodies) break;
      wanted.add(key);
    }
    host.staticsWanted = new Set(order).size;
    for (const [key, body] of host.statics) {
      if (!wanted.has(key)) {
        host.world.destroyBody(body);
        host.statics.delete(key);
        host.platformSpans.delete(key);
      }
    }
    for (const key of [...wanted].sort()) {
      if (host.statics.has(key)) continue;
      const [kind, idText] = key.split(":") as ["platform" | "solid", string];
      const id = Number(idText);
      // Removing a touching fixture wakes its contacts in Planck. Also
      // handle restored edges and solids that have no contacts yet.
      if (changed) {
        const p = kind === "platform" ? host.level.platforms[id]! : host.level.solids[id]!;
        const left = "x0" in p ? p.x0 : p.x;
        const right = "x1" in p ? p.x1 : p.x + p.w;
        const bottom = "h" in p ? p.y + p.h : p.y;
        for (const prop of host.props.values()) {
          if (prop.mode === "carried" || prop.body.isAwake()) continue;
          const b = host.bounds(prop.id);
          if (b.x <= right && b.x + b.w >= left && b.y <= bottom + 2 && b.y + b.h >= p.y - 2) prop.body.setAwake(true);
        }
      }
      const body = host.world.createBody({ type: "static" });
      if (kind === "platform") {
        const p = host.level.platforms[id]!;
        const pieces = host.level.piecesOf(p);
        host.platformSpans.set(key, pieces);
        for (const [x0, x1] of pieces) {
          body.createFixture(new Edge({ x: m(x0), y: m(p.y) }, { x: m(x1), y: m(p.y) }), {
            friction: host.physics.friction,
            userData: { kind, id, x0, x1 } satisfies Geometry,
          });
        }
      } else {
        const s = host.level.solids[id]!;
        body.createFixture(new Box(m(s.w / 2), m(s.h / 2), { x: m(s.x + s.w / 2), y: m(s.y + s.h / 2) }), {
          friction: host.physics.friction,
          userData: { kind, id } satisfies Geometry,
        });
      }
      host.statics.set(key, body);
    }
  };
  /** Which groups a prop's fixtures meet. */
  host.maskOf = (prop: Prop, mask: number): void => {
    for (let f = prop.body.getFixtureList(); f; f = f.getNext()) {
      if (f.getFilterMaskBits() !== mask) f.setFilterData({ groupIndex: 0, categoryBits: GROUP_PROP, maskBits: mask });
    }
  };
  /** A rescan's new level (Section 5.5): walls now, static bodies at the next step. */
  host.setLevel = (next: Level): void => {
    host.level = next;
    host.holesSeen = host.level.holesVersion();
    for (const body of host.statics.values()) host.world.destroyBody(body);
    host.statics.clear();
    host.platformSpans.clear();
    host.world.destroyBody(host.walls);
    host.walls = host.makeWalls();
    for (const prop of host.props.values()) prop.body.setAwake(true); // the ground under it may have moved
  };
};
