// U2: bounded stable-key connectivity and an approximate deterministic
// two-dimensional load model. No joints, DOM, timers or unbounded iteration.
import { bondMass, bondAxialSpeed, bondCrackCarry, groupAttachment, type MatterBond, type MatterBondEnd } from "./matter.js";

export type GraphAtom = MatterBondEnd & { key: string; x: number; y: number; w: number; attached: boolean; group?: string };
export type ResolvedBond = Readonly<{
  a: string; b: string;
  /** Hinge offset relative to endpoint a, in the body's local coordinates. */
  dx: number; dy: number;
  nx: number; ny: number; span: number; strength: number;
}>;
export type GraphLoad = { x: number; y: number; jx: number; jy: number };
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const finite = (...v: number[]) => v.every(Number.isFinite);
const pair = (a: string, b: string) => JSON.stringify(a < b ? [a,b] : [b,a]);

/** The implicit legacy run is also a real graph. Explicit shapes need not be
 * horizontal, are bounded to four edges per atom, and must start connected. */
export const resolveBonds = (atoms: readonly GraphAtom[], authored?: readonly MatterBond[]): ResolvedBond[] | null => {
  const byKey = new Map(atoms.map((a) => [a.key,a]));
  if (byKey.size !== atoms.length || atoms.some((a) => !a.key)) return null;
  if (!authored) return atoms.slice(1).map((b,i) => {
    const a = atoms[i]!;
    return { a: a.key, b: b.key, dx: (a.x + a.w / 2 + b.x - b.w / 2) / 2 - a.x,
      dy: (b.y - a.y) / 2, nx: 1, ny: 0, span: Math.min(a.h,b.h), strength: 1 };
  });
  if (atoms.length > 64 || authored.length > atoms.length * 4) return null;
  const seen = new Set<string>();
  const bonds: ResolvedBond[] = [];
  for (const edge of authored) {
    const [ak,bk] = edge.a < edge.b ? [edge.a,edge.b] : [edge.b,edge.a];
    const a = byKey.get(ak), b = byKey.get(bk);
    const key = pair(ak,bk);
    if (!a || !b || ak === bk || seen.has(key)) return null;
    seen.add(key);
    const len = Math.hypot(b.x-a.x,b.y-a.y);
    if (!(len > 0 && Number.isFinite(len))) return null;
    const nx = (b.x-a.x)/len, ny = (b.y-a.y)/len;
    const width = (atom: GraphAtom) => Math.abs(ny)*atom.w + Math.abs(nx)*atom.h;
    const span = edge.spanPx ?? Math.min(width(a),width(b));
    const strength = edge.strength ?? 1;
    const x = edge.point?.x ?? (a.x+b.x)/2, y = edge.point?.y ?? (a.y+b.y)/2;
    if (!finite(x,y,span,strength) || span <= 0 || strength <= 0) return null;
    bonds.push({ a: ak, b: bk, dx: x-a.x, dy: y-a.y, nx, ny, span, strength });
  }
  bonds.sort((a,b) => cmp(a.a,b.a) || cmp(a.b,b.b));
  return componentsOf(atoms,bonds).length === 1 ? bonds : null;
};

const adjacency = (atoms: readonly {key:string}[], bonds: readonly ResolvedBond[]) => {
  const at = new Map(atoms.map((a,i) => [a.key,i]));
  const adj: {j:number; edge:ResolvedBond}[][] = atoms.map(() => []);
  for (const edge of bonds) {
    const i = at.get(edge.a), j = at.get(edge.b);
    if (i === undefined || j === undefined) continue;
    adj[i]!.push({j,edge}); adj[j]!.push({j:i,edge});
  }
  for (const list of adj) list.sort((a,b) => a.j-b.j);
  return adj;
};

/** Components in input atom order; each atom appears exactly once. */
export const componentsOf = (atoms: readonly {key:string}[], bonds: readonly ResolvedBond[]): number[][] => {
  const adj = adjacency(atoms,bonds), seen = new Set<number>(), out: number[][] = [];
  for (let i=0;i<atoms.length;i++) {
    if (seen.has(i)) continue;
    const q = [i]; seen.add(i);
    for (let k=0;k<q.length;k++) for (const {j} of adj[q[k]!]!) if (!seen.has(j)) { seen.add(j); q.push(j); }
    out.push(q.sort((a,b) => a-b));
  }
  return out;
};
export const bondsWithin = (bonds: readonly ResolvedBond[], atoms: readonly {key:string}[]): ResolvedBond[] => {
  const keys = new Set(atoms.map((a) => a.key));
  return bonds.filter((e) => keys.has(e.a) && keys.has(e.b));
};

