// The grab cue (extension doc, Section 5.11; ADR-024, decision 2): what a grab would take,
// drawn as one canvas in the document layer, so it scrolls with the page. Six looks the
// owner chose between after playtesting B2 (the boxed outline was jarring; the studies
// are in the P2 record): an iridescent liquid round the word, fireflies, fireflies that
// pool into the liquid, iridescent fire, a leaking drip, and all three iridescent ones on
// one shared rim. It draws only while there is a target (and for its short fade after);
// otherwise no frame runs. With reduced motion every look holds still. Nothing is read
// from the page: the box comes in, pixels go out, never over the word itself.

export type CueBox = { x: number; y: number; w: number; h: number };
export const CUE_STYLES = ["all", "liquid", "fireflies", "pool", "fire", "drip"] as const;
export type CueStyle = typeof CUE_STYLES[number];

type Rgb = readonly [number, number, number];
/** Thin-film colours: rose, violet, sky, mint, gold. */
const FILM: readonly Rgb[] = [[255, 110, 180], [150, 120, 255], [80, 180, 255], [80, 220, 160], [255, 190, 60]];
const film = (h: number): Rgb => {
  const s = (((h % 1) + 1) % 1) * FILM.length, i = Math.floor(s) % FILM.length, j = (i + 1) % FILM.length, u = s - Math.floor(s);
  const a = FILM[i]!, b = FILM[j]!;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
};

/** One drop of the field: where, how big (r²), how faded, its age (0–1), its stretch. */
type Part = { x: number; y: number; r2: number; fade: number; age: number; sx: number; sy: number };
const part = (x: number, y: number, r: number, fade = 1, age = 0, sx = 1, sy = 1): Part => ({ x, y, r2: r * r, fade, age, sx, sy });
type Shade = (px: number, py: number, f: number, fade: number, age: number) => number; // alpha; colour via `tint`

/**
 * Draws a metaball field. Each part adds itself only to the pixels it can reach, so the
 * cost follows the parts, not the area (a few hundred µs a frame for a word).
 */
const createField = (doc: Document) => {
  const cv = doc.createElement("canvas");
  const cx = cv.getContext("2d");
  let F = new Float32Array(0), FD = F, FA = F;
  return (ctx: CanvasRenderingContext2D, parts: readonly Part[], scale: number, box: CueBox, shade: Shade, tint: (px: number, py: number, f: number, age: number) => Rgb) => {
    if (!cx || parts.length === 0) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, rmax = 0;
    for (const q of parts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); rmax = Math.max(rmax, q.r2); }
    const m = Math.sqrt(rmax) * 3;
    x0 -= m; y0 -= m; x1 += m; y1 += m;
    const gw = Math.ceil((x1 - x0) / scale), gh = Math.ceil((y1 - y0) / scale), n = gw * gh;
    if (gw <= 0 || gh <= 0 || n > 250_000) return;
    if (F.length < n) { F = new Float32Array(n * 2); FD = new Float32Array(n * 2); FA = new Float32Array(n * 2); }
    F.fill(0, 0, n); FD.fill(0, 0, n); FA.fill(0, 0, n);
    for (const q of parts) {
      const reach = Math.sqrt(q.r2 / 0.03), ax = reach / q.sx / scale, ay = reach / q.sy / scale;
      const qx = (q.x - x0) / scale, qy = (q.y - y0) / scale;
      const gx0 = Math.max(0, Math.floor(qx - ax)), gx1 = Math.min(gw - 1, Math.ceil(qx + ax));
      const gy0 = Math.max(0, Math.floor(qy - ay)), gy1 = Math.min(gh - 1, Math.ceil(qy + ay));
      for (let gy = gy0; gy <= gy1; gy++) {
        const dy = (gy - qy) * scale * q.sy, dy2 = dy * dy + 0.5, row = gy * gw;
        for (let gx = gx0; gx <= gx1; gx++) {
          const dx = (gx - qx) * scale * q.sx, v = q.r2 / (dx * dx + dy2), k = row + gx;
          F[k]! += v; FD[k]! += v * q.fade; FA[k]! += v * q.age;
        }
      }
    }
    if (cv.width !== gw || cv.height !== gh) { cv.width = gw; cv.height = gh; }
    const img = cx.createImageData(gw, gh), d = img.data;
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const k = gy * gw + gx, f = F[k]!;
      if (f < 0.6) continue;
      const px = x0 + gx * scale, py = y0 + gy * scale, fade = FD[k]! / f, age = FA[k]! / f;
      let a = shade(px, py, f, fade, age);
      // Never over the word itself: it has to stay readable.
      if (px > box.x - 1 && px < box.x + box.w + 1 && py > box.y && py < box.y + box.h) a = Math.min(a, 0.03);
      if (a < 0.01) continue;
      const [r, g, b] = tint(px, py, f, age), o = k * 4;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a * 255;
    }
    cx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cv, x0, y0, gw * scale, gh * scale);
  };
};

