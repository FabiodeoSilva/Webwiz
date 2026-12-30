// The grab cue (extension doc, Section 5.11; ADR-024, decision 2): what a grab would take,
// drawn as one canvas in the document layer, so it scrolls with the page. Seven looks the
// owner chose between after playtesting B2 (the boxed outline was jarring; the studies
// are in the P2 record): an iridescent liquid round the word, fireflies, glints, fireflies that
// pool into the liquid, iridescent fire, a leaking drip, and all three iridescent ones on
// one shared rim. It draws only while there is a target (and for its short fade after);
// otherwise no frame runs. With reduced motion every look holds still. Nothing is read
// from the page: the box comes in, pixels go out, never over the word itself.

export type CueBox = { x: number; y: number; w: number; h: number };
export const CUE_STYLES = ["liquid", "all", "fireflies", "glints", "pool", "fire", "drip"] as const;
export type CueStyle = typeof CUE_STYLES[number];

type Rgb = readonly [number, number, number];
/** Thin-film colours: rose, violet, sky, mint, gold. */
const FILM: readonly Rgb[] = [[255, 110, 180], [150, 120, 255], [80, 180, 255], [80, 220, 160], [255, 190, 60]];
/** One colour, written in place: the field reads it at once, for each of thousands of pixels a frame. */
const filmOut: [number, number, number] = [0, 0, 0];
/** Exported for its test only (not from the package). */
export const film = (h: number): Rgb => {
  // ((h % 1) + 1) % 1, without the two float remainders (each a call out of compiled code,
  // per pixel): h % 1 is exactly h − trunc(h), and for y ≥ 0, y % 1 is exactly y − floor(y).
  const y = h - Math.trunc(h) + 1, s = (y - Math.floor(y)) * FILM.length, fl = Math.floor(s);
  const i = fl % FILM.length, j = (i + 1) % FILM.length, u = s - fl;
  const a = FILM[i]!, b = FILM[j]!;
  filmOut[0] = a[0] + (b[0] - a[0]) * u; filmOut[1] = a[1] + (b[1] - a[1]) * u; filmOut[2] = a[2] + (b[2] - a[2]) * u;
  return filmOut;
};

/** One drop of the field: where, how big (r²), how faded, its age (0–1), its stretch. */
type Part = { x: number; y: number; r2: number; fade: number; age: number; sx: number; sy: number };
const part = (x: number, y: number, r: number, fade = 1, age = 0, sx = 1, sy = 1): Part => ({ x, y, r2: r * r, fade, age, sx, sy });
/** Alpha at a pixel (colour via `tint`); `slope` is the field's steepness there, when asked for (`normal`). */
type Shade = (px: number, py: number, f: number, fade: number, age: number, slope: number) => number;
/** The colour at a pixel; `nx`, `ny` is the field's slope there (the surface's normal), when asked for. */
type Tint = (px: number, py: number, f: number, age: number, nx: number, ny: number) => Rgb;
/**
 * How a field is drawn. `cut`: each part's reach ends where its value falls to this, and with
 * `smooth` its value goes to nothing there rather than stopping (no step where reaches end), so a
 * fine grid stays cheap. `normal`: also sum the slope, for colour that follows the surface.
 */
type FieldOpts = { cut?: number; smooth?: boolean; normal?: boolean };
/** What a field covered when last drawn (document px), so the canvas can keep all of it. */
export type Extent = { x0: number; y0: number; x1: number; y1: number };

/**
 * Draws a metaball field. Each part adds itself only to the pixels it can reach, so the
 * cost follows the parts, not the area (a few hundred µs a frame for a word).
 */