const bondMoment = (a: GraphAtom, b: GraphAtom, e: ResolvedBond) =>
  bondMass(a,b) * Math.min(a.material.cohesionSpeed,b.material.cohesionSpeed) * e.span * e.strength;

/** Attached impact: route scalar impulse outwards once per edge/layer. A
 * branch shares its residual load, converging routes sum at the same depth.
 * Same-layer edges remain available as alternate support paths (no recirculation).
 * This is a gameplay load approximation, not finite-element stress analysis. */
export const planGraphImpact = (atoms: readonly GraphAtom[], bonds: readonly ResolvedBond[], root: number, load: number, at: {x:number;y:number}) => {
  const adj = adjacency(atoms,bonds), depth = atoms.map(() => -1), order = [root];
  const byKey = new Map(atoms.map((a,i) => [a.key,i]));
  depth[root] = 0;
  for (let k=0;k<order.length;k++) {
    const i=order[k]!;
    for (const {j} of adj[i]!) if (depth[j] === -1) { depth[j] = depth[i]!+1; order.push(j); }
  }
  const pending = atoms.map(() => 0); pending[root]=load;
  const attached = atoms.map((a) => a.attached), cracked: string[] = [], cuts: ResolvedBond[] = [];
  let absorbed=0;
  for (const i of order) {
    let left=pending[i]!;
    if (left <= 0) continue;
    const a=atoms[i]!;
    if (attached[i]) {
      // A letter's attachment is its word's (L3): the group cracks together or not at all.
      const { strength, members } = groupAttachment(atoms.map((x, j) => ({ ...x, attached: attached[j]! })), i);
      if (left <= strength) continue;
      left-=strength; absorbed+=strength;
      for (const j of members) { attached[j]=false; cracked.push(atoms[j]!.key); }
    }
    const outgoing=adj[i]!.filter(({j}) => depth[j]! > depth[i]!);
    if (!outgoing.length) continue;
    const share=left/outgoing.length;
    for (const {j,edge} of outgoing) {
      const b=atoms[j]!, origin=atoms[byKey.get(edge.a)!]!;
      const lever=Math.max(Math.abs((origin.x+edge.dx-at.x)*edge.nx+(origin.y+edge.dy-at.y)*edge.ny),edge.span/2);
      if (share*lever > bondMoment(a,b,edge)) {
        cuts.push(edge);
        // A brittle material's crack runs on (P3 B1, as on a rule's row): `crackCarry` of the
        // load goes past the break. Without it the break ends the crack on this branch.
        const carry=bondCrackCarry(a,b);
        if (carry>0) pending[j]!+=share*carry;
      }
      else pending[j]!+=share;
    }
  }
  const cutSet=new Set(cuts), surviving=bonds.filter((e) => !cutSet.has(e));
  return { attached, cracked, cuts, surviving, components: componentsOf(atoms,surviving), absorbed };
};

/**
 * P3 B3, a frame's corners: a part that comes off where a bond to still-attached matter was cut,
 * and whose ends both break to a hinge (`weldBreaksTo`), hangs from that bond's point, as a peeled
 * word hangs from its last edge (P2 B2). Of such bonds, the one farthest from the blow. Its
 * strength is the bond's own at its shortest lever. Null: none, so it falls free (glass).
 */
export const graphHinge = (atoms: readonly GraphAtom[], plan: { attached: readonly boolean[]; cuts: readonly ResolvedBond[]; components: readonly (readonly number[])[] }, at: { x: number; y: number }):
    { atom: string; at: { x: number; y: number }; strength: number } | null => {
  const byKey = new Map(atoms.map((q, i) => [q.key, i]));
  const comp = new Map<number, number>();
  plan.components.forEach((run, c) => { for (const i of run) comp.set(i, c); });
  const held = plan.components.map((run) => run.some((i) => plan.attached[i]));
  let best: { atom: string; at: { x: number; y: number }; strength: number; d: number } | null = null;
  for (const e of plan.cuts) {
    const ia = byKey.get(e.a)!, ib = byKey.get(e.b)!;
    const ca = comp.get(ia)!, cb = comp.get(ib)!;
    if (ca === cb || held[ca] === held[cb]) continue;
    const a = atoms[ia]!, b = atoms[ib]!;
    if (a.material.weldBreaksTo !== "hinge" || b.material.weldBreaksTo !== "hinge") continue;
    const x = a.x + e.dx, y = a.y + e.dy;
    const loose = held[ca] ? b : a;
    const d = Math.hypot(x - at.x, y - at.y);
    if (best && d <= best.d) continue;
    best = { atom: loose.key, at: { x: x - loose.x, y: y - loose.y }, strength: bondMoment(a, b, e) / Math.max(e.span / 2, 1e-9), d };
  }
  return best && { atom: best.atom, at: best.at, strength: best.strength };
};

