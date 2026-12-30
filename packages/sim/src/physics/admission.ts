// Admission (P2 A1): matter entering the solver: the fracture gate and budget, compounds
// prepared from atoms, and one activation plan reconciled against the bodies already there.
import { Box } from "planck";
import type { PiecePhysics } from "@webwiz/content";
import { validContainment, type Cavity, type MatterContainment } from "../containment.js";
import { validSupportNetwork, type SupportNetwork } from "../support.js";
import { defaultMatterMaterial, matterMass, progressiveMatter, validMatterAssembly, validMatterMaterial, type MatterAssembly } from "../matter.js";
import { resolveBonds, componentsOf, type GraphAtom, type ResolvedBond } from "../matter-graph.js";
import { sourceOverlap, validSourceSpan, type MatterSourceSpan } from "../matter-source.js";
import { filterFor } from "./planes.js";
import { type Host, PREVIEW, m, type PropMatter, type NewAtom, type PropData, type AtomData, type PhysicsOptions, type FractureGate, OPEN_GATE, type Atom, type Compound, type Prepared, type ActivationSpec } from "./host.js";

export const installAdmission = (host: Host, opts: PhysicsOptions): void => {
  host.graphAtoms = (atoms: readonly Atom[]): GraphAtom[] => atoms.map((a) => ({ ...a, x: a.lx, y: a.ly }));
  host.runsOf = (atoms: readonly Atom[], bonds: readonly ResolvedBond[]) => componentsOf(atoms,bonds);
  host.pieceTuning = (): PiecePhysics => {
    if (!opts.pieces) throw new Error("no live pieces in this physics");
    return opts.pieces;
  };
  host.open = (g: FractureGate | undefined) => {
    host.reservedRectGroups.clear();
    host.capacityDemand = null;
    host.gate = g ?? OPEN_GATE;
    host.budgetLeft = { ...host.gate.budget, rects: host.gate.budget.rects ?? Infinity };
  };
  /** An unknown or invalid finite reservation cannot be used to open a source hole. */
  host.rectCost = (atoms: readonly Atom[]): number => {
    if (host.budgetLeft.rects === Infinity) return 0;
    let total = 0;
    const groups = new Map<string, number>();
    for (const a of atoms) {
      const n = host.gate.rectsByAtom?.get(a.key);
      const group = host.gate.rectGroupByAtom?.get(a.key);
      if (n === undefined || !Number.isSafeInteger(n) || n < 0 || (n === 0 && !group)) return Infinity;
      if (group) {
        const prior = groups.get(group);
        if (prior !== undefined && prior !== n) return Infinity;
        groups.set(group, n);
      } else total += n;
    }
    for (const [group, n] of groups) if (!host.reservedRectGroups.has(group)) total += n;
    return total;
  };
  /** Room for loose bodies with `atoms` atoms in all, all admissible: under the cap, and in the budget. */
  host.roomFor = (bodies: number, atoms: readonly Atom[]) => {
    const rects = host.rectCost(atoms);
    if (!Number.isFinite(rects) || !atoms.every((a) => host.gate.admissible.has(a.key))) return false;
    const shortage = {
      bodies: Math.max(0, bodies - Math.min(host.physics.maxDynamicProps - host.props.size, host.budgetLeft.bodies)),
      atoms: Math.max(0, atoms.length - host.budgetLeft.atoms),
      rects: Math.max(0, rects - host.budgetLeft.rects),
    };
    if (shortage.bodies || shortage.atoms || shortage.rects) {
      host.capacityDemand = shortage;
      host.refusedForRoom = true;
      return false;
    }
    return true;
  };
  host.attachedAtomCount = () => {
    let n = 0;
    for (const c of host.compounds.values()) if (!c.loose) n += c.atoms.length;
    return n;
  };
  /** The compound's fixtures from its atoms: sensors to props while attached; once loose, a prop's. */
  host.buildFixtures = (c: Compound) => {
    for (let f = c.body.getFixtureList(); f; ) {
      const next = f.getNext();
      c.body.destroyFixture(f);
      f = next;
    }
    for (const a of c.atoms) {
      c.body.createFixture(new Box(m(a.w / 2), m(a.h / 2), { x: m(a.lx), y: m(a.ly) }), {
        density: a.material.density,
        friction: a.material.friction,
        restitution: a.material.restitution,
        ...(() => { const f = filterFor(host.planeOfCompound(c), !c.loose); return { filterCategoryBits: f.categoryBits, filterMaskBits: f.maskBits }; })(),
        isSensor: !c.loose,
        userData: c.loose ? ({ prop: c.id, ...(c.assembly.geometry === "fixtures" ? { fixtureAtom: a.key } : {}) } satisfies PropData) : ({ piece: c.id, atom: a.key } satisfies AtomData),
      });
    }
    if (c.loose) c.body.resetMassData();
  };
  /** Atoms in a frame's coordinates, re-centred on their bounds: the offset of the new centre, and the atoms around it. */
  host.recentre = (atoms: readonly Atom[]): { cx: number; cy: number; atoms: Atom[] } => {
    const x0 = Math.min(...atoms.map((a) => a.lx - a.w / 2));
    const x1 = Math.max(...atoms.map((a) => a.lx + a.w / 2));
    const y0 = Math.min(...atoms.map((a) => a.ly - a.h / 2));
    const y1 = Math.max(...atoms.map((a) => a.ly + a.h / 2));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    return { cx, cy, atoms: atoms.map((a) => ({ ...a, lx: a.lx - cx, ly: a.ly - cy })).sort((a, b) => a.lx - b.lx || (a.key < b.key ? -1 : 1)) };
  };
  host.boundsOf = (atoms: readonly Atom[]) => ({
    w: Math.max(...atoms.map((a) => a.lx + a.w / 2)) - Math.min(...atoms.map((a) => a.lx - a.w / 2)),
    h: Math.max(...atoms.map((a) => a.ly + a.h / 2)) - Math.min(...atoms.map((a) => a.ly - a.h / 2)),
  });
  /** A static, attached compound of atoms at page positions (centres, px), atoms with their attachment flags. */
  host.attachedCompound = (atoms: readonly Atom[], cx: number, cy: number, assembly: MatterAssembly, bonds: ResolvedBond[], explicit: boolean): number => {
    const id = host.nextId++;
    const r = host.recentre(atoms);
    const body = host.world.createBody({ type: "static", position: { x: m(cx + r.cx), y: m(cy + r.cy) } });
    const c: Compound = { id, body, atoms: r.atoms, loose: false, assembly, bonds, explicit };
    host.buildFixtures(c);
    host.compounds.set(id, c);
    return id;
  };
  host.prepareCompound = (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly: MatterAssembly = progressiveMatter()): Prepared | null => {
    const t = host.pieceTuning();
    if (!atoms.length || atoms.length > t.maxPieces || !validMatterAssembly(assembly) ||
        (assembly.fracture.mode !== "progressive" && assembly.fracture.count !== atoms.length)) return null;
    const fallback = defaultMatterMaterial(host.physics, t);
    const records: Atom[] = [];
    for (const [i, a] of atoms.entries()) {
      if (!(a.w > 0 && a.h > 0) || ![a.x,a.y,a.w,a.h].every(Number.isFinite)) throw new Error("addCompound: finite position and positive size required");
      const material = { ...(a.material ?? fallback) };
      if (!validMatterMaterial(material)) return null;
      const mass = matterMass(a.w, a.h, material);
      if (!(Number.isFinite(mass) && mass > 0)) return null;
      records.push({ key: a.key, lx: a.x, ly: a.y, hx: a.x, hy: a.y, w: a.w, h: a.h, mass, attached: attached?.[i] ?? true, material,
        ...(a.sourceSolid !== undefined ? { sourceSolid: a.sourceSolid } : {}),
        ...(a.group !== undefined ? { group: a.group } : {}),
        ...(a.sourceSpan ? { sourceSpan: { ...a.sourceSpan } } : {}) });
    }
    // Caller-owned objects may be changed after addCompound. Copy fracture
    // data just as we copy geometry/material; replay never depends on aliases.
    const f = assembly.fracture;
    const own: MatterAssembly = { propKind: assembly.propKind, fracture: f.mode !== "progressive" ? { ...f, threshold: { ...f.threshold } } : { ...f }, ...(assembly.geometry ? { geometry: assembly.geometry } : {}), ...(assembly.rope ? { rope: { ...assembly.rope } } : {}) };
    // Same stable ordering as recentre; legacy horizontal runs get explicit
    // neighbouring bonds, authored networks may connect any two atoms.
    records.sort((a,b) => a.lx-b.lx || (a.key<b.key?-1:a.key>b.key?1:0));
    if (assembly.bonds !== undefined && records.every((a) => !a.attached)) return null;
    const bonds = resolveBonds(host.graphAtoms(records), assembly.bonds);
    if (bonds === null) return null;
    return { atoms: records, assembly: own, bonds, explicit: assembly.bonds !== undefined };
  };
  /** Shared admission check for both immediate and planned activation. */
  host.ordinaryMatter = (): PropMatter[] => [...host.props.values()].flatMap(p=>p.matter?[p.matter]:[]);
  host.uniqueMatter = (groups: Iterable<readonly PropMatter[]>): boolean => {
    const occupied = new Set<string>();
    const spans = new Map<string, MatterSourceSpan[]>();
    for (const atoms of groups) for (const a of atoms) {
      if (!a.key || occupied.has(a.key)) return false;
      occupied.add(a.key);
      const span = a.sourceSpan;
      if (!span) continue;
      if (!validSourceSpan(span)) return false;
      const list = spans.get(span.block) ?? [];
      if (list.some((s) => sourceOverlap(s,span))) return false;
      list.push(span);
      spans.set(span.block,list);
    }
    return true;
  };
  host.instantiate = (p: Prepared): number => host.attachedCompound(p.atoms, 0, 0, p.assembly, p.bonds, p.explicit);
  host.addCompound = (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly): number | null => {
    if (host.attachedAtomCount() + atoms.length > host.pieceTuning().maxPieces) return null;
    const p = host.prepareCompound(atoms,attached,assembly);
    if (!p || !host.uniqueMatter([...Array.from(host.compounds.values(),c=>c.atoms),...host.dormantMatter(),host.ordinaryMatter(),p.atoms])) return null;
    return host.instantiate(p);
  };
  /** Exact comparison of physical inputs, not DOM records or body IDs.
   * Home coordinates survive recentring. Attachment and resolved bond state
   * are included so a changed topology cannot accidentally reuse a body. */
  host.atomSignature = (a: Atom) => JSON.stringify([a.key,a.hx,a.hy,a.w,a.h,a.attached,a.material,a.sourceSolid,a.sourceSpan]);
  host.signature = (p: Prepared) => JSON.stringify([p.atoms.map(host.atomSignature),p.assembly,p.bonds,p.explicit]);
  host.activationPlan = () => {
    const staged = new Map<number, Prepared>();
    const relations: MatterContainment[] = [];
    let networks: readonly SupportNetwork[] = [];
    let next = 1;
    const loose = [...host.compounds.values()].filter(c=>c.loose).map(c=>c.atoms);
    const fits = (groups: readonly Prepared[]) =>
      groups.reduce((n,p)=>n+p.atoms.length,0) <= host.pieceTuning().maxPieces &&
      host.uniqueMatter([...loose,...host.dormantMatter(),host.ordinaryMatter(),...groups.map(p=>p.atoms)]);
    const add = (atoms: readonly NewAtom[], attached?: readonly boolean[], assembly?: MatterAssembly): number | null => {
      const p=host.prepareCompound(atoms,attached,assembly);
      if (!p || !fits([...staged.values(),p])) return null;
      const id=next++;
      staged.set(id,p);
      return id;
    };
    return {
      addCompound: add,
      removeCompound(id: number): void {
        if (relations.some(r=>r.shell===id || r.contents.includes(id)) ||
            networks.some(n=>n.nodes.some(x=>x.compound===id))) throw new Error("activation: remove related matter as a cohort");
        staged.delete(id);
      },
      compounds: () => ({ attached: [...staged.keys()] }),
      /** Replace side representations with a shell and independently supported
       * cargo. Validate the final set, not an impossible intermediate duplicate.
       * Failed replacement leaves the original side plan entirely intact. */
      contain(sides: readonly number[], shell: ActivationSpec, cargo: readonly ActivationSpec[], cavity: Cavity): boolean {
        if (!PREVIEW) return false;
        host.note("ww-preview-sim-containment");
        if (!sides.length || new Set(sides).size !== sides.length || relations.length >= 64 ||
            sides.some(id=>!staged.has(id) || relations.some(r=>r.shell===id || r.contents.includes(id)) ||
              networks.some(n=>n.nodes.some(x=>x.compound===id)))) return false;
        const p=host.prepareCompound(shell.atoms,shell.attached,shell.assembly);
        if (!p || p.assembly.fracture.mode !== "release" || p.assembly.geometry !== "fixtures" || !p.explicit) return false;
        const old=sides.flatMap(id=>staged.get(id)!.atoms.map(host.atomSignature)).sort();
        const replacement=p.atoms.map(host.atomSignature).sort();
        if (old.length!==replacement.length || old.some((x,i)=>x!==replacement[i])) return false;
        const contents: Prepared[]=[];
        for (const spec of cargo) {
          const c=host.prepareCompound(spec.atoms,spec.attached,spec.assembly);
          if (!c || c.assembly.fracture.mode!=="release" || c.atoms.length!==1) return false;
          contents.push(c);
        }
        const home=(a: Atom)=>({x:a.hx,y:a.hy,w:a.w,h:a.h});
        if (!validContainment(cavity,p.atoms.map(home),contents.flatMap(c=>c.atoms.map(home)))) return false;
        const remaining=[...staged].filter(([id])=>!sides.includes(id)).map(([,p])=>p);
        if (!fits([...remaining,p,...contents])) return false;
        for (const id of sides) staged.delete(id);
        const shellId=next++;
        staged.set(shellId,p);
        const ids=contents.map(c=>{const id=next++;staged.set(id,c);return id;});
        relations.push({shell:shellId,contents:ids,cavity:{...cavity}});
        return true;
      },
      setSupportNetworks(input: readonly SupportNetwork[]): boolean {
        if (!PREVIEW) return input.length === 0;
        if (input.length) host.note("ww-preview-sim-support");
        if (input.length>64) return false;
        const seen=new Set<number>();
        for (const network of input) {
          if (!validSupportNetwork(network)) return false;
          for (const n of network.nodes) if (n.compound!==null) {
            const p=staged.get(n.compound);
            if (!p || p.assembly.fracture.mode!=="shatter" || seen.has(n.compound)) return false;
            seen.add(n.compound);
          }
        }
        networks=input.map(n=>({nodes:n.nodes.map(x=>({...x})),bonds:n.bonds.map(x=>({...x}))}));
        return true;
      },
      /** Called once, synchronously after planning. Loose bodies are untouched.
       * Retain exact matches, remove obsolete fixtures, then instantiate only
       * new or changed compounds. Relations are remapped to real body IDs. */
      commit() {
        if (!fits([...staged.values()])) throw new Error("activation: invalid final matter set");
        const existing=new Map<string,number>();
        for (const c of host.compounds.values()) if (!c.loose) existing.set(host.signature(c),c.id);
        const ids=new Map<number,number>();
        for (const [id,p] of staged) {
          const retained=existing.get(host.signature(p));
          if (retained!==undefined) ids.set(id,retained);
        }
        const keep=new Set(ids.values());
        let removed=0, created=0;
        host.supportOf.clear();
        host.containmentOf.clear();
        for (const c of [...host.compounds.values()]) if (!c.loose && !keep.has(c.id)) { host.removeCompound(c.id); removed++; }
        for (const [id,p] of staged) if (!ids.has(id)) { ids.set(id,host.instantiate(p)); created++; }
        const mapped=networks.map(n=>({...n,nodes:n.nodes.map(x=>({...x,compound:x.compound===null?null:ids.get(x.compound)!}))}));
        const cavities=relations.map(r=>({...r,shell:ids.get(r.shell)!,contents:r.contents.map(id=>ids.get(id)!)}));
        // All relation references were validated against the staged set.
        if (!host.setSupportNetworks(mapped) || !host.setContainments(cavities)) throw new Error("activation: invalid committed relations");
        return { retained:keep.size,removed,created };
      },
    };
  };
  /** A single synchronous host layout pass. The planner allocates no bodies
   * and exposes only temporary IDs; only the final diff reaches Planck. */
  host.activateMatter = (build: (plan: Omit<ReturnType<typeof host.activationPlan>,"commit">) => void) => {
    const plan=host.activationPlan();
    build(plan);
    return plan.commit();
  };
};