const createField = (doc: Document) => {
  const cv = doc.createElement("canvas");
  const cx = cv.getContext("2d");
  let F = new Float32Array(0), FD = F, FA = F, GX = F, GY = F;
  let img: ImageData | null = null; // kept between frames of the same size, cleared each frame
  return (ctx: CanvasRenderingContext2D, parts: readonly Part[], scale: number, box: CueBox, shade: Shade, tint: Tint, o: FieldOpts = {}): Extent | null => {
    if (!cx || parts.length === 0) return null;
    const cut = o.cut ?? 0.03, smooth = o.smooth === true, normal = o.normal === true;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, rmax = 0, sum = 0;
    for (const q of parts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); rmax = Math.max(rmax, q.r2); sum += q.r2; }
    // Room for the whole surface: one part's own reach, and (for many parts close together, as
    // round a single letter) where all of them together still reach the surface (f = 0.6).
    const m = Math.min(Math.sqrt(rmax / cut), Math.max(Math.sqrt(rmax) * 3, Math.sqrt(sum / 0.6) * 0.5 + Math.sqrt(rmax)));
    x0 -= m; y0 -= m; x1 += m; y1 += m;
    // A huge area is drawn coarser, so the cost stays bounded.
    scale = Math.max(scale, Math.sqrt((x1 - x0) * (y1 - y0) / 240_000));
    const gw = Math.ceil((x1 - x0) / scale), gh = Math.ceil((y1 - y0) / scale), n = gw * gh;
    if (gw <= 0 || gh <= 0 || n > 250_000) return null;
    if (F.length < n) { F = new Float32Array(n * 2); FD = new Float32Array(n * 2); FA = new Float32Array(n * 2); GX = new Float32Array(n * 2); GY = new Float32Array(n * 2); }
    F.fill(0, 0, n); FD.fill(0, 0, n); FA.fill(0, 0, n);
    for (const q of parts) {
      const reach = Math.sqrt(q.r2 / cut), ax = reach / q.sx / scale, ay = reach / q.sy / scale;
      if (smooth) {
        // A smooth fall-off to nothing at the reach (v − cut, never below 0): no step where it ends.
        const qx = (q.x - x0) / scale, qy = (q.y - y0) / scale, r2 = q.r2, fade = q.fade, age = q.age;
        const gx0 = Math.max(0, Math.floor(qx - ax)), gx1 = Math.min(gw - 1, Math.ceil(qx + ax));
        const gy0 = Math.max(0, Math.floor(qy - ay)), gy1 = Math.min(gh - 1, Math.ceil(qy + ay));
        for (let gy = gy0; gy <= gy1; gy++) {
          const dy = (gy - qy) * scale * q.sy, dy2 = dy * dy + 0.5, row = gy * gw;
          for (let gx = gx0; gx <= gx1; gx++) {
            const dx = (gx - qx) * scale * q.sx, v = r2 / (dx * dx + dy2) - cut;
            if (v <= 0) continue;
            const k = row + gx;
            F[k]! += v; FD[k]! += v * fade; FA[k]! += v * age;
          }
        }
        continue;
      }
      const qx = (q.x - x0) / scale, qy = (q.y - y0) / scale;
      const gx0 = Math.max(0, Math.floor(qx - ax)), gx1 = Math.min(gw - 1, Math.ceil(qx + ax));
      const gy0 = Math.max(0, Math.floor(qy - ay)), gy1 = Math.min(gh - 1, Math.ceil(qy + ay));
      const r2 = q.r2, sx = scale * q.sx, fade = q.fade, age = q.age;
      // Most parts are unfaded and new: v × 1 is v and v × 0 adds nothing, so their inner
      // loop skips the multiplies and the age sum (the cue's cost is mostly this loop).
      const plain = fade === 1 && age === 0;
      for (let gy = gy0; gy <= gy1; gy++) {
        const dy = (gy - qy) * scale * q.sy, dy2 = dy * dy + 0.5, row = gy * gw;
        if (plain) {
          for (let gx = gx0; gx <= gx1; gx++) {
            const dx = (gx - qx) * sx, v = r2 / (dx * dx + dy2), k = row + gx;
            F[k]! += v; FD[k]! += v;
          }
        } else {
          for (let gx = gx0; gx <= gx1; gx++) {
            const dx = (gx - qx) * sx, v = r2 / (dx * dx + dy2), k = row + gx;
            F[k]! += v; FD[k]! += v * fade; FA[k]! += v * age;
          }
        }
      }
    }
    if (normal) {
      // The surface's outward normal, −∇f, by central differences of the summed field (per px).
      const h = 0.5 / scale;
      for (let gy = 1; gy < gh - 1; gy++) for (let gx = 1, k = gy * gw + 1; gx < gw - 1; gx++, k++) {
        if (F[k]! < 0.6) continue;
        GX[k] = (F[k - 1]! - F[k + 1]!) * h; GY[k] = (F[k - gw]! - F[k + gw]!) * h;
      }
    }
    if (cv.width !== gw || cv.height !== gh) { cv.width = gw; cv.height = gh; }
    if (!img || img.width !== gw || img.height !== gh) img = cx.createImageData(gw, gh);
    else img.data.fill(0);
    const d = img.data;
    const wx0 = box.x - 1, wx1 = box.x + box.w + 1, wy0 = box.y, wy1 = box.y + box.h;
    for (let gy = 0; gy < gh; gy++) {
      const py = y0 + gy * scale, row = gy * gw, wordRow = py > wy0 && py < wy1;
      for (let gx = 0; gx < gw; gx++) {
        const k = row + gx, f = F[k]!;
        if (f < 0.6) continue;
        const px = x0 + gx * scale, fade = FD[k]! / f, age = FA[k]! / f;
        let a = shade(px, py, f, fade, age, normal ? Math.hypot(GX[k]!, GY[k]!) : 0);
        // Never over the word itself: it has to stay readable.
        if (wordRow && px > wx0 && px < wx1) a = Math.min(a, 0.03);
        if (a < 0.01) continue;
        const c = tint(px, py, f, age, normal ? GX[k]! : 0, normal ? GY[k]! : 0), j = k * 4;
        d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = a * 255;
      }
    }
    cx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cv, x0, y0, gw * scale, gh * scale);
    return { x0, y0, x1: x0 + gw * scale, y1: y0 + gh * scale };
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
/**
 * Under load the cue holds still, as with reduced motion, and redraws only when its target
 * or look changes, and every few frames between (the still looks still settle a little:
 * a fade, a last drop). It is decoration, and moving it costs a few ms a frame; on a slow
 * machine those ms are the game's and the scan's (Section 9's per-frame scan budget).
 * Loaded: frames over 25 ms apart, smoothed (under 40 fps); no longer loaded under 20 ms,
 * so a page near the line doesn't flicker between the two.
 */
const LOADED_GAP_MS = 25, UNLOADED_GAP_MS = 20, LOADED_REDRAW_FRAMES = 6;