/** Assign an external contact to its nearest actual fixture (distance to box,
 * center as tie-break). That avoids allocating impulse to a gap or phantom cut. */
const contactAtom=(atoms:readonly GraphAtom[], l:GraphLoad):number => {
  let best=0, d=Infinity, center=Infinity;
  for (const [i,a] of atoms.entries()) {
    const dx=Math.abs(l.x-a.x), dy=Math.abs(l.y-a.y);
    const next=Math.max(0,dx-a.w/2)**2+Math.max(0,dy-a.h/2)**2, c=dx*dx+dy*dy;
    if(next<d || (next===d && c<center)) { best=i;d=next;center=c; }
  }
  return best;
};

/** Worst overloaded bond of a loose arbitrary graph. A bridge's real component
 * defines the free-body cut; in a cycle, portion the load by edges crossing a
 * geometric partition. No new rigid body until connectivity actually breaks. */
export const worstGraphBond=(atoms:readonly GraphAtom[], bonds:readonly ResolvedBond[], loads:readonly GraphLoad[]):ResolvedBond | null => {
  const byKey=new Map(atoms.map((a,i)=>[a.key,i]));
  const mass=atoms.reduce((s,a)=>s+a.mass,0);
  const cx=atoms.reduce((s,a)=>s+a.mass*a.x,0)/mass, cy=atoms.reduce((s,a)=>s+a.mass*a.y,0)/mass;
  const inertia=atoms.reduce((s,a)=>s+a.mass*((a.x-cx)**2+(a.y-cy)**2+(a.w*a.w+a.h*a.h)/12),0);
  const contacts=loads.map((l)=>({l,i:contactAtom(atoms,l),omega:((l.x-cx)*l.jy-(l.y-cy)*l.jx)/inertia}));
  let winner:ResolvedBond|null=null, worst=1;
  for (const e of bonds) {
    const ai=byKey.get(e.a)!, bi=byKey.get(e.b)!, a=atoms[ai]!, b=atoms[bi]!;
    const x=a.x+e.dx, y=a.y+e.dy;
    const parts=componentsOf(atoms,bonds.filter((f)=>f!==e));
    const side=new Set(parts.length>1?parts.find((p)=>p.includes(bi))!:atoms.flatMap((q,i)=>i===bi || (i!==ai && (q.x-x)*e.nx+(q.y-y)*e.ny>0)?[i]:[]));
    const paths=bonds.filter((f)=>side.has(byKey.get(f.a)!)!==side.has(byKey.get(f.b)!)).length;
    let moment=0,jx=0,jy=0;
    for(const {l,i,omega} of contacts) {
      for (const k of side) {
        const q=atoms[k]!;
        const ix=q.mass*(l.jx/mass-omega*(q.y-cy)), iy=q.mass*(l.jy/mass+omega*(q.x-cx));
        jx+=ix;jy+=iy;
        moment+=(q.x-x)*iy-(q.y-y)*ix+q.mass*(q.w*q.w+q.h*q.h)/12*omega;
      }
      if(side.has(i)){jx-=l.jx;jy-=l.jy;moment-=(l.x-x)*l.jy-(l.y-y)*l.jx;}
    }
    const axial=bondAxialSpeed(a,b);
    const base=bondMass(a,b)*e.strength*Math.max(1,paths);
    const slip=axial===undefined?0:Math.abs(jx*e.nx+jy*e.ny)/(base*axial);
    const shear=Math.abs(-jx*e.ny+jy*e.nx)/(base*Math.min(a.material.cohesionSpeed,b.material.cohesionSpeed));
    const ratio=Math.max(Math.abs(moment)/(bondMoment(a,b,e)*Math.max(1,paths)),slip,shear);
    if(ratio>worst){worst=ratio;winner=e;}
  }
  return winner;
};
