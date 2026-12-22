// Containment authoring is independent of rigid bonds. A cavity is a region
// inside real shell fixtures, not another collider, weld or gravity rule.
export type Cavity = Readonly<{ x: number; y: number; w: number; h: number }>;
export type MatterContainment = Readonly<{ shell: number; contents: readonly number[]; cavity: Cavity }>;
export type MatterFootprint = Readonly<{ x: number; y: number; w: number; h: number }>; // centre coordinates

const valid = (r: Cavity) => [r.x,r.y,r.w,r.h,r.x+r.w,r.y+r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;
const rect = (f: MatterFootprint): Cavity => ({x:f.x-f.w/2,y:f.y-f.h/2,w:f.w,h:f.h});
const overlaps = (a: Cavity,b: Cavity) => Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x) > 1e-7 && Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y) > 1e-7;
const inside = (a: Cavity,b: Cavity) => a.x >= b.x && a.y >= b.y && a.x+a.w <= b.x+b.w && a.y+a.h <= b.y+b.h;
const EPS = 0.01;
const close = (a:number,b:number) => Math.abs(a-b) <= EPS;
const covers = (spans: readonly [number,number][], from:number, to:number) => {
  let end=from;
  for (const [a,b] of [...spans].sort((a,b)=>a[0]-b[0])) {
    if (b <= end) continue;
    if (a > end+EPS) return false;
    end=b;
    if (end >= to-EPS) return true;
  }
  return false;
};

/** Reject fictitious cavities, interpenetration and cargo outside the shell.
 * Openings remain real gaps between fixtures; no virtual wall is created. */
export const validContainment = (cavity: Cavity, shell: readonly MatterFootprint[], contents: readonly MatterFootprint[]): boolean => {
  const walls = shell.map(rect), cargo = contents.map(rect);
  if (!valid(cavity) || walls.length < 2 || walls.length > 64 || !cargo.length || cargo.length > 64 ||
      [...walls,...cargo].some((r)=>!valid(r)) || walls.some((r)=>overlaps(r,cavity)) ||
      cargo.some((r)=>!inside(r,cavity))) return false;
  const x = Math.min(...walls.map((r)=>r.x)), y = Math.min(...walls.map((r)=>r.y));
  const bounds = {x,y,w:Math.max(...walls.map((r)=>r.x+r.w))-x,h:Math.max(...walls.map((r)=>r.y+r.h))-y};
  if (!inside(cavity,bounds) || walls.some((r,i)=>walls.slice(i+1).some((q)=>overlaps(r,q)))) return false;
  // A rectangular cavity must have three genuinely continuous boundaries
  // (or four). A gap in an alleged wall must stay a gap; do not invent one.
  const bottom=cavity.y+cavity.h, right=cavity.x+cavity.w;
  const horizontal=(ws:readonly Cavity[])=>covers(ws.map((r)=>[r.x,r.x+r.w]),cavity.x,right);
  const vertical=(ws:readonly Cavity[])=>covers(ws.map((r)=>[r.y,r.y+r.h]),cavity.y,bottom);
  const sides=[
    horizontal(walls.filter((r)=>close(r.y+r.h,cavity.y))),
    horizontal(walls.filter((r)=>close(r.y,bottom))),
    vertical(walls.filter((r)=>close(r.x+r.w,cavity.x))),
    vertical(walls.filter((r)=>close(r.x,right))),
  ];
  if (sides.filter(Boolean).length < 3) return false;
  return cargo.every((r,i)=>cargo.slice(i+1).every((q)=>!overlaps(r,q)));
};