export type Cue = {
  /** Shows the cue on this box (document px), or lets it go. */
  show(box: CueBox | null): void;
  setStyle(style: CueStyle): void;
  /** The game's time rate (playtest builds: the lab's slow motion; 0 stops the cue's motion). */
  setRate(rate: number): void;
  /** Moves a stopped cue on by `ms` (the lab's one step). */
  step(ms: number): void;
  readonly style: CueStyle;
  destroy(): void;
};

const lerpBox = (a: CueBox, b: CueBox, e: number): CueBox => ({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e });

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
  let style: CueStyle = opts.style ?? "liquid";
  let box: CueBox | null = null, last: CueBox | null = null, changedAt = 0;
  let raf = 0, prev = 0, alpha = 0;
  /** The page's frame gap, smoothed; whether it is loaded; frames since the last draw; a change to draw. */
  let seen = 0, gap = 1000 / 60, loaded = false, sinceDraw = 0, changed = true;

  // ---- state shared by the looks ----
  type Blob = Spring & { ph: number; s: number; a0: number; k0: number };
  const SIZES = [1.25, 0.8, 1.05, 0.7, 1.35, 0.9, 1.1, 0.75, 1.0], JITTER = [0, .25, -.2, .35, -.1, .2, -.3, .15, 0];
  let blobs: Blob[] = [];
  /** As many droplets as the rim needs, so a big target's ring stays closed. */
  const ensureBlobs = (n: number, cx: number, cy: number) => {
    if (blobs.length === n) return;
    const old = blobs;
    blobs = Array.from({ length: n }, (_, i) => {
      const was = old[Math.floor(i * old.length / n)];
      return { x: was?.x ?? cx, y: was?.y ?? cy, vx: 0, vy: 0, k: was?.k ?? 0, ph: i * 2.3, s: SIZES[i % 9]!, a0: (i + JITTER[i % 9]!) / n, k0: 0.03 + ((i * 7) % 5) * 0.011 };
    });
  };
  type Fly = Spring & { ph: number; sp: number };
  let flies: Fly[] = [];
  const ensureFlies = (n: number, cx: number, cy: number) => {
    while (flies.length < n) { const i = flies.length; flies.push({ x: cx, y: cy, vx: 0, vy: 0, k: 0.018 + (i % 3) * 0.008, ph: i * 2.39, sp: 0.6 + (i % 3) * 0.25 }); }
    if (flies.length > n) flies = flies.slice(0, n);
  };
  let rim: Spring[] = [];
  let sparks: Spark[] = [], drops: Drop[] = [];
  let spawn = 0, nextDrop = 0, pool = 0, settledAt = Infinity, placed = false;

  /**
   * The liquid's flight to a new target (v2, owner 2026-12-30: "too jarring how the bubbles jump
   * ... there's no elegance"): from the box it was on, over `dur` ms, eased in and out.
   */
  let flight: { from: CueBox; to: CueBox; start: number; dur: number; arc: number } | null = null, flightSide = 1;
  /** Where the field was last drawn, so the canvas keeps all of it (a letter's liquid reaches past its box). */
  let extent: Extent | null = null;
  const reset = () => { trails.clear(); placed = false; rim = []; sparks = []; drops = []; blobs = []; flies = []; pool = 0; settledAt = Infinity; flight = null; extent = null; };
  const place = (b: CueBox) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    for (const p of [...blobs, ...flies]) { p.x = cx; p.y = cy; p.vx = p.vy = 0; }
    placed = true;
  };

  /**
   * How big the cue is drawn, from the target's smaller side: 1 for a line of body text,
   * growing slowly (as a square root) to 3.2 for a photo or a box, so a big target gets a
   * proportionate aura, flames and drops rather than a hairline.
   */
  const sizeOf = (b: CueBox) => Math.max(1, Math.min(3.2, Math.sqrt(Math.min(b.w, b.h) / 18)));
  /** The rounded rectangle round the target, `pad` px out. */
  const ring = (b: CueBox, pad: number, sz: number) => {
    const L = b.x - pad, R = b.x + b.w + pad, T = b.y - pad * 0.8, B = b.y + b.h + pad * 0.7;
    return { L, R, T, B, rad: Math.min(7 * sz, (B - T) / 2, (R - L) / 2), per: 2 * (R - L) + 2 * (B - T) };
  };

  // ---- the looks ----
  const liquidParts = (t: number, b: CueBox, quiet: boolean, size: number, out: Part[]) => {
    const sz = sizeOf(b), R = 3.9 * sz * size, g = ring(b, 4 + 2 * sz, sz), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    ensureBlobs(Math.max(18, Math.min(120, Math.round(g.per / (R * 1.25)))), cx, cy);
    if (flight && !quiet && flyParts(t, R, out)) return;
    for (const p of blobs) {
      const drift = quiet ? 0 : (Math.sin(t * 0.00031 + p.ph) * 0.35 + t * 0.00009) / (Math.PI * 2);
      const wob = quiet ? 0 : (Math.sin(t * 0.0011 + p.ph) * 1.8 + Math.sin(t * 0.0023 + p.ph * 2) * 0.9) * sz;
      const [rx, ry] = rimAt(g.L, g.R, g.T, g.B, g.rad, (((p.a0 + drift) % 1) + 1) % 1);
      const dx = rx - cx, dy = ry - cy, d = Math.hypot(dx, dy) || 1;
      const tx = rx + dx / d * wob, ty = ry + dy / d * wob * 0.6;
      if (quiet) { p.x = tx; p.y = ty; } else spring(p, tx, ty, 0.8);
      out.push(part(p.x, p.y, R * p.s, pool || 1));
    }
  };
  const smooth5 = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
  /**
   * The liquid in flight: each droplet goes from its place round the old box to the same place
   * round the new one, the side facing the way first (a stagger), so it pours rather than jumps.
   * On the way the droplets gather into a stream about the moving middle, swing out to one side on
   * a gentle arc and swell (so they hold together as one stream), then open round the target.
   * False once the flight is over.
   */
  const flyParts = (t: number, R: number, out: Part[]): boolean => {
    const fl = flight!, s = (t - fl.start) / fl.dur;
    if (s >= 1) { flight = null; return false; }
    const a = fl.from, b = fl.to, sa = sizeOf(a), sb = sizeOf(b);
    const ga = ring(a, 4 + 2 * sa, sa), gb = ring(b, 4 + 2 * sb, sb);
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
    const D = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / D, uy = (by - ay) / D;
    const ext = Math.max(1, Math.abs(ux) * (ga.R - ga.L) / 2 + Math.abs(uy) * (ga.B - ga.T) / 2);
    const Ra = 3.9 * sa * 1.4, stg = Math.min(0.17, 30 / D);
    for (const p of blobs) {
      const u = (((p.a0 + (Math.sin(t * 0.00031 + p.ph) * 0.35 + t * 0.00009) / (Math.PI * 2)) % 1) + 1) % 1;
      const [x0, y0] = rimAt(ga.L, ga.R, ga.T, ga.B, ga.rad, u), [x1, y1] = rimAt(gb.L, gb.R, gb.T, gb.B, gb.rad, u);
      // The leading side leaves first, the trailing side last; on a far flight they stay close
      // (the stagger shrinks with the way), so the liquid flies as one drop with a short tail.
      const lead = Math.max(-1, Math.min(1, ((x0 - ax) * ux + (y0 - ay) * uy) / ext));
      const e = smooth5((s - (1 - lead) * stg) / (1 - 2 * stg)), lift = Math.sin(Math.PI * e);
      const mx = ax + (bx - ax) * e, my = ay + (by - ay) * e;
      let x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e;
      const gather = 1 - 0.85 * lift; // into a stream about the moving middle
      x = mx + (x - mx) * gather - uy * fl.arc * lift; y = my + (y - my) * gather + ux * fl.arc * lift;
      // Eased toward the path with no stored speed, so it lands at rest (a carried speed overshot the target).
      p.x += (x - p.x) * 0.6; p.y += (y - p.y) * 0.6; p.vx = p.vy = 0;
      const r = (Ra + (R - Ra) * e) * (1 + 0.55 * lift);
      out.push(part(p.x, p.y, r * p.s, pool || 1));
    }
    return true;
  };
  const liquidShade: Shade = (_x, _y, f) => Math.max(Math.max(0, 1 - Math.abs(f - 1.05) / 0.4) * 0.9, f > 1.05 ? 0.04 : 0);
  /** The studies' film: a bright thin skin, barely tinted inside (never over the word). */
  /**
   * How far inside the surface a pixel is, in px: the field over its slope. Only near the surface
   * (f under 3): at a droplet's middle the field flattens again and the ratio means nothing.
   */
  const depth = (f: number, slope: number) => f > 3 ? Infinity : (f - 1) / Math.max(slope, 1e-4);
  /**
   * The skin is a fixed width in pixels, a little wider on a big target, so its edge is as crisp
   * as a word's rather than a wide soft band (v2: "the edges of the bubble is like very blurry").
   */
  const liquidV2Shade = (b: CueBox, sz: number): Shade => {
    // Inside the rim (the droplets' path) is the liquid's inside: no skin there, even where
    // the ring is thin, or its inner edge shows round the words.
    const half = 1.4 + 0.6 * sz, g = ring(b, 4 + 2 * sz, sz), L = g.L + 2, R = g.R - 2, T = g.T + 2, B = g.B - 2;
    return (x, y, f, _fade, _age, slope) => {
      if (x > L && x < R && y > T && y < B) return 0.05;
      const dist = depth(f, slope), skin = Math.max(0, 1 - Math.abs(dist + 0.5) / half);
      return Math.max(skin * skin * (3 - 2 * skin) * 0.95, dist > 0 ? 0.05 : 0);
    };
  };
  const ringTint = (b: CueBox, t: number) => (px: number, py: number, f: number): Rgb =>
    film(Math.atan2((py - b.y - b.h / 2) * 3, px - b.x - b.w / 2) / (Math.PI * 2) + t * 0.00006 + f * 0.1);

  const drawFlies = (t: number, list: readonly { x: number; y: number }[], a: number, sz: number) => {
    if (!ctx || a < 0.02) return;
    const grow = Math.sqrt(sz);
    for (const [i, p] of list.entries()) {
      const cyc = ((t + i * 977) % 5200) / 5200, pulse = 0.35 + 0.65 * Math.exp(-(((cyc - 0.5) / 0.09) ** 2));
      const k = a * pulse, r = (10 + pulse * 5) * grow;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(255,190,55,${0.9 * k})`);
      g.addColorStop(0.3, `rgba(255,190,55,${0.4 * k})`);
      g.addColorStop(1, "rgba(255,190,55,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(190,140,20,${0.9 * k})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * grow, 0, Math.PI * 2); ctx.fill();
    }
  };
  /**
   * Glints (owner, 2026-12-30: "specks of light ... more magical than just fireflies ... not just
   * perfect little circles ... more abstract"): each a crystal of light, four uneven rays with
   * concave sides and a smaller cross at 45°, solid enough to read on a white page, in the film's
   * colours. Each turns slowly, flares now and then, and leaves a short trail of tiny diamonds.
   * Plain paths, no gradients and no field, so it costs less than the fireflies.
   */
  const trails = new Map<Fly, { x: number; y: number }[]>();
  const star = (x: number, y: number, a: number, lx: number, ly: number) => {
    if (!ctx) return;
    const c = Math.cos(a), s = Math.sin(a), w = Math.min(lx, ly) * 0.14;
    const P = (u: number, v: number): [number, number] => [x + u * c - v * s, y + u * s + v * c];
    ctx.beginPath();
    ctx.moveTo(...P(lx, 0));
    ctx.quadraticCurveTo(...P(w, w), ...P(0, ly));
    ctx.quadraticCurveTo(...P(-w, w), ...P(-lx * 0.8, 0));
    ctx.quadraticCurveTo(...P(-w, -w), ...P(0, -ly * 0.9));
    ctx.quadraticCurveTo(...P(w, -w), ...P(lx, 0));
    ctx.fill();
  };
  const drawGlints = (t: number, b: CueBox, list: readonly Fly[], sz: number, quiet: boolean) => {
    if (!ctx) return;
    const grow = Math.sqrt(sz), A0 = ctx.globalAlpha; // the cue's own fade in and out
    for (const [i, p] of list.entries()) {
      // Solid as they are, they dim while they cross the words, so the text stays readable.
      const A = A0 * (p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h ? 0.3 : 1);
      let tr = trails.get(p);
      if (!tr) { tr = []; trails.set(p, tr); }
      if (!quiet) { tr.unshift({ x: p.x, y: p.y }); if (tr.length > 7) tr.pop(); } else tr.length = 0;
      const cyc = ((t * (0.8 + (i % 4) * 0.13) + i * 1361) % 4300) / 4300, flare = quiet ? 0.3 : Math.exp(-(((cyc - 0.5) / 0.07) ** 2));
      const [cr, cg, cb] = film(i * 0.137 + t * 0.00008), col = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
      ctx.fillStyle = col;
      // The trail: diamonds that shrink and fade behind it.
      for (let k = 2; k < tr.length; k += 2) {
        const q = tr[k]!, f = 1 - k / tr.length;
        ctx.globalAlpha = A * 0.55 * f;
        star(q.x, q.y, Math.PI / 4, 1.6 * grow * f + 0.4, 1.6 * grow * f + 0.4);
      }
      const base = (4.2 + (i % 3) * 1.4) * grow, rot = p.ph + (quiet ? 0 : t * 0.0004 * (i % 2 ? 1 : -1));
      const long = base * (1 + 1.4 * flare), short = base * (0.62 + 0.5 * flare);
      // A faint bigger star behind it: its glow.
      ctx.globalAlpha = A * (0.14 + 0.16 * flare);
      star(p.x, p.y, rot, long * 1.9, short * 1.9);
      ctx.globalAlpha = A * (0.82 + 0.18 * flare);
      star(p.x, p.y, rot, long, short);
      ctx.globalAlpha = A * (0.5 + 0.4 * flare);
      star(p.x, p.y, rot + Math.PI / 4, short * 0.75, short * 0.75);
      // A white heart when it flares, ringed in its colour so it still reads on white.
      if (flare > 0.25) { ctx.globalAlpha = A * flare; ctx.fillStyle = "#fff"; star(p.x, p.y, rot, base * 0.45, base * 0.3); }
    }
    ctx.globalAlpha = A0;
  };
  const fliesStep = (t: number, b: CueBox, quiet: boolean, more = 1) => {
    const sz = sizeOf(b), cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + 10 * sz, ry = b.h / 2 + 8 * sz;
    ensureFlies(Math.round(more * Math.max(6, Math.min(16, Math.round((b.w + b.h) / 45)))), cx, cy);
    for (const f of flies) {
      const a = f.ph + (quiet ? 0 : t * 0.00035 * f.sp), n = quiet ? 0 : Math.sin(t * 0.0009 * f.sp + f.ph * 3) * 0.35;
      const tx = cx + Math.cos(a) * rx * (1 + n * 0.3), ty = cy + Math.sin(a * 1.3) * ry * (1 + n);
      if (quiet) { f.x = tx; f.y = ty; } else spring(f, tx, ty, 0.9);
    }
  };

  /** Flames rising from a top edge (x0..x1 at y), as field parts; tongues and their size grow with `sz`. */
  const fireStep = (t: number, dt: number, x0: number, x1: number, y: number, sz: number, quiet: boolean, out: Part[]) => {
    const R = 3.1 * sz, gap = 12 * sz, n = Math.max(2, Math.round((x1 - x0) / gap)), lift = Math.sqrt(sz);
    if (quiet) {
      for (let i = 0; i < n; i++) out.push(part(x0 + (x1 - x0) * (i + 0.5) / n, y - 2 * sz, R * 0.9, 0.8, 0.3, 1.5, 0.62));
      return;
    }
    spawn += dt * 0.022 * n * lift;
    while (spawn > 1) {
      spawn -= 1;
      const k = Math.floor(Math.random() * n), beat = 0.5 + 0.5 * Math.sin(t * 0.0016 + k * 2.1);
      if (Math.random() > 0.25 + 0.75 * beat) continue;
      sparks.push({ x: x0 + (x1 - x0) * (k + 0.5) / n + (Math.random() - 0.5) * 3 * sz, y, vx: 0, vy: -(0.009 + beat * 0.013) * lift, age: 0, s: 0.75 + beat * 0.45, ph: k * 2.1 });
    }
    for (const p of sparks) {
      // The sway settles (damped), so a tongue flickers about its place rather than drifting off the word.
      p.age += dt; p.vx = p.vx * Math.exp(-dt / 160) + Math.sin(t * 0.0022 + p.ph + p.y * 0.15 / sz) * 0.00012 * lift * dt; p.vy -= 0.000007 * lift * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    sparks = sparks.filter((p) => p.age < SPARK_LIFE);
    for (const p of sparks) {
      const k = 1 - p.age / SPARK_LIFE, r = R * p.s * (0.35 + 0.65 * Math.sin(Math.min(1, p.age / 140) * Math.PI / 2)) * k;
      out.push(part(p.x, p.y, r, 1 - 0.5 * p.age / SPARK_LIFE, p.age / SPARK_LIFE, 1.5, 0.62));
    }
  };
  /** Flames alone: a translucent body inside the iridescent edge, so big tongues read as flames, not loops. */
  const flameShade: Shade = (_x, _y, f, fade) => Math.max(Math.max(0, 1 - Math.abs(f - 1) / 0.35) * 0.85, f > 1 ? Math.min(0.32, 0.1 + (f - 1) * 0.12) : 0) * fade;
  /** Drops: solid, like a liquid, with the bright film at the edge. */
  const dropShade: Shade = (_x, _y, f, fade) => Math.max(Math.max(0, 1 - Math.abs(f - 1) / 0.4) * 0.95, f > 1 ? 0.45 : 0) * fade;

  /**
   * A seam along a bottom edge that leaks runny drops, as field parts. On a big target the
   * drops are bigger, fall further and are fewer for their width, so it reads as one leak
   * rather than a row of pinpricks.
   */
  const dripStep = (t: number, dt: number, x0: number, x1: number, y: number, sz: number, quiet: boolean, seam: boolean, out: Part[]) => {
    const R = 2.2 * sz, fallMax = DROP_FALL * sz, hang = Math.max(1, Math.min(3, Math.round((x1 - x0) / (110 * sz))));
    if (!quiet && t > nextDrop && drops.filter((d) => !d.free).length < hang) {
      nextDrop = t + (250 + Math.random() * 500) * Math.sqrt(sz);
      const margin = Math.min((x1 - x0) / 2, 8 * sz);
      drops.push({ x: x0 + margin + Math.random() * Math.max(1, x1 - x0 - 2 * margin), y, age: 0, free: false, vy: 0, fall: 0, s: 0.7 + Math.random() * 0.45, sway: (Math.random() - 0.5) * 0.004, trail: [] });
    }
    const bead = 240 * Math.sqrt(sz);
    for (const d of drops) {
      d.age += dt;
      if (!d.free) { d.y = y + Math.min(1, d.age / bead) ** 1.3 * 4 * d.s * sz; if (d.age > bead + 20) { d.free = true; d.vy = 0.08 * Math.sqrt(sz); } }
      else { d.vy += 0.0005 * dt; d.y += d.vy * dt; d.x += d.sway * dt; d.fall += d.vy * dt; }
      d.trail.unshift({ x: d.x, y: d.y }); if (d.trail.length > 14) d.trail.pop();
    }
    drops = drops.filter((d) => d.fall < fallMax);
    if (seam) {
      const n = Math.max(6, Math.round((x1 - x0) / (2 * sz)));
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * i / n, w = quiet ? 0 : Math.sin(i * 0.9 - t * 0.004) * 0.7 * sz;
        const pull = drops.reduce((m, d) => d.free ? m : Math.max(m, Math.exp(-((x - d.x) ** 2) / (30 * sz * sz))), 0);
        out.push(part(x, y + w + pull * 0.8 * sz, R * (0.7 + pull * 0.35)));
      }
    }
    for (const d of drops) {
      const grow = Math.min(1, d.age / bead), fade = d.free ? Math.min(1, Math.max(0, 1 - d.fall / fallMax) * 2.2) : 1, r = R * (0.6 + 0.6 * grow) * d.s * (0.6 + 0.4 * fade);
      out.push(part(d.x, d.y, r, fade));
      if (d.free) for (let k = 2; k < d.trail.length; k += 2) {
        const tr = d.trail[k]!, rr = r * 0.55 * (1 - k / d.trail.length);
        if (rr > 0.25) out.push(part(tr.x, tr.y, rr, fade * (1 - k / d.trail.length)));
      } else out.push(part(d.x, (d.y + y) / 2, R * 0.45));
    }
  };

  const frame = (t: number, dt: number, b: CueBox) => {
    if (!ctx) return;
    // Under load the cue still moves, drawn every few frames (tick): held still, fire and drip
    // showed nothing at all (owner, 2026-12-27: "the fire ... does not work", "the drip is not dripping").
    const quiet = still();
    const parts: Part[] = [];
    const moving = t - changedAt < 120;
    const sz = sizeOf(b), grid = Math.max(1, Math.min(2.6, sz * 0.85));
    switch (style) {
      case "liquid":
        pool = 1;
        for (const p of blobs) p.k = p.k0;
        liquidParts(t, b, quiet, 1.4, parts);
        // v2: a fine grid at every size (a big target's edge was blurry, drawn from 4 px cells),
        // each droplet fading smoothly to nothing at its reach so that stays cheap; the colour
        // follows the surface, so each droplet swirls with the film's colours (as in the studies).
        {
          const inner = ringTint(b, t);
          extent = field(ctx, parts, Math.min(2.4, 0.9 + 0.45 * sz), b, liquidV2Shade(b, sz),
            // At the skin the colour turns with the surface; deeper in, the calm ring colour
            // (the normal turns fast near a droplet's middle, which showed as specks).
            (px, py, f, age, nx, ny) => { const sl = Math.hypot(nx, ny); return depth(f, sl) > 3 * sz ? inner(px, py, f) : film(Math.atan2(ny, nx) / (Math.PI * 2) + t * 0.00006 + f * 0.18); },
            { cut: 0.03, smooth: true, normal: true });
        }
        break;
      case "fireflies":
        fliesStep(t, b, quiet); drawFlies(t, flies, 1, sz);
        break;
      case "glints": {
        fliesStep(t, b, quiet, 1.6);
        drawGlints(t, b, flies, sz, quiet);
        break;
      }
      case "pool": {
        // Fireflies while they travel; once they've arrived, they pool into the liquid.
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        const far = blobs.reduce((m, p) => Math.max(m, Math.hypot(p.x - cx, p.y - cy) - Math.hypot(b.w, b.h) / 2 - 8 * sz), 0);
        if (blobs.length && far < 12 * sz && settledAt === Infinity) settledAt = t;
        const want = quiet || t - settledAt > 450 ? 1 : 0;
        pool += (want - pool) * Math.min(1, dt / (want ? 650 : 160));
        for (const p of blobs) p.k = p.k0 * (0.35 + 0.65 * pool);
        liquidParts(t, b, quiet, 1, parts);
        if (pool > 0.02) field(ctx, parts.map((q) => ({ ...q, r2: q.r2 * pool * pool })), 1.5 * grid, b, liquidShade, ringTint(b, t));
        drawFlies(t, blobs.filter((_, i) => i % 3 === 0), 1 - pool, sz);
        break;
      }
      case "fire":
        fireStep(t, dt, b.x, b.x + b.w, b.y + Math.min(b.h * 0.35, 8 * sz), sz, quiet, parts);
        field(ctx, parts, 1.5 * grid, b, flameShade, (px, _py, _f, age) => film(0.66 + age * 0.6 + Math.sin(t * 0.0003 + px * 0.02 / sz) * 0.05));
        break;
      case "drip":
        dripStep(t, dt, b.x, b.x + b.w, b.y + b.h + 1, sz, quiet, true, parts);
        field(ctx, parts, grid, b, dropShade, (px, py) => film(t * 0.00005 + px * 0.006 / sz + (py - b.y - b.h) * 0.03 / sz));
        break;
      case "all": {
        // One rim round the target, as thick as the liquid's: the liquid is the rim, flames
        // rise from its top edge and drops leak from its bottom edge, all one field, so
        // nothing overlaps. Everything is sized from the target.
        const g = ring(b, 4 + 2 * sz, sz), R = 3.4 * sz;
        const n = Math.max(16, Math.round(g.per / (R * 0.8)));
        if (rim.length !== n) rim = Array.from({ length: n }, (_, i) => { const [x, y] = rimAt(g.L, g.R, g.T, g.B, g.rad, i / n); return { x, y, vx: 0, vy: 0, k: 0.05 + (i % 5) * 0.01 }; });
        let lag = 0;
        for (const [i, p] of rim.entries()) {
          const [tx, ty] = rimAt(g.L, g.R, g.T, g.B, g.rad, i / n), wob = quiet ? 0 : Math.sin(t * 0.002 + i * 0.7) * 0.5 * sz;
          if (quiet) { p.x = tx; p.y = ty; } else spring(p, tx, ty + wob, 0.78);
          lag = Math.max(lag, Math.hypot(tx - p.x, ty - p.y));
          parts.push(part(p.x, p.y, R * (0.85 + 0.15 * Math.sin(i * 1.7 + t * 0.0012))));
        }
        if (lag < 4 * sz && !moving) {
          fireStep(t, dt, g.L + g.rad, g.R - g.rad, g.T, sz * 0.85, quiet, parts);
          dripStep(t, dt, g.L + g.rad, g.R - g.rad, g.B, sz * 0.9, quiet, false, parts);
        } else { sparks = []; for (const d of drops) d.free = true; dripStep(t, dt, g.L, g.R, g.B, sz, true, false, parts); }
        const cx = (g.L + g.R) / 2, cy = (g.T + g.B) / 2;
        field(ctx, parts, grid, b, (_x, _y, f, fade) => Math.max(Math.max(0, 1 - Math.abs(f - 1.05) / 0.45) * 0.92, f > 1.05 ? 0.05 : 0) * fade,
          (px, py, f) => film(Math.atan2((py - cy) * 3, px - cx) / (Math.PI * 2) + t * 0.00005 + f * 0.08 + Math.max(0, g.T - py) * 0.02 / sz + Math.max(0, py - g.B) * 0.02 / sz));
        break;
      }
    }
  };

  /** The canvas covers the cue's reach round the box (and the old box while it travels). */
  const region = (b: CueBox) => {
    const sz = sizeOf(b), m = 24 * sz;
    let x0 = b.x - 40 * sz, y0 = b.y - 50 * sz, x1 = b.x + b.w + 40 * sz, y1 = b.y + b.h + 64 * sz;
    for (const p of [...blobs, ...flies, ...rim]) if (placed && Number.isFinite(p.x)) { x0 = Math.min(x0, p.x - m); y0 = Math.min(y0, p.y - m); x1 = Math.max(x1, p.x + m); y1 = Math.max(y1, p.y + m); }
    for (const s of sparks) { x0 = Math.min(x0, s.x - m / 2); y0 = Math.min(y0, s.y - m / 2); x1 = Math.max(x1, s.x + m / 2); }
    for (const d of drops) { x0 = Math.min(x0, d.x - m / 2); x1 = Math.max(x1, d.x + m / 2); y1 = Math.max(y1, d.y + m / 2); }
    // All of the last frame's field, a little more (it moves), and both ends of a flight.
    if (extent) { x0 = Math.min(x0, extent.x0 - 8); y0 = Math.min(y0, extent.y0 - 8); x1 = Math.max(x1, extent.x1 + 8); y1 = Math.max(y1, extent.y1 + 8); }
    if (flight) for (const q of [flight.from, flight.to]) { x0 = Math.min(x0, q.x - 40 * sz); y0 = Math.min(y0, q.y - 50 * sz); x1 = Math.max(x1, q.x + q.w + 40 * sz); y1 = Math.max(y1, q.y + q.h + 64 * sz); }
    return { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) };
  };

  /** The cue's clock is the page's less the time the game didn't live (the lab's slow motion and
   *  Stop), plus its single steps: at the game's own rate it is the page's clock exactly. */
  let rate = 1, lostMs = 0, stepMs = 0;
  const tick = (t: number) => {
    raf = 0;
    if (!ctx) return;
    if (seen) gap += (t - seen - gap) * 0.2;
    seen = t;
    loaded = gap > (loaded ? UNLOADED_GAP_MS : LOADED_GAP_MS);
    if (loaded && box && !changed && ++sinceDraw < LOADED_REDRAW_FRAMES) { raf = win.requestAnimationFrame(tick); return; }
    sinceDraw = 0;
    changed = false;
    // Under load a draw covers the frames skipped since the last one.
    const lived = Math.min(loaded ? 50 * LOADED_REDRAW_FRAMES : 50, prev ? t - prev : 16);
    const dt = lived * rate + stepMs;
    lostMs += lived * (1 - rate) - stepMs;
    stepMs = 0;
    prev = t;
    const clock = t - lostMs;
    alpha += ((box ? 1 : 0) - alpha) * Math.min(1, dt / (box ? 120 : 150));
    const b = box ?? last;
    if (!b || alpha < 0.02) { el.style.display = "none"; prev = 0; seen = 0; if (!box) reset(); return; }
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
    frame(clock, dt, b);
    ctx.globalAlpha = 1;
    raf = win.requestAnimationFrame(tick);
  };
  const run = () => { if (!raf && ctx) raf = win.requestAnimationFrame(tick); };

  return {
    show(next) {
      const same = (a: CueBox | null, c: CueBox | null) => !!a && !!c && Math.abs(a.x - c.x) < 1 && Math.abs(a.y - c.y) < 1 && Math.abs(a.w - c.w) < 1 && Math.abs(a.h - c.h) < 1;
      if (same(next, box) || (!next && !box)) return;
      if (next) {
        if (!same(next, last)) {
          changedAt = win.performance.now() - lostMs; settledAt = Infinity; spawn = 0;
          // The liquid flies from where it is (mid-flight: from where it has got to) to the new box.
          if (style === "liquid" && placed && last && alpha > 0.1) {
            const from = flight ? lerpBox(flight.from, flight.to, smooth5((changedAt - flight.start) / flight.dur)) : last;
            const D = Math.hypot(next.x + next.w / 2 - from.x - from.w / 2, next.y + next.h / 2 - from.y - from.h / 2);
            flightSide = -flightSide;
            // A near word, a quick glide; a far one, longer, but never over 0.85 s; the arc grows with the way.
            flight = { from, to: next, start: changedAt, dur: Math.min(850, 260 + D * 0.85), arc: flightSide * Math.min(46, D * 0.14) };
          }
        }
        last = next;
      }
      box = next;
      changed = true;
      run();
    },
    setRate(r) {
      rate = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 1;
      changed = true;
      run();
    },
    step(ms) {
      stepMs += ms;
      changed = true;
      run();
    },
    setStyle(s) {
      if (s === style) return;
      style = s;
      changed = true;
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
