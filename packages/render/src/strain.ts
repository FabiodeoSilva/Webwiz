// Strain (P2 B3): a word or heading over Jay's carry or push limit strains. It flexes slightly
// and shows a hairline crack at its weakest bond, drawn only in our layer: page text is never
// moved or redrawn (rule 1), so the flex is the crack's own bow and a faint sag along the
// body's top and bottom edges. No keys, bars or labels. It comes in over STRAIN_IN_MS and is
// gone STRAIN_OUT_MS after it ends, well inside the plan's 300 ms. One canvas, drawn only
// while some strain shows; still under reduced motion.

export type StrainBox = { x: number; y: number; w: number; h: number };
/** One straining body: its id, its box (document px) and its weakest point, where the crack is. */
export type StrainMark = { id: string; box: StrainBox; at: { x: number; y: number } };

export const STRAIN_IN_MS = 80;
export const STRAIN_OUT_MS = 250;

/** How strongly a strain shows, 0–1: in over STRAIN_IN_MS from `start`, out over STRAIN_OUT_MS after `end`. */
export const strainLevel = (now: number, start: number, end: number | null): number => {
  const upTo = (t: number) => Math.min(1, Math.max(0, (t - start) / STRAIN_IN_MS));
  if (end === null) return upTo(now);
  // Let go: it fades from wherever it had come to, never rising further.
  return upTo(end) * Math.max(0, 1 - (now - end) / STRAIN_OUT_MS);
};

/** A small, stable hash of the id, so each body's crack keeps its shape. */
const seedOf = (id: string): number => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
};
const unit = (seed: number, i: number): number => {
  let x = Math.imul(seed ^ (i * 0x9e3779b1), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

/**
 * The crack: a hairline from the top edge at the weakest point, down through `depth` (0–1) of the
 * box, zigzagging within a few px of that point, with one short branch. Points in document px.
 */
export const crackPath = (mark: StrainMark, depth: number): { main: { x: number; y: number }[]; branch: { x: number; y: number }[] } => {
  const { box } = mark, seed = seedOf(mark.id);
  const x0 = Math.min(box.x + box.w - 1, Math.max(box.x + 1, mark.at.x));
  const len = Math.max(2, box.h * Math.min(1, Math.max(0, depth)));
  const steps = Math.max(3, Math.round(len / 4)), wobble = Math.min(3, Math.max(1, box.w * 0.02));
  const main = [{ x: x0, y: box.y }];
  for (let i = 1; i <= steps; i++) {
    const x = x0 + (unit(seed, i) * 2 - 1) * wobble;
    main.push({ x: Math.min(box.x + box.w - 1, Math.max(box.x + 1, x)), y: box.y + len * i / steps });
  }
  const from = main[Math.max(1, Math.floor(steps / 2))]!, side = unit(seed, 99) < 0.5 ? -1 : 1;
  const branch = [from, { x: from.x + side * wobble * 1.6, y: from.y + len * 0.18 }, { x: from.x + side * wobble * 2.4, y: from.y + len * 0.3 }];
  return { main, branch };
};

export type Strain = {
  /** The bodies straining now; a body left out starts to fade. */
  set(marks: readonly StrainMark[]): void;
  /** The ids showing now, with how strongly (status and tests). */
  showing(): { id: string; level: number }[];
  destroy(): void;
};

export const createStrain = (root: Node & ParentNode, opts: { win?: Window } = {}): Strain => {
  const doc = root.ownerDocument ?? (root as unknown as Document);
  const win = opts.win ?? doc.defaultView!;
  const el = doc.createElement("canvas");
  el.className = "strain";
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;display:none";
  root.appendChild(el);
  const ctx = el.getContext("2d");
  const still = () => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const live = new Map<string, { mark: StrainMark; start: number; end: number | null }>();
  let raf = 0;

  const line = (pts: readonly { x: number; y: number }[], dx: number, dy: number) => {
    if (!ctx || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x + dx, pts[0]!.y + dy);
    for (const p of pts.slice(1)) ctx.lineTo(p.x + dx, p.y + dy);
    ctx.stroke();
  };
  const draw = (mark: StrainMark, k: number, t: number) => {
    if (!ctx) return;
    const { box } = mark, sag = Math.min(2, 0.6 + box.h * 0.02) * k;
    const shake = still() ? 0 : Math.sin(t * 0.09 + seedOf(mark.id)) * 0.35 * k;
    const cx = Math.min(box.x + box.w, Math.max(box.x, mark.at.x));
    // The flex: the top and bottom edges sag a little towards the crack.
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(40, 36, 30, ${0.16 * k})`;
    for (const y of [box.y - 0.5, box.y + box.h + 0.5]) {
      ctx.beginPath();
      ctx.moveTo(box.x, y);
      ctx.quadraticCurveTo(cx, y + sag * 2 + shake, box.x + box.w, y);
      ctx.stroke();
    }
    // The crack: a dark hairline with a light lip beside it, so it reads as a split, not a stroke.
    const { main, branch } = crackPath(mark, 0.45 + 0.4 * k);
    ctx.lineJoin = "round";
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.7 * k})`;
    line(main, 0.8 + shake, 0.4);
    ctx.strokeStyle = `rgba(28, 24, 22, ${0.8 * k})`;
    line(main, shake, 0);
    ctx.lineWidth = 0.75;
    line(branch, shake, 0);
  };

  const tick = (t: number) => {
    raf = 0;
    if (!ctx) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const shown: [StrainMark, number][] = [];
    for (const [id, s] of live) {
      const k = strainLevel(t, s.start, s.end);
      if (s.end !== null && k <= 0) { live.delete(id); continue; }
      if (k <= 0) continue;
      shown.push([s.mark, k]);
      const b = s.mark.box;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    if (live.size === 0) { el.style.display = "none"; return; }
    if (shown.length) {
      const pad = 6, r = { x: Math.floor(x0 - pad), y: Math.floor(y0 - pad), w: Math.ceil(x1 - x0 + 2 * pad), h: Math.ceil(y1 - y0 + 2 * pad) };
      const dpr = Math.min(2, win.devicePixelRatio || 1), W = Math.ceil(r.w * dpr), H = Math.ceil(r.h * dpr);
      if (el.width !== W || el.height !== H) { el.width = W; el.height = H; el.style.width = `${r.w}px`; el.style.height = `${r.h}px`; }
      el.style.transform = `translate(${r.x}px, ${r.y}px)`;
      el.style.display = "block";
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.setTransform(dpr, 0, 0, dpr, -r.x * dpr, -r.y * dpr);
      for (const [mark, k] of shown) draw(mark, k, t);
    } else el.style.display = "none";
    raf = win.requestAnimationFrame(tick);
  };
  const run = () => { if (!raf && ctx) raf = win.requestAnimationFrame(tick); };

  return {
    set(marks) {
      const now = win.performance.now(), seen = new Set<string>();
      for (const mark of marks) {
        seen.add(mark.id);
        const s = live.get(mark.id);
        if (s && s.end === null) s.mark = mark;
        else live.set(mark.id, { mark, start: s ? now - STRAIN_IN_MS * strainLevel(now, s.start, s.end) : now, end: null });
      }
      for (const [id, s] of live) if (!seen.has(id) && s.end === null) s.end = now;
      if (live.size) run();
    },
    showing() {
      const now = win.performance.now();
      return [...live].map(([id, s]) => ({ id, level: strainLevel(now, s.start, s.end) })).filter((s) => s.level > 0);
    },
    destroy() {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      live.clear();
      el.remove();
    },
  };
};