type Spring = { x: number; y: number; vx: number; vy: number; k: number };
const spring = (p: Spring, tx: number, ty: number, damp: number) => {
  p.vx = (p.vx + (tx - p.x) * p.k) * damp; p.vy = (p.vy + (ty - p.y) * p.k) * damp; p.x += p.vx; p.y += p.vy;
};

/** A point round a rounded rectangle, u in [0, 1). */
const rimAt = (L: number, R: number, T: number, B: number, rad: number, u: number): [number, number] => {
  const w = R - L - 2 * rad, h = B - T - 2 * rad, q = Math.PI * rad / 2, per = 2 * w + 2 * h + 4 * q;
  let d = u * per;
  const arc = (cx: number, cy: number, a0: number, s: number): [number, number] => [cx + Math.cos(a0 + s / rad) * rad, cy + Math.sin(a0 + s / rad) * rad];
  const segs: [number, (s: number) => [number, number]][] = [
    [w, (s) => [L + rad + s, T]], [q, (s) => arc(R - rad, T + rad, -Math.PI / 2, s)],
    [h, (s) => [R, T + rad + s]], [q, (s) => arc(R - rad, B - rad, 0, s)],
    [w, (s) => [R - rad - s, B]], [q, (s) => arc(L + rad, B - rad, Math.PI / 2, s)],
    [h, (s) => [L, B - rad - s]], [q, (s) => arc(L + rad, T + rad, Math.PI, s)],
  ];
  for (const [len, f] of segs) { if (d <= len) return f(d); d -= len; }
  return [L + rad, T];
};

type Spark = { x: number; y: number; vx: number; vy: number; age: number; s: number; ph: number };
type Drop = { x: number; y: number; age: number; free: boolean; vy: number; fall: number; s: number; sway: number; trail: { x: number; y: number }[] };
const SPARK_LIFE = 1500, DROP_FALL = 46;

export type Cue = {
  /** Shows the cue on this box (document px), or lets it go. */
  show(box: CueBox | null): void;
  setStyle(style: CueStyle): void;
  readonly style: CueStyle;
  destroy(): void;
};

