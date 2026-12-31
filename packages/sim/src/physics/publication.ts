// Publication (P2 A1): matter leaving its attachment: loosened runs, taken atoms and
// split loose bodies, each within the gate's budget.
import { bondMass, cohesionStrength, bondAxialSpeed } from "../matter.js";
import { bondsWithin, worstGraphBond } from "../matter-graph.js";
import { type Host, PREVIEW, m, px, type PhysicsOptions, type FractureGate, type Atom, type Compound } from "./host.js";
import { FIXED_DT } from "../world.js";

export const installPublication = (host: Host, _opts: PhysicsOptions): void => {
  /**
   * Splits a compound into runs (each a list of atom indexes, in order): `keep`'s run
   * stays on this body, each other run is a new static compound where it is. Returns
   * each run's compound id, in the runs' order.
   */
  host.regroupAttached = (c: Compound, runs: number[][], keep: number): number[] => {
    const p = c.body.getPosition();
    const ox = px(p.x);
    const oy = px(p.y);
    const ids = runs.map((run, i) => {
      if (i === keep) return c.id;
      const group = run.map((j) => c.atoms[j]!);
      const id = host.attachedCompound(group, ox, oy, c.assembly, bondsWithin(c.bonds, group), c.explicit);
      // A pending hinge (B2) goes with the run that holds its atom.
      if (c.hinge && group.some((a) => a.key === c.hinge!.atom)) { host.compounds.get(id)!.hinge = c.hinge; delete c.hinge; }
      return id;
    });
    const kept = host.recentre(runs[keep]!.map((j) => c.atoms[j]!));
    c.atoms = kept.atoms;
    c.bonds = bondsWithin(c.bonds, c.atoms);
    c.body.setTransform({ x: m(ox + kept.cx), y: m(oy + kept.cy) }, 0);
    host.buildFixtures(c);
    return ids;
  };
  /**
   * An attached compound with no attachment left comes off the page (L2, L3): this
   * body, this id, its atoms where they are, now dynamic and a prop. False (it stays,
   * held by nothing but kept still) when the gate refuses it (finding 1).
   */
  host.loosen = (c: Compound, batch?: number): boolean => {
    if (c.loose || c.atoms.some((a) => a.attached) || !host.roomFor(1, c.atoms)) return false;
    host.budgetLeft.bodies -= 1;
    host.budgetLeft.atoms -= c.atoms.length;
    host.budgetLeft.rects -= host.rectCost(c.atoms);
    for (const a of c.atoms) {
      const group = host.gate.rectGroupByAtom?.get(a.key);
      if (group) host.reservedRectGroups.add(group);
    }
    c.loose = true;
    c.body.setType("dynamic");
    host.buildFixtures(c);
    c.body.setBullet(true);
    c.body.setAwake(true);
    const size = host.boundsOf(c.atoms);
    host.props.set(c.id, { id: c.id, kind: c.assembly.propKind, w: size.w, h: size.h, body: c.body, mode: "flying", plane: "play" });
    host.looseInJay(host.props.get(c.id)!);
    host.posesAtStepStart.delete(c.id);
    host.pieceEvents.push({ kind: "loose", id: c.id, atoms: c.atoms.map((a) => a.key), ...(batch !== undefined ? { batch } : {}) });
    host.hang(c);
    return true;
  };
  /** Each run with no attachment left falls loose (L3): a compound whose last attachment broke is loose whole. */
  host.settleRuns = (c: Compound, runs: number[][], keep: number, batch?: number): number[] => {
    const ids = runs.length > 1 ? host.regroupAttached(c, runs, keep) : [c.id];
    for (const id of ids) host.loosen(host.compounds.get(id)!, batch);
    return ids;
  };
  /**
   * The atom a grab claimed (L1): out of its compound, which splits around it; the
   * words beside it stay attached. False if no attached compound has it.
   */
  host.takeAtoms = (keys: readonly string[], g?: FractureGate): boolean => {
    host.open(g);
    const requested = new Set(keys);
    if (requested.size !== keys.length) return false;
    const plans: { c: Compound; runs: number[][]; bonds: Compound["bonds"] }[] = [];
    const departing: Atom[] = [];
    let bodies = 0;
    for (const c of [...host.compounds.values()].sort((a, b) => a.id - b.id)) {
      if (c.loose || !c.atoms.some((a) => requested.has(a.key))) continue;
      if (host.supportOf.has(c.id)) return false;
      // Whole-source extraction may retire every attached tile at once.
      // A partial extraction must never punch a hole in a shatter cohort.
      if (c.assembly.fracture.mode === "shatter" && !c.atoms.every(a=>requested.has(a.key))) return false;
      if (c.assembly.fracture.mode === "release" && (c.assembly.geometry === "fixtures" || c.atoms.length !== 1)) return false;
      const left = c.atoms.filter((a) => !requested.delete(a.key));
      const index = new Map(c.atoms.map((a, i) => [a.key, i]));
      const bonds = bondsWithin(c.bonds, left);
      const runs = host.runsOf(left, bonds).map((run) => run.map((j) => index.get(left[j]!.key)!));
      const off = runs.filter((run) => run.every((j) => !c.atoms[j]!.attached));
      bodies += off.length;
      departing.push(...off.flat().map((j) => c.atoms[j]!));
      plans.push({ c, runs, bonds });
    }
    // No graph, contact, or event is changed until every requested atom and
    // every branch freed by the whole extraction have been admitted together.
    if (requested.size || (bodies > 0 && !host.roomFor(bodies, departing))) return false;
    // A grab disturbs what lies by it (ADR-030, decision 6): dormant matter there wakes first. A
    // strike needs no such call: the pieces it frees are awake bodies, and those wake their neighbours.
    if (host.dormancy) for (const { c } of plans) for (const a of c.atoms) if (keys.includes(a.key)) {
      const b = host.atomBox(c, a), margin = host.dormancy.wakeMarginPx;
      host.wakeIn({ x: b.x - a.w / 2 - margin, y: b.y - a.h / 2 - margin, w: a.w + 2 * margin, h: a.h + 2 * margin });
    }
    for (const { c, runs, bonds } of plans) {
      c.bonds = bonds;
      if (runs.length === 0) host.removeCompound(c.id);
      else {
        const ids = host.regroupAttached(c, runs, 0);
        for (const id of ids) host.loosen(host.compounds.get(id)!, c.explicit ? c.id : undefined);
      }
    }
    return true;
  };
  host.takeAtom = (key: string, g?: FractureGate): boolean => host.takeAtoms([key], g);
  /**
   * After a step, each loose compound under contact impulses (L3): the bending moment at
   * each boundary between neighbouring atoms (plus optional P2 axial impulse), as a free body takes the impulses; the
   * boundary most over its strength splits (one a step, highest ratio first, then atom
   * order). The left part keeps the body and id; the right is a new compound with the
   * parent's velocity where it is.
   */
  host.splitLoose = (c:Compound,parts:readonly number[][]) => {
    const prop=host.props.get(c.id)!;
    const p=c.body.getPosition(), angle=c.body.getAngle(), cos=Math.cos(angle), sin=Math.sin(angle);
    const at=(lx:number,ly:number)=>({x:px(p.x)+lx*cos-ly*sin,y:px(p.y)+lx*sin+ly*cos});
    const spin=c.body.getAngularVelocity();
    const hinge=host.unpin(c.id); // a hanging word sheds a letter: its hinge goes with the part that holds its atom
    const made:Compound[]=[c];
    const poses=parts.map((run)=>{
      const group=host.recentre(run.map((i)=>c.atoms[i]!));
      const pos=at(group.cx,group.cy);
      return {group,pos,velocity:c.body.getLinearVelocityFromWorldPoint({x:m(pos.x),y:m(pos.y)}),bonds:bondsWithin(c.bonds,group.atoms)};
    });
    for(const q of poses.slice(1)){
      const nid=host.nextId++;
      const body=host.world.createBody({type:"dynamic",position:{x:m(q.pos.x),y:m(q.pos.y)},angle,allowSleep:true,bullet:true});
      const child:Compound={id:nid,body,atoms:q.group.atoms,loose:true,assembly:c.assembly,bonds:q.bonds,explicit:c.explicit};
      host.compounds.set(nid,child);made.push(child);
      host.buildFixtures(child);body.setLinearVelocity(q.velocity);body.setAngularVelocity(spin);
      const size=host.boundsOf(child.atoms);
      host.props.set(nid,{id:nid,kind:child.assembly.propKind,w:size.w,h:size.h,body,mode:"flying",plane:"play"});
      host.setPlane(host.props.get(nid)!,prop.plane); // a part stays in its body's plane
      host.looseInJay(host.props.get(nid)!);
      host.pieceEvents.push({kind:"split",from:c.id,id:nid,atoms:child.atoms.map((a)=>a.key)});
    }
    const keep=poses[0]!;
    c.atoms=keep.group.atoms;c.bonds=keep.bonds;
    c.body.setTransform({x:m(keep.pos.x),y:m(keep.pos.y)},angle);
    host.buildFixtures(c);c.body.setLinearVelocity(keep.velocity);c.body.setAngularVelocity(spin);
    const size=host.boundsOf(c.atoms);prop.w=size.w;prop.h=size.h;
    host.looseInJay(prop);
    host.posesAtStepStart.delete(c.id);
    if(hinge)host.repin(hinge,made);
  };
  host.fractureLoose = (): void => {
    // Steady loads (P3 B2, architect on #327): the solver shares a resting body's push between its
    // fixtures arbitrarily. A pressing body that holds it up spreads its push over the atoms that
    // touch it, by contact width times the load above each: the atom's own weight, his feet on it,
    // and what rests on it; load over atoms that touch nothing goes to the nearest touching atom.
    // Bodies pressing down spread theirs over their spans by width. Impacts keep their points.
    for (const [id, byBody] of host.steadyLoads) {
      const c = host.compounds.get(id);
      const list = host.contactLoads.get(id) ?? [];
      if (!c) continue;
      const p = c.body.getPosition(), angle = c.body.getAngle(), cos = Math.cos(angle), sin = Math.sin(angle);
      const along = (x: number, y: number) => (x - px(p.x)) * cos + (y - px(p.y)) * sin;
      const across = (jx: number, jy: number) => -jx * sin + jy * cos; // + presses down on the run
      const atomAt = (at: number) => {
        let best = 0, d = Infinity;
        c.atoms.forEach((a, i) => { const e = Math.max(a.lx - a.w / 2 - at, at - a.lx - a.w / 2, 0); if (e < d) { d = e; best = i; } });
        return best;
      };
      const groups = [...byBody.values()];
      const holds = groups.filter((g) => across(g.jx, g.jy) < 0);
      const g0 = host.world.getGravity();
      const weight = c.atoms.map((a) => a.mass * px(Math.hypot(g0.x, g0.y)) * FIXED_DT);
      const above = weight.slice();
      for (const l of list) if (l.weight) above[atomAt(along(l.x, l.y))]! += Math.max(0, across(l.jx, l.jy));
      for (const g of groups) if (!holds.includes(g)) {
        const total = g.spans.reduce((s, sp) => s + sp.w, 0);
        for (const sp of g.spans) above[atomAt(along(sp.x, sp.y))]! += Math.max(0, across(g.jx, g.jy)) * sp.w / total;
        for (const sp of g.spans) list.push({ x: sp.x, y: sp.y, jx: g.jx * sp.w / total, jy: g.jy * sp.w / total });
      }
      for (const [body, g] of byBody) {
        if (!holds.includes(g)) continue;
        // The atoms touching it: each atom's underside (in the compound's pose) within 2 px of the
        // body's top, over their overlap. A compound is often one fixture, whose manifold has a
        // point or two at its ends, so the touch is read from the shapes, not the manifold.
        const touching = new Map<number, { x: number; y: number; w: number }>();
        for (let f = body.getFixtureList(); f; f = f.getNext()) {
          const box = f.getAABB(0), bx0 = px(box.lowerBound.x), bx1 = px(box.upperBound.x), top = px(box.lowerBound.y);
          c.atoms.forEach((a, i) => {
            const end = (lx: number) => ({ x: px(p.x) + lx * cos - (a.ly + a.h / 2) * sin, y: px(p.y) + lx * sin + (a.ly + a.h / 2) * cos });
            const e0 = end(a.lx - a.w / 2), e1 = end(a.lx + a.w / 2);
            const [l, r] = e0.x <= e1.x ? [e0, e1] : [e1, e0];
            const x0 = Math.max(l.x, bx0), x1 = Math.min(r.x, bx1);
            if (!(x1 > x0)) return;
            const yAt = (x: number) => r.x === l.x ? l.y : l.y + (r.y - l.y) * (x - l.x) / (r.x - l.x);
            if (Math.min(Math.abs(yAt(x0) - top), Math.abs(yAt(x1) - top)) > 2) return;
            const t = touching.get(i), w = x1 - x0, x = (x0 + x1) / 2, y = yAt(x);
            touching.set(i, t ? { x: (t.x * t.w + x * w) / (t.w + w), y: (t.y * t.w + y * w) / (t.w + w), w: t.w + w } : { x, y, w });
          });
        }
        if (touching.size === 0) for (const sp of g.spans) {
          const i = atomAt(along(sp.x, sp.y)), t = touching.get(i);
          touching.set(i, t ? { x: (t.x * t.w + sp.x * sp.w) / (t.w + sp.w), y: (t.y * t.w + sp.y * sp.w) / (t.w + sp.w), w: t.w + sp.w } : sp);
        }
        const share = new Map<number, number>();
        const keys = [...touching.keys()];
        above.forEach((load, i) => {
          if (!(load > 0)) return;
          let k = keys[0]!, d = Infinity;
          for (const j of keys) { const e = Math.abs(c.atoms[j]!.lx - c.atoms[i]!.lx); if (e < d || (e === d && j < k)) { d = e; k = j; } }
          share.set(k, (share.get(k) ?? 0) + load);
        });
        const wsum = keys.reduce((s, k) => s + touching.get(k)!.w * (share.get(k) ?? 0), 0);
        for (const k of keys) {
          const sp = touching.get(k)!, f = wsum > 0 ? sp.w * (share.get(k) ?? 0) / wsum : sp.w / g.spans.reduce((s, x) => s + x.w, 0);
          list.push({ x: sp.x, y: sp.y, jx: g.jx * f, jy: g.jy * f });
        }
      }
      host.contactLoads.set(id, list);
    }
    host.steadyLoads.clear();
    for (const id of [...host.contactLoads.keys()].sort((a, b) => a - b)) {
      const loads = host.contactLoads.get(id)!;
      const c = host.compounds.get(id);
      const prop = host.props.get(id);
      if (!c || !prop || !c.loose || c.atoms.length < 2 || prop.mode === "carried") continue;
      const p = c.body.getPosition();
      const angle = c.body.getAngle();
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const atoms = c.atoms;
      if(PREVIEW && c.explicit){
        host.note("ww-preview-sim-graph");
        const local=loads.map((l)=>{
          const x=l.x-px(p.x),y=l.y-px(p.y);
          return {x:x*cos+y*sin,y:-x*sin+y*cos,jx:l.jx*cos+l.jy*sin,jy:-l.jx*sin+l.jy*cos};
        });
        const edge=worstGraphBond(host.graphAtoms(atoms),c.bonds,local);
        if(!edge)continue;
        const surviving=c.bonds.filter((e)=>e!==edge),parts=host.runsOf(atoms,surviving),extra=parts.length-1;
        if(host.props.size+extra>host.physics.maxDynamicProps||extra>host.budgetLeft.bodies)continue;
        host.budgetLeft.bodies-=extra;
        c.bonds=surviving;
        host.pieceEvents.push({kind:"cut",a:edge.a,b:edge.b});
        if(extra)host.splitLoose(c,parts);
        continue;
      }
      const total = atoms.reduce((s, a) => s + a.mass, 0);
      const cbar = atoms.reduce((s, a) => s + a.mass * a.lx, 0) / total;
      const inertia = atoms.reduce((s, a) => s + a.mass * ((a.lx - cbar) ** 2 + (a.w * a.w + a.h * a.h) / 12), 0);
      let worst: { b: number; ratio: number } | null = null;
      for (let b = 0; b < atoms.length - 1; b++) {
        const axialSpeed = bondAxialSpeed(atoms[b]!, atoms[b + 1]!);
        const xb = (atoms[b]!.lx + atoms[b]!.w / 2 + atoms[b + 1]!.lx - atoms[b + 1]!.w / 2) / 2;
        let moment = 0;
        let axial = 0;
        const rightMass = axialSpeed === undefined ? 0 : atoms.slice(b + 1).reduce((sum, a) => sum + a.mass, 0);
        for (const l of loads) {
          const dx = l.x - px(p.x);
          const dy = l.y - px(p.y);
          const at = dx * cos + dy * sin; // along the run
          const jv = -l.jx * sin + l.jy * cos; // across it
          const omega = (jv * (at - cbar)) / inertia;
          let mb = 0;
          for (let i = b + 1; i < atoms.length; i++) mb += atoms[i]!.mass * (jv / total + omega * (atoms[i]!.lx - cbar)) * (atoms[i]!.lx - xb);
          if (at > xb) mb -= jv * (at - xb);
          moment += mb;
          // Along the run, only impacts load a weld (L3, P3 B2): steady contact under load, the
          // friction of a support he stands over, never shears it apart.
          if (axialSpeed !== undefined && l.impact === true) {
            // Internal impulse needed to move the right sub-run with the
            // whole body. Contacts on that side supply part of it directly.
            // Gravity in free fall accelerates all atoms alike: no fake load.
            const ju = l.jx * cos + l.jy * sin;
            axial += ju * (rightMass / total - (at > xb ? 1 : 0));
          }
        }
        const bend = Math.abs(moment) / cohesionStrength(atoms[b]!, atoms[b + 1]!);
        const slip = axialSpeed !== undefined && axialSpeed > 0
          ? Math.abs(axial) / (bondMass(atoms[b]!, atoms[b + 1]!) * axialSpeed)
          : 0;
        const ratio = Math.max(bend, slip);
        if (ratio > 1 && (!worst || ratio > worst.ratio)) worst = { b, ratio };
      }
      if (!worst || host.props.size + 1 > host.physics.maxDynamicProps || host.budgetLeft.bodies < 1) continue;
      host.budgetLeft.bodies -= 1; // a split moves atoms between bodies: one body, never its atoms again
      const edge=c.bonds[worst.b]!;
      c.bonds=c.bonds.filter((e)=>e!==edge);
      const parts=host.runsOf(atoms,c.bonds);
      host.splitLoose(c,parts);

    }
    host.contactLoads.clear();
    host.closingAt.clear();
  };
};