export const createCue = (root: Node & ParentNode, opts: { style?: CueStyle; win?: Window } = {}): Cue => {
  const doc = root.ownerDocument ?? (root as unknown as Document);
  const win = opts.win ?? doc.defaultView!;
  const el = doc.createElement("canvas");
  el.className = "cue";
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;display:none";
  root.appendChild(el);
  const ctx = el.getContext("2d");
  const field = createField(doc);
  const still = () => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  let style: CueStyle = opts.style ?? "all";
  let box: CueBox | null = null, last: CueBox | null = null, changedAt = 0;
  let raf = 0, prev = 0, alpha = 0;

  // ---- state shared by the looks ----
  const N = 18;
  const blobs: (Spring & { ph: number; s: number; a0: number; k0: number })[] = Array.from({ length: N }, (_, i) => ({
    x: 0, y: 0, vx: 0, vy: 0, k: 0, ph: i * 2.3, s: [1.25, 0.8, 1.05, 0.7, 1.35, 0.9, 1.1, 0.75, 1.0][i % 9]!,
    a0: (i + [0, .25, -.2, .35, -.1, .2, -.3, .15, 0][i % 9]!) / N, k0: 0.03 + ((i * 7) % 5) * 0.011,
  }));
  const flies: (Spring & { ph: number; sp: number; blink: number })[] = Array.from({ length: 6 }, (_, i) => ({
    x: 0, y: 0, vx: 0, vy: 0, k: 0.018 + (i % 3) * 0.008, ph: i * 2.39, sp: 0.6 + (i % 3) * 0.25, blink: i * 977,
  }));
  let rim: Spring[] = [];
  let sparks: Spark[] = [], drops: Drop[] = [];
  let spawn = 0, nextDrop = 0, pool = 0, settledAt = Infinity, placed = false;

  const reset = () => { placed = false; rim = []; sparks = []; drops = []; pool = 0; settledAt = Infinity; };
  const place = (b: CueBox) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    for (const p of [...blobs, ...flies]) { p.x = cx; p.y = cy; p.vx = p.vy = 0; }
    placed = true;
  };

  // ---- the looks ----
  const liquidParts = (t: number, b: CueBox, quiet: boolean, size: number, out: Part[]) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + 5, ry = b.h / 2 + 4, R = Math.max(3, Math.min(5, b.h * 0.22)) * size;
    for (const p of blobs) {
      const drift = quiet ? 0 : Math.sin(t * 0.00031 + p.ph) * 0.35 + t * 0.00009, a = p.a0 * Math.PI * 2 + drift;
      const wob = quiet ? 0 : Math.sin(t * 0.0011 + p.ph) * 1.8 + Math.sin(t * 0.0023 + p.ph * 2) * 0.9;
      const tx = cx + Math.cos(a) * (rx + wob), ty = cy + Math.sin(a) * (ry + wob * 0.5);
      if (quiet) { p.x = tx; p.y = ty; } else spring(p, tx, ty, 0.8);
      out.push(part(p.x, p.y, R * p.s, pool || 1));
    }
  };
  const liquidShade: Shade = (_x, _y, f) => Math.max(Math.max(0, 1 - Math.abs(f - 1.05) / 0.4) * 0.9, f > 1.05 ? 0.04 : 0);
  const ringTint = (b: CueBox, t: number) => (px: number, py: number, f: number): Rgb =>
    film(Math.atan2((py - b.y - b.h / 2) * 3, px - b.x - b.w / 2) / (Math.PI * 2) + t * 0.00006 + f * 0.1);

  const drawFlies = (t: number, list: readonly { x: number; y: number }[], a: number, rainbow: boolean) => {
    if (!ctx || a < 0.02) return;
    for (const [i, p] of list.entries()) {
      const cyc = ((t + i * 977) % 5200) / 5200, pulse = 0.35 + 0.65 * Math.exp(-(((cyc - 0.5) / 0.09) ** 2));
      const k = a * pulse, r = 10 + pulse * 5, [cr, cg, cb] = rainbow ? film(i / 6 + t * 0.0001) : [255, 190, 55] as const;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(${cr | 0},${cg | 0},${cb | 0},${0.9 * k})`);
      g.addColorStop(0.3, `rgba(${cr | 0},${cg | 0},${cb | 0},${0.4 * k})`);
      g.addColorStop(1, `rgba(${cr | 0},${cg | 0},${cb | 0},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(190,140,20,${0.9 * k})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2); ctx.fill();
    }
  };
  const fliesStep = (t: number, b: CueBox, quiet: boolean) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + 10, ry = b.h / 2 + 8;
    for (const f of flies) {
      const a = f.ph + (quiet ? 0 : t * 0.00035 * f.sp), n = quiet ? 0 : Math.sin(t * 0.0009 * f.sp + f.ph * 3) * 0.35;
      const tx = cx + Math.cos(a) * rx * (1 + n * 0.3), ty = cy + Math.sin(a * 1.3) * ry * (1 + n);
      if (quiet) { f.x = tx; f.y = ty; } else spring(f, tx, ty, 0.9);
    }
  };

  /** Flames rising from a top edge (x0..x1 at y), as field parts. */
  const fireStep = (t: number, dt: number, x0: number, x1: number, y: number, h: number, quiet: boolean, out: Part[]) => {
    const R = Math.max(2.6, Math.min(3.8, h * 0.18)), n = Math.max(2, Math.round((x1 - x0) / 12));
    if (quiet) {
      for (let i = 0; i < n; i++) out.push(part(x0 + (x1 - x0) * (i + 0.5) / n, y - 2, R * 0.9, 0.8, 0.3, 1.5, 0.62));
      return;
    }
    spawn += dt * 0.022 * n;
    while (spawn > 1) {
      spawn -= 1;
      const k = Math.floor(Math.random() * n), beat = 0.5 + 0.5 * Math.sin(t * 0.0016 + k * 2.1);
      if (Math.random() > 0.25 + 0.75 * beat) continue;
      sparks.push({ x: x0 + (x1 - x0) * (k + 0.5) / n + (Math.random() - 0.5) * 3, y, vx: 0, vy: -(0.009 + beat * 0.013), age: 0, s: 0.75 + beat * 0.45, ph: k * 2.1 });
    }
    for (const p of sparks) {
      p.age += dt; p.vx += Math.sin(t * 0.0022 + p.ph + p.y * 0.15) * 0.00012 * dt; p.vy -= 0.000007 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    sparks = sparks.filter((p) => p.age < SPARK_LIFE);
    for (const p of sparks) {
      const k = 1 - p.age / SPARK_LIFE, r = R * p.s * (0.35 + 0.65 * Math.sin(Math.min(1, p.age / 140) * Math.PI / 2)) * k;
      out.push(part(p.x, p.y, r, 1 - 0.5 * p.age / SPARK_LIFE, p.age / SPARK_LIFE, 1.5, 0.62));
    }
  };
  const fireShade: Shade = (_x, _y, f, fade) => Math.max(Math.max(0, 1 - Math.abs(f - 1) / 0.35) * 0.9, f > 1 ? 0.04 : 0) * fade;

  /** A thin seam along a bottom edge that leaks runny drops, as field parts. */
  const dripStep = (t: number, dt: number, x0: number, x1: number, y: number, h: number, quiet: boolean, seam: boolean, out: Part[]) => {
    const R = Math.max(1.8, Math.min(2.5, h * 0.12));
    if (!quiet && t > nextDrop && drops.filter((d) => !d.free).length < 2) {
      nextDrop = t + 250 + Math.random() * 500;
      drops.push({ x: x0 + 3 + Math.random() * Math.max(1, x1 - x0 - 6), y, age: 0, free: false, vy: 0, fall: 0, s: 0.6 + Math.random() * 0.5, sway: (Math.random() - 0.5) * 0.004, trail: [] });
    }
    for (const d of drops) {
      d.age += dt;
      if (!d.free) { d.y = y + Math.min(1, d.age / 240) ** 1.3 * 4 * d.s; if (d.age > 260) { d.free = true; d.vy = 0.08; } }
      else { d.vy += 0.0005 * dt; d.y += d.vy * dt; d.x += d.sway * dt; d.fall += d.vy * dt; }
      d.trail.unshift({ x: d.x, y: d.y }); if (d.trail.length > 14) d.trail.pop();
    }
    drops = drops.filter((d) => d.fall < DROP_FALL);
    if (seam) {
      const n = Math.max(6, Math.round((x1 - x0) / 2));
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * i / n, w = quiet ? 0 : Math.sin(i * 0.9 - t * 0.004) * 0.7;
        const pull = drops.reduce((m, d) => d.free ? m : Math.max(m, Math.exp(-((x - d.x) ** 2) / 30)), 0);
        out.push(part(x, y + w + pull * 0.8, R * (0.62 + pull * 0.25)));
      }
    }
    for (const d of drops) {
      const grow = Math.min(1, d.age / 240), fade = d.free ? Math.max(0, 1 - d.fall / DROP_FALL) : 1, r = R * (0.5 + 0.55 * grow) * d.s * (0.5 + 0.5 * fade);
      out.push(part(d.x, d.y, r, fade));
      if (d.free) for (let k = 2; k < d.trail.length; k += 2) {
        const tr = d.trail[k]!, rr = r * 0.55 * (1 - k / d.trail.length);
        if (rr > 0.25) out.push(part(tr.x, tr.y, rr, fade * (1 - k / d.trail.length)));
      } else out.push(part(d.x, (d.y + y) / 2, R * 0.45));
    }
  };

  const frame = (t: number, dt: number, b: CueBox) => {
    if (!ctx) return;
    const quiet = still();
    const parts: Part[] = [];
    const moving = t - changedAt < 120;
    switch (style) {
      case "liquid":
        pool = 1; liquidParts(t, b, quiet, 1.4, parts);
        field(ctx, parts, 1.5, b, liquidShade, ringTint(b, t));
        break;
      case "fireflies":
        fliesStep(t, b, quiet); drawFlies(t, flies, 1, false);
        break;
      case "pool": {
        // Fireflies while they travel; once they've arrived, they pool into the liquid.
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        const far = blobs.reduce((m, p) => Math.max(m, Math.hypot(p.x - cx, p.y - cy) - Math.max(b.w, b.h) / 2), 0);
        if (far < 12 && settledAt === Infinity) settledAt = t;
        const want = quiet || t - settledAt > 450 ? 1 : 0;
        pool += (want - pool) * Math.min(1, dt / (want ? 650 : 160));
        for (const p of blobs) p.k = p.k0 * (0.35 + 0.65 * pool);
        liquidParts(t, b, quiet, 1, parts);
        if (pool > 0.02) field(ctx, parts.map((q) => ({ ...q, r2: q.r2 * pool * pool })), 1.5, b, liquidShade, ringTint(b, t));
        drawFlies(t, blobs.filter((_, i) => i % 3 === 0), 1 - pool, false);
        break;
      }
      case "fire":
        fireStep(t, dt, b.x, b.x + b.w, b.y + b.h * 0.35, b.h, quiet, parts);
        field(ctx, parts, 1.5, b, fireShade, (px, _py, _f, age) => film(0.66 + age * 0.6 + Math.sin(t * 0.0003 + px * 0.02) * 0.05));
        break;
      case "drip":
        dripStep(t, dt, b.x, b.x + b.w, b.y + b.h + 1, b.h, quiet, true, parts);
        field(ctx, parts, 1, b, fireShade, (px, py) => film(t * 0.00005 + px * 0.006 + (py - b.y - b.h) * 0.03));
        break;
      case "all": {
        // One rim round the word: the liquid is the rim, flames rise from its top edge and
        // drops leak from its bottom edge, all one field, so nothing overlaps.
        const L = b.x - 5, Rr = b.x + b.w + 5, T = b.y - 3, B = b.y + b.h + 2, rad = Math.min(7, (B - T) / 2);
        const R = Math.max(1.8, Math.min(2.4, b.h * 0.11));
        const per = 2 * (Rr - L) + 2 * (B - T), n = Math.max(16, Math.round(per / 2.6));
        if (rim.length !== n) rim = Array.from({ length: n }, (_, i) => { const [x, y] = rimAt(L, Rr, T, B, rad, i / n); return { x, y, vx: 0, vy: 0, k: 0.05 + (i % 5) * 0.01 }; });
        let lag = 0;
        for (const [i, p] of rim.entries()) {
          const [tx, ty] = rimAt(L, Rr, T, B, rad, i / n), wob = quiet ? 0 : Math.sin(t * 0.002 + i * 0.7) * 0.4;
          if (quiet) { p.x = tx; p.y = ty; } else spring(p, tx, ty + wob, 0.78);
          lag = Math.max(lag, Math.hypot(tx - p.x, ty - p.y));
          parts.push(part(p.x, p.y, R * 0.7));
        }
        if (lag < 4 && !moving) {
          fireStep(t, dt, L + rad, Rr - rad, T, b.h, quiet, parts);
          dripStep(t, dt, L + rad, Rr - rad, B, b.h, quiet, false, parts);
        } else { sparks = []; for (const d of drops) d.free = true; dripStep(t, dt, L, Rr, B, b.h, true, false, parts); }
        const cx = (L + Rr) / 2, cy = (T + B) / 2;
        field(ctx, parts, 1, b, (_x, _y, f, fade) => Math.max(Math.max(0, 1 - Math.abs(f - 1) / 0.35) * 0.9, f > 1 ? 0.02 : 0) * fade,
          (px, py) => film(Math.atan2((py - cy) * 3, px - cx) / (Math.PI * 2) + t * 0.00005 + Math.max(0, T - py) * 0.02 + Math.max(0, py - B) * 0.02));
        break;
      }
    }
  };

  /** The canvas covers the cue's reach round the box (and the old box while it travels). */
  const region = (b: CueBox) => {
    let x0 = b.x - 40, y0 = b.y - 50, x1 = b.x + b.w + 40, y1 = b.y + b.h + 64;
    for (const p of [...blobs, ...flies, ...rim]) if (placed && Number.isFinite(p.x)) { x0 = Math.min(x0, p.x - 24); y0 = Math.min(y0, p.y - 24); x1 = Math.max(x1, p.x + 24); y1 = Math.max(y1, p.y + 24); }
    for (const s of sparks) { x0 = Math.min(x0, s.x - 12); y0 = Math.min(y0, s.y - 12); x1 = Math.max(x1, s.x + 12); }
    for (const d of drops) { x0 = Math.min(x0, d.x - 12); x1 = Math.max(x1, d.x + 12); y1 = Math.max(y1, d.y + 12); }
    return { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) };
  };

  const tick = (t: number) => {
    raf = 0;
    if (!ctx) return;
    const dt = Math.min(50, prev ? t - prev : 16);
    prev = t;
    alpha += ((box ? 1 : 0) - alpha) * Math.min(1, dt / (box ? 120 : 150));
    const b = box ?? last;
    if (!b || alpha < 0.02) { el.style.display = "none"; prev = 0; if (!box) reset(); return; }
    if (!placed) place(b);
    const r = region(b), dpr = Math.min(2, win.devicePixelRatio || 1);
    const W = Math.ceil(r.w * dpr), H = Math.ceil(r.h * dpr);
    if (el.width !== W || el.height !== H) { el.width = W; el.height = H; el.style.width = `${r.w}px`; el.style.height = `${r.h}px`; }
    el.style.transform = `translate(${r.x}px, ${r.y}px)`;
    el.style.display = "block";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(dpr, 0, 0, dpr, -r.x * dpr, -r.y * dpr);
    ctx.globalAlpha = alpha;
    frame(t, dt, b);
    ctx.globalAlpha = 1;
    raf = win.requestAnimationFrame(tick);
  };
  const run = () => { if (!raf && ctx) raf = win.requestAnimationFrame(tick); };

  return {
    show(next) {
      const same = (a: CueBox | null, c: CueBox | null) => !!a && !!c && Math.abs(a.x - c.x) < 1 && Math.abs(a.y - c.y) < 1 && Math.abs(a.w - c.w) < 1 && Math.abs(a.h - c.h) < 1;
      if (same(next, box) || (!next && !box)) return;
      if (next) {
        if (!same(next, last)) { changedAt = win.performance.now(); settledAt = Infinity; spawn = 0; }
        last = next;
      }
      box = next;
      run();
    },
    setStyle(s) {
      if (s === style) return;
      style = s;
      reset();
      if (box) run();
    },
    get style() { return style; },
    destroy() {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      el.remove();
    },
  };
};
