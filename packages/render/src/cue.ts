// The grab cue (extension doc, Section 5.11; ADR-024, decision 2): what a grab would take,
// drawn as one canvas in the document layer, so it scrolls with the page. Eighteen looks the
// owner chose between after playtesting B2 (the boxed outline was jarring; the studies
// are in the P2 record): an iridescent liquid round the word, a neon slime, a soap bubble,
// clouds, smoke, magic smoke, a beam of light, a torch, electricity, confetti on the wind, carnival confetti (party), gems, fireflies, glints, fireflies that pool into the liquid, iridescent fire, a leaking
// drip, and all three iridescent ones on one shared rim. It draws only while there is a target
// (and for its short fade after); otherwise no frame runs. With reduced motion every look holds
// still. Nothing is read from the page: the box comes in, pixels go out. Only the bubble and the
// clouds lie over the word itself (owner, 2026-12-30), as a film or a mist it reads through.

export type CueBox = { x: number; y: number; w: number; h: number };
/** Something on the page the beam may bounce off (a line of text), and the block it belongs to. */
export type CueObstacle = CueBox & { block?: CueBox };

/**
 * How many times the beam bounces on its way (owner, 2026-12-31: "mainly 1 time. Sometimes 0 ...
 * maybe by distance"): a near target none, a middling one once, a far one twice, and a long way
 * now and then three times. `roll` is a number in [0, 1).
 */
export const bouncesFor = (distance: number, roll: number): number =>
  distance < 150 ? 0 : distance < 500 ? 1 : distance > 700 && roll < 0.15 ? 3 : 2;

/**
 * Where the gems sit in a target (owner, 2026-12-31: "4 corners ... and one in the center"): x, y and
 * radius. Each corner gem's width is two fifths of the box's shorter side, 7 to 14 px; the middle one
 * is a little larger. Its centre is inside the box, so the stone sits on the corner.
 */
export const gemSpots = (b: CueBox): [number, number, number][] => {
  const d = Math.max(7, Math.min(14, Math.min(b.w, b.h) * 0.4)), r = d / 2, i = r * 0.7;
  return [[b.x + i, b.y + i, r], [b.x + b.w - i, b.y + i, r], [b.x + b.w - i, b.y + b.h - i, r], [b.x + i, b.y + b.h - i, r], [b.x + b.w / 2, b.y + b.h / 2, r * 1.3]];
};
export const CUE_STYLES = ["liquid", "all", "fireflies", "glints", "pool", "fire", "drip", "bubble", "clouds", "confetti", "gems", "party", "smoke", "slime", "magic", "beam", "blaze", "bolt", "ghost", "ice"] as const;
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
type Shade = (px: number, py: number, f: number, fade: number, age: number, slope: number, nx: number, ny: number) => number;
/** The colour at a pixel; `nx`, `ny` is the field's slope there (the surface's normal), when asked for. */
type Tint = (px: number, py: number, f: number, age: number, nx: number, ny: number) => Rgb;
/**
 * How a field is drawn. `cut`: each part's reach ends where its value falls to this, and with
 * `smooth` its value goes to nothing there rather than stopping (no step where reaches end), so a
 * fine grid stays cheap. `normal`: also sum the slope, for colour that follows the surface.
 */
type FieldOpts = { cut?: number; smooth?: boolean; normal?: boolean; over?: boolean };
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
    const cut = o.cut ?? 0.03, smooth = o.smooth === true, normal = o.normal === true, over = o.over === true;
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
        const nx = normal ? GX[k]! : 0, ny = normal ? GY[k]! : 0;
        let a = shade(px, py, f, fade, age, normal ? Math.hypot(nx, ny) : 0, nx, ny);
        // Never over the word itself: it has to stay readable.
        if (!over && wordRow && px > wx0 && px < wx1) a = Math.min(a, 0.03);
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

/**
 * `obstacles`, if given, names the things on the page the beam of light may bounce off on its way to
 * a new target (block boxes, in the same coordinates as `show`); it is asked once per hop.
 */
export const createCue = (root: Node & ParentNode, opts: { style?: CueStyle; win?: Window; obstacles?: () => readonly CueObstacle[] } = {}): Cue => {
  const doc = root.ownerDocument ?? (root as unknown as Document);
  const win = opts.win ?? doc.defaultView!;
  /**
   * Light page or dark (owner, 2026-12-30: light looks "work really well with dark background ...
   * how can we make it work" on a light one). Nothing is brighter than white, so on a light page the
   * light looks lay a faint dark halo behind each glow, which makes it read as bright by contrast,
   * and use deeper colours; on a dark page they keep their full glow. Read from the page's
   * background (read only), again whenever the target changes, since a page can switch theme.
   */
  let lightPage = true;
  const readPage = () => {
    if (typeof win.getComputedStyle !== "function") return;
    for (const node of [doc.body, doc.documentElement]) {
      if (!node) continue;
      const cs = win.getComputedStyle(node), m = /rgba?\(([^)]*)\)/.exec(cs.backgroundColor);
      const v = m ? m[1]!.split(/[\s,/]+/).filter(Boolean).map(Number) : [];
      if (v.length >= 3 && (v.length < 4 || v[3]! > 0.5)) { lightPage = (0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!) / 255 > 0.5; return; }
      if (/\bdark\b/.test(cs.colorScheme) && !/\blight\b/.test(cs.colorScheme)) { lightPage = false; return; }
    }
    lightPage = true;
  };
  readPage();
  /** On a light page: a faint dark halo behind a glow at (x, y), radius r. */
  const shade = (x: number, y: number, r: number, a: number) => {
    if (!ctx || !lightPage || a < 0.01) return;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(20,26,38,0.16)"); gr.addColorStop(0.55, "rgba(20,26,38,0.07)"); gr.addColorStop(1, "rgba(20,26,38,0)");
    ctx.globalAlpha = a; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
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
  /** Loose confetti: a burst on each new target and a light rain over it, each piece falling and fluttering. */
  type Bit = { x: number; y: number; vx: number; vy: number; rot: number; vr: number; flip: number; vf: number; kind: number; col: number; age: number; life: number };
  let bits: Bit[] = [], popFor: CueBox | null = null, nextRain = 0;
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
  let flight: { from: CueBox; to: CueBox; start: number; dur: number; arc: number; spin: number } | null = null, flightSide = 1;
  /** Where the field was last drawn, so the canvas keeps all of it (a letter's liquid reaches past its box). */
  let extent: Extent | null = null;
  const reset = () => { hop = null; hops = []; swirls = []; nextTwister = 0; flowPrev = null; flowV = [0, 0]; flowLog = []; drift = []; trailOf = []; rpuffs = []; rpuffDue = 0; reddies = []; reddyDue = 0; bits = []; popFor = null; nextRain = 0; trails.clear(); placed = false; rim = []; sparks = []; drops = []; blobs = []; flies = []; pool = 0; settledAt = Infinity; flight = null; extent = null; gemSet = null; popped = []; ghost = null; };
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
    if (flight && !quiet && flyParts(t, R, size, out)) return;
    fillParts(t, g, g, 1, R, R, quiet, out);
    for (const p of blobs) {
      const drift = quiet ? 0 : (Math.sin(t * 0.00031 + p.ph) * 0.35 + t * 0.00009) / (Math.PI * 2);
      const wob = quiet ? 0 : (Math.sin(t * 0.0011 + p.ph) * 1.8 + Math.sin(t * 0.0023 + p.ph * 2) * 0.9) * sz;
      const [rx, ry] = rimAt(g.L, g.R, g.T, g.B, g.rad, (((p.a0 + drift) % 1) + 1) % 1);
      const dx = rx - cx, dy = ry - cy, d = Math.hypot(dx, dy) || 1;
      const tx = rx + dx / d * wob, ty = ry + dy / d * wob * 0.6;
      if (quiet) { p.x = tx; p.y = ty; } else spring(p, tx, ty, 0.8);
      // Slime jiggles: each droplet squashes and stretches on its own, like a jelly.
      const jig = style === "slime" && !quiet ? 0.13 * Math.sin(t * 0.0062 + p.ph * 1.7) : 0;
      out.push(part(p.x, p.y, R * p.s * character(t, p, quiet), pool || 1, 0, 1 + jig, 1 - jig));
    }
  };
  /**
   * The liquid's and the bubble's character (owner, 2026-12-30: "too perfect ... more variety in
   * size, more personality"): droplets differ more in size, and each swells and shrinks on its own.
   */
  const character = (t: number, p: Blob, quiet: boolean) => style !== "liquid" && style !== "bubble" && style !== "slime" ? 1
    : (1 + (p.s - 1) * 0.9) * (quiet ? 1 : 1 + (style === "slime" ? 0.2 : 0.14) * Math.sin(t * (style === "slime" ? 0.0034 : 0.0013) * (0.7 + (Math.round(p.ph / 2.3) % 5) * 0.15) + p.ph));
  const smooth5 = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
  /**
   * The liquid in flight: each droplet goes from its place round the old box to the same place
   * round the new one, the side facing the way first (a stagger), so it pours rather than jumps.
   * On the way the droplets gather into a stream about the moving middle, swing out to one side on
   * a gentle arc and swell (so they hold together as one stream), then open round the target.
   * False once the flight is over.
   */
  /**
   * No empty space (owner, 2026-12-30): droplets fill the target's inside too, so a big target is
   * covered whole, not ringed. In a flight they travel with the rest, each from its place in the
   * old target to the same place in the new one, so nothing has to fill in when it lands.
   */
  const fillParts = (t: number, ga: ReturnType<typeof ring>, gb: ReturnType<typeof ring>, e: number, Ra: number, R: number, quiet: boolean, out: Part[]) => {
    const step = R * 1.5, sz = R / 3.9;
    for (let y = gb.T + step * 0.6; y < gb.B - step * 0.4; y += step) for (let x = gb.L + step * 0.6; x < gb.R - step * 0.4; x += step) {
      const u = (x - gb.L) / (gb.R - gb.L), v = (y - gb.T) / (gb.B - gb.T), ph = u * 37 + v * 91;
      const ei = e >= 1 ? 1 : smooth5((e - 0.12 * ((ph * 0.618) % 1)) / 0.88);
      const px = ga.L + u * (ga.R - ga.L) + (x - ga.L - u * (ga.R - ga.L)) * ei, py = ga.T + v * (ga.B - ga.T) + (y - ga.T - v * (ga.B - ga.T)) * ei;
      const w = quiet ? 0 : Math.sin(t * 0.0012 + ph) * 0.12;
      out.push(part(px + (quiet ? 0 : Math.sin(t * 0.0009 + ph) * 1.5 * sz), py + (quiet ? 0 : Math.cos(t * 0.0011 + ph) * 1.2 * sz), (Ra + (R - Ra) * ei) * (1.05 + w), pool || 1));
    }
  };
  const flyParts = (t: number, R: number, size: number, out: Part[]): boolean => {
    const fl = flight!, s = (t - fl.start) / fl.dur, floaty = style === "bubble";
    const a = fl.from, b = fl.to, sa = sizeOf(a), sb = sizeOf(b);
    const ga = ring(a, 4 + 2 * sa, sa), gb = ring(b, 4 + 2 * sb, sb);
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
    const D = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / D, uy = (by - ay) / D;
    // Each droplet keeps its own pace (0.8–1.2 of the flight), so the flight ends with the slowest.
    if (s >= 1.2) {
      flight = null;
      // They land with a little wobble rather than stopping dead: a small push along the way.
      if (!floaty) for (const [i, p] of blobs.entries()) { const k = (0.4 + ((i * 0.37) % 1)) * Math.min(2.2, D / 160) * sb; p.vx = ux * k; p.vy = uy * k; }
      return false;
    }
    const ext = Math.max(1, Math.abs(ux) * (ga.R - ga.L) / 2 + Math.abs(uy) * (ga.B - ga.T) / 2);
    // The droplets part and come back together (owner, 2026-12-30): each sets off at its own
    // moment, at its own pace and on its own curve, eased out of the old target and into the new.
    const Ra = 3.9 * sa * size, stg = 0.4;
    fillParts(t, ga, gb, Math.min(1, s), Ra, R, false, out);
    for (const [i, p] of blobs.entries()) {
      const u = (((p.a0 + (Math.sin(t * 0.00031 + p.ph) * 0.35 + t * 0.00009) / (Math.PI * 2)) % 1) + 1) % 1;
      const [x0, y0] = rimAt(ga.L, ga.R, ga.T, ga.B, ga.rad, u), [x1, y1] = rimAt(gb.L, gb.R, gb.T, gb.B, gb.rad, u);
      // The leading side tends to leave first; the rest is each droplet's own (no two alike).
      const lead = Math.max(-1, Math.min(1, ((x0 - ax) * ux + (y0 - ay) * uy) / ext)), own = ((i * 0.618) % 1), pace = 0.8 + 0.4 * ((i * 0.37) % 1);
      const go = (0.5 * (1 - lead) / 2 + 0.5 * own) * stg, si = s / pace;
      if (floaty) {
        // A bubble doesn't part (owner, 2026-12-30: the old flight "looks like crap"): it drifts
        // across whole on a gentle rise, eased, and wobbles as it goes, stretched a little along
        // its way and squeezed across it, each part of its skin a beat behind the last.
        const eb = smooth5((s - 0.05 * own) / 0.95), lb = Math.sin(Math.PI * eb), cxm = ax + (bx - ax) * eb, cym = ay + (by - ay) * eb - lb * Math.min(50, 14 + D * 0.08);
        let ox = (x0 - ax) + ((x1 - bx) - (x0 - ax)) * eb, oy = (y0 - ay) + ((y1 - by) - (y0 - ay)) * eb;
        const along = ox * ux + oy * uy, across = -ox * uy + oy * ux, wob = Math.sin(t * 0.011 + p.ph) * 0.07 * lb;
        const sa = 1 + 0.16 * lb + wob, sc = 1 - 0.11 * lb - wob;
        ox = (along * sa) * ux - (across * sc) * uy; oy = (along * sa) * uy + (across * sc) * ux;
        p.x += (cxm + ox - p.x) * 0.6; p.y += (cym + oy - p.y) * 0.6; p.vx = p.vy = 0;
        out.push(part(p.x, p.y, (Ra + (R - Ra) * eb) * p.s, pool || 1));
        continue;
      }
      const e = smooth5((si - go) / (1 - stg)), lift = Math.sin(Math.PI * e);
      // Liquid bends to alternate sides; a bubble floats up and sways as it goes.
      const bend = floaty ? 0 : fl.arc * (0.35 + 1.3 * own) * lift;
      const rise = floaty ? -Math.min(70, 24 + D * 0.16) * (0.6 + 0.8 * own) * lift : 0, sway = floaty ? Math.sin(e * Math.PI * 3 + p.ph) * 4 * sb * lift : 0;
      // Each droplet's place about the liquid's middle turns as it flies (each by its own share, so
      // the turn spreads into a swirl) and draws in a little, then settles into its place on the new rim.
      const th = floaty ? 0 : fl.spin * e, c = Math.cos(th), sn = Math.sin(th), k = floaty ? 1 : 1 - 0.3 * lift;
      const ox = ((x0 - ax) * c - (y0 - ay) * sn) * (1 - e) + (x1 - bx) * e, oy = ((x0 - ax) * sn + (y0 - ay) * c) * (1 - e) + (y1 - by) * e;
      const x = ax + (bx - ax) * e + ox * k - uy * bend + sway, y = ay + (by - ay) * e + oy * k + ux * bend + rise;
      // Eased toward the path with no stored speed, so it lands where meant (a carried speed overshot).
      p.x += (x - p.x) * 0.6; p.y += (y - p.y) * 0.6; p.vx = p.vy = 0;
      const r = (Ra + (R - Ra) * e) * (1 + (floaty ? 0.25 : 0.12) * lift) * (1 + (p.s - 1) * 0.9);
      // A liquid droplet stretches along its way as it flies; a bubble stays round.
      const st = floaty ? 1 : 1 / (1 + 0.45 * lift);
      out.push(part(p.x, p.y, r * p.s, pool || 1, 0, Math.abs(ux) > 0.5 ? st : 1, Math.abs(ux) > 0.5 ? 1 : st));
      // Now and then a small droplet trails behind its parent.
      if (i % 4 === 0 && !floaty) {
        const e2 = smooth5((si - go - 0.07) / (1 - stg));
        if (e2 > 0.02 && e2 < 0.98) out.push(part(x0 + (x1 - x0) * e2 - uy * bend * 0.8, y0 + (y1 - y0) * e2 + ux * bend * 0.8, r * 0.32, pool || 1));
      }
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
  const liquidV2Shade = (b: CueBox, sz: number, thin = 1): Shade => {
    // Inside the rim (the droplets' path) is the liquid's inside: no skin there, even where
    // the ring is thin, or its inner edge shows round the words.
    const half = (1.4 + 0.6 * sz) * thin, g = ring(b, 4 + 2 * sz, sz), L = g.L + 2, R = g.R - 2, T = g.T + 2, B = g.B - 2;
    return (x, y, f, _fade, _age, slope) => {
      if (x > L && x < R && y > T && y < B) return 0.07;
      const dist = depth(f, slope), skin = Math.max(0, 1 - Math.abs(dist + 0.5 * thin) / half);
      return Math.max(skin * skin * (3 - 2 * skin) * 0.95, dist > 0 ? 0.05 : 0);
    };
  };
  /**
   * The liquid (owner, 2026-12-30: "the border thickness, and there's like swirliness inside"):
   * the studies' thick film, a fixed width in px so a big target stays crisp, and a tinted inside
   * that swirls, fading out toward the word so no box shows round it.
   */
  const liquidShade3 = (sz: number): Shade => {
    const half = 2.6 + 1.1 * sz;
    return (x, y, f, _fade, _age, slope) => {
      const dist = depth(f, slope), skin = Math.max(0, 1 - Math.abs(dist + 0.4) / half);
      // In front of the word, like every blob look (owner, 2026-12-30: "the cue should be in the front").
      const inside = dist > 0 ? 0.17 : 0;
      return Math.max(skin * skin * (3 - 2 * skin) * 0.92, inside);
    };
  };
  /**
   * Slime (owner, 2026-12-30: "toxic neon green ... translucent, not transparent"): the liquid's
   * droplets and flight, filled: a dense, darker skin, and a body you half see through, thinning
   * toward the word so it stays readable; lit as a wet surface, a hot spot of light at the top left.
   */
  const slimeShade = (sz: number): Shade => {
    const half = 1.8 + 0.8 * sz;
    return (_x, _y, f, _fade, _age, slope) => {
      const dist = depth(f, slope), skin = Math.max(0, 1 - Math.abs(dist + 0.3) / half);
      const body = dist > 0 ? 0.4 + 0.38 * Math.min(1, dist / (6 * sz)) : 0;
      return Math.max(skin * skin * (3 - 2 * skin) * 0.96, body);
    };
  };
  const slimeOut: [number, number, number] = [0, 0, 0];
  const slimeTint = (sz: number, t: number) => (px: number, py: number, f: number, _age: number, nx: number, ny: number): Rgb => {
    const sl = Math.hypot(nx, ny), d = depth(f, sl), lit = sl > 1e-4 ? Math.max(0, -(nx * 0.6 + ny * 0.8) / sl) : 0;
    // Deep green at the skin, the neon toward the middle, a wet highlight where it faces the light,
    // and inside, light bent into wandering veins, as in a jelly.
    const u = Math.min(1, Math.max(0, d / (5 * sz))), spec = d > 0 && d < 3.5 * sz ? lit ** 6 * 0.85 : 0;
    const w = 1 / sz, vein = d > 2 * sz ? 0.32 * Math.max(0, Math.sin(px * 0.23 * w + py * 0.11 * w + t * 0.0011) * Math.sin(px * 0.08 * w - py * 0.19 * w - t * 0.0008)) ** 2 : 0;
    const base = [18 + 92 * u, 120 + 135 * u, 8 + 22 * u], k = Math.min(1, spec + vein);
    for (let j = 0; j < 3; j++) slimeOut[j] = base[j]! + (255 - base[j]!) * k;
    return slimeOut;
  };
  /** Air caught in the slime: small bubbles that rise slowly through it and wobble. */
  const drawSlimeBubbles = (t: number, b: CueBox, sz: number, quiet: boolean) => {
    if (!ctx) return;
    const g = Math.sqrt(sz), n = Math.round(Math.min(16, 3 + (b.w * b.h) / (500 * sz))), A0 = ctx.globalAlpha;
    ctx.lineWidth = 0.8 * g;
    for (let i = 0; i < n; i++) {
      const v = ((hash(i * 7 + 1) - (quiet ? 0 : t * 0.00004 * (0.6 + hash(i)))) % 1 + 1) % 1;
      const x = b.x - 2 * sz + (b.w + 4 * sz) * hash(i * 3) + (quiet ? 0 : Math.sin(t * 0.002 + i * 2.1) * 1.2 * g), y = b.y - 2 * sz + (b.h + 4 * sz) * v;
      const r = (0.7 + 1.8 * hash(i * 5) ** 2) * g * (quiet ? 1 : 1 + 0.08 * Math.sin(t * 0.007 + i));
      ctx.globalAlpha = A0 * 0.7 * Math.min(1, Math.sin(Math.PI * v) * 3);
      ctx.strokeStyle = "rgb(214,255,170)"; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, Math.max(0.5, r * 0.28), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = A0;
  };
  /** The bubble: v2's thin skin, with a window of light reflected at its top left; in front of the word. */
  const bubbleShade = (b: CueBox, sz: number): Shade => {
    // A thinner contour than the liquid's (owner, 2026-12-30: "a little bit thinner").
    const inner = liquidV2Shade(b, sz, 0.6);
    return (x, y, f, fade, age, slope, nx, ny) => {
      const a = inner(x, y, f, fade, age, slope, nx, ny), lit = slope > 1e-4 ? Math.max(0, -(nx + ny) * 0.7071 / slope) : 0;
      return a * (1 - 0.45 * lit ** 4);
    };
  };
  /**
   * The bubble's reflection (owner, 2026-12-30: the white streak "pops up out of nowhere"): part of
   * the skin itself, paler where it faces the light at the top left, and faintly at the bottom right.
   */
  const winOut: [number, number, number] = [0, 0, 0];
  const window_ = (c: Rgb, nx: number, ny: number): Rgb => {
    const sl = Math.hypot(nx, ny), d = sl > 1e-4 ? -(nx + ny) * 0.7071 / sl : 0, k = 0.7 * Math.max(0, d) ** 4 + 0.35 * Math.max(0, -d) ** 8;
    for (let j = 0; j < 3; j++) winOut[j] = c[j]! + (255 - c[j]!) * k;
    return winOut;
  };
  /** A pseudo-random 0–1 from an index, the same every frame. */
  const hash = (i: number) => { const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
  /**
   * Clouds (owner, 2026-12-30: "look up ... how to draw anime clouds"). As painters build them: solid
   * forms of crossing spheres, big lobes with smaller lobes on their tops (a cauliflower), each lobe
   * white where the light falls (top left) and shaded blue-grey toward its underside, so where a lobe
   * sits on another its shaded edge draws the contour; a flatter, darker base that fades out; and a
   * glow of sky blue round it, so its white reads on a white page. Wisps drift off downwind.
   * Drawn as gradient circles on their own canvas and laid over the page at one strength.
   */
  type Lobe = { x: number; y: number; r: number };
  const cloudCv = doc.createElement("canvas"), cloudCx = cloudCv.getContext("2d");
  const drawCloud = (t: number, b: CueBox, sz: number, quiet: boolean, trail: readonly CueBox[]): Extent | null => {
    const c = cloudCx;
    if (!ctx || !c) return null;
    const base = b.y + b.h + 4 * sz, top = b.y - 6 * sz, L = b.x - 8 * sz, R = b.x + b.w + 8 * sz, W = R - L;
    const big = Math.min(base - top, 34 * sz) * 0.62, n = Math.max(2, Math.round(W / (big * 1.25)));
    const breathe = (i: number) => quiet ? 1 : 1 + 0.05 * Math.sin(t * 0.0007 + i * 2.3);
    const lobes: Lobe[] = [];
    // The base: a row of wide, darker lobes.
    for (let j = 0; j <= n * 2; j++) lobes.push({ x: L + j / (n * 2) * W + (hash(j + 70) - 0.5) * big * 0.3, y: base - big * 0.35, r: big * (0.55 + 0.2 * hash(j + 71)) * breathe(j + 90) });
    // The body, row on row up a tall target.
    for (let y = base - big * 0.9; y > top + big * 0.9; y -= big * 0.9) for (let j = 0; j < n; j++) lobes.push({ x: L + (j + 0.5) / n * W + (hash(j + 40 + y) - 0.5) * big * 0.5, y, r: big * (0.8 + 0.25 * hash(j + 41 + y)) });
    // The dome: big lobes, highest in the middle, then smaller lobes on each one's top (the cauliflower).
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, dome = Math.sin(Math.PI * (0.12 + 0.76 * u)), r = big * (0.75 + 0.45 * dome) * (0.85 + 0.3 * hash(i)) * breathe(i);
      const x = L + u * W + (hash(i + 5) - 0.5) * big * 0.4 + (quiet ? 0 : Math.sin(t * 0.00035 + i * 1.7) * sz), y = Math.min(base - r * 0.6, top + r * 0.9 + (1 - dome) * big * 0.5);
      lobes.push({ x, y, r });
      const m = 2 + (hash(i + 9) > 0.5 ? 1 : 0);
      for (let k = 0; k < m; k++) {
        const a = -Math.PI * (0.2 + 0.6 * (k + 0.5) / m) + (hash(i * 7 + k) - 0.5) * 0.5, rr = r * (0.42 + 0.2 * hash(i * 5 + k)) * breathe(i * 3 + k);
        lobes.push({ x: x + Math.cos(a) * r * 0.72, y: y + Math.sin(a) * r * 0.72, r: rr });
      }
    }
    let y0 = base, x0 = L - big, x1 = R + 40 * sz;
    for (const l of lobes) { y0 = Math.min(y0, l.y - l.r - 8 * sz); x0 = Math.min(x0, l.x - l.r - 8 * sz); x1 = Math.max(x1, l.x + l.r + 8 * sz); }
    for (const g of trail) { x0 = Math.min(x0, g.x - 14 * sz); x1 = Math.max(x1, g.x + g.w + 14 * sz); y0 = Math.min(y0, g.y - 4 * sz); }
    const y1 = Math.max(base + 8 * sz, ...trail.map((g) => g.y + g.h + big)) + 2;
    const k = Math.min(2, win.devicePixelRatio || 1), w = Math.ceil((x1 - x0) * k), h = Math.ceil((y1 - y0) * k);
    if (w <= 0 || h <= 0 || w * h > 4_000_000) return null;
    if (cloudCv.width !== w || cloudCv.height !== h) { cloudCv.width = w; cloudCv.height = h; } else { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); }
    c.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
    c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
    // One silhouette, no circle drawn on its own: the lobes are a single path, so they merge.
    const union = (dx: number, dy: number, f: number) => { c.beginPath(); for (const l of lobes) { const r = l.r * f; c.moveTo(l.x + dx * l.r + r, l.y + dy * l.r); c.arc(l.x + dx * l.r, l.y + dy * l.r, r, 0, Math.PI * 2); } };
    // Wisps behind, drawn as soft streaks that thin as they go.
    const wisp = (x: number, y: number, rx: number, ry: number, a: number) => {
      if (a < 0.02 || rx <= 0 || ry <= 0) return;
      const g = c.createRadialGradient(x, y, 0, x, y, rx); g.addColorStop(0, `rgba(236,243,253,${a})`); g.addColorStop(1, "rgba(236,243,253,0)");
      c.save(); c.translate(x, y); c.scale(1, ry / rx); c.translate(-x, -y); c.fillStyle = g; c.beginPath(); c.arc(x, y, rx, 0, Math.PI * 2); c.fill(); c.restore();
    };
    for (const [i, g] of trail.entries()) for (const u of [0.3, 0.7]) wisp(g.x + g.w * u, g.y + g.h * 0.55, g.w * 0.35 + 14 * sz, big * (0.5 - 0.1 * i), 0.8 - 0.22 * i);
    if (!quiet) for (let i = 0; i < 2; i++) {
      const p = (t * 0.0001 + i * 0.5) % 1;
      wisp(R + p * 34 * sz, base - big * (0.6 + 0.7 * i), big * (0.7 + 0.8 * p), big * 0.22 * (1 - p), 0.9 * (1 - p));
    }
    // As anime skies are painted: the whole shape in its shadow tone, deeper toward the base, with a
    // faint glow of sky round it; then the lit tone, the same lobes nudged up and in, so the shadow is
    // left as a band along each lobe's underside, its edge a little soft; then a brighter core.
    const sh = c.createLinearGradient(0, y0, 0, base);
    sh.addColorStop(0, "rgb(176,200,240)"); sh.addColorStop(1, "rgb(118,150,212)");
    c.save(); c.shadowColor = "rgba(110,160,230,0.7)"; c.shadowBlur = 5 * sz * k; c.fillStyle = sh; union(0, 0, 1); c.fill(); c.restore();
    c.save(); union(0, 0, 1); c.clip();
    const lit = c.createLinearGradient(0, y0, 0, base);
    lit.addColorStop(0, "rgb(255,255,255)"); lit.addColorStop(0.6, "rgb(246,249,255)"); lit.addColorStop(1, "rgb(218,230,250)");
    c.shadowColor = "rgb(244,248,255)"; c.shadowBlur = 3 * sz * k;
    c.fillStyle = lit; union(-0.08, -0.2, 0.86); c.fill();
    c.restore();
    // The base fades out below, flat-ish and soft rather than cut.
    c.globalCompositeOperation = "destination-in";
    const f = c.createLinearGradient(0, base - 6 * sz, 0, base + 5 * sz); f.addColorStop(0, "rgba(0,0,0,1)"); f.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = f; c.fillRect(x0, y0, x1 - x0, y1 - y0);
    c.globalCompositeOperation = "source-over";
    const A0 = ctx.globalAlpha;
    ctx.globalAlpha = A0 * 0.82; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cloudCv, x0, y0, w / k, h / k);
    ctx.globalAlpha = A0;
    return { x0, y0, x1, y1 };
  };
  const ringTint = (b: CueBox, t: number) => (px: number, py: number, f: number): Rgb =>
    film(Math.atan2((py - b.y - b.h / 2) * 3, px - b.x - b.w / 2) / (Math.PI * 2) + t * 0.00006 + f * 0.1);

  const drawFlies = (t: number, list: readonly { x: number; y: number }[], a: number, sz: number) => {
    if (!ctx || a < 0.02) return;
    const grow = Math.sqrt(sz);
    for (const [i, p] of list.entries()) {
      const cyc = ((t + i * 977) % 5200) / 5200, pulse = 0.35 + 0.65 * Math.exp(-(((cyc - 0.5) / 0.09) ** 2));
      const k = a * pulse, r = (10 + pulse * 5) * grow;
      shade(p.x, p.y, r * 1.2, k);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r), c = lightPage ? "240,160,30" : "255,190,55";
      g.addColorStop(0, `rgba(${c},${0.9 * k})`);
      g.addColorStop(0.3, `rgba(${c},${0.4 * k})`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.globalAlpha = 1;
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
      // Ephemeral (owner, 2026-12-30: "too vectory ... more ephemeral"): each fades in and out on its own beat.
      const tw = quiet ? 1 : 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 0.0021 * (1 + (i % 3) * 0.35) + i * 2.1)) ** 1.5;
      const z = quiet ? 1 : Math.sin(t * 0.0006 * (0.8 + (i % 3) * 0.2) + p.ph * 5), on = p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;
      const A = A0 * tw * (z < 0 ? (on ? 0.08 : 0.35) : on ? 0.4 : 1);
      let tr = trails.get(p);
      if (!tr) { tr = []; trails.set(p, tr); }
      if (!quiet) { tr.unshift({ x: p.x, y: p.y }); if (tr.length > 7) tr.pop(); } else tr.length = 0;
      const cyc = ((t * (0.8 + (i % 4) * 0.13) + i * 1361) % 4300) / 4300, flare = quiet ? 0.3 : Math.exp(-(((cyc - 0.5) / 0.07) ** 2));
      // One colour (owner, 2026-12-30: "should not be different colors ... elegant ... light with
      // aura"): a warm gold light, with a soft aura round it so it reads on a white page.
      const col = lightPage ? "rgb(212,146,34)" : "rgb(236,178,64)", ac = lightPage ? "240,160,40" : "255,196,90";
      shade(p.x, p.y, (9 + 9 * flare) * grow, A);
      const aura = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, (7 + 9 * flare) * grow);
      aura.addColorStop(0, `rgba(${ac},${0.55 + 0.35 * flare})`); aura.addColorStop(0.45, `rgba(${ac},0.22)`); aura.addColorStop(1, `rgba(${ac},0)`);
      ctx.globalAlpha = A; ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(p.x, p.y, (7 + 9 * flare) * grow, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col;
      // The trail: diamonds that shrink and fade behind it.
      for (let k = 2; k < tr.length; k += 2) {
        const q = tr[k]!, f = 1 - k / tr.length;
        ctx.globalAlpha = A * 0.3 * f;
        star(q.x, q.y, Math.PI / 4, 1.6 * grow * f + 0.4, 1.6 * grow * f + 0.4);
      }
      const base = (4.2 + (i % 3) * 1.4) * grow, rot = p.ph + (quiet ? 0 : t * 0.0004 * (i % 2 ? 1 : -1));
      const long = base * (1 + 1.4 * flare), short = base * (0.62 + 0.5 * flare);
      // A faint bigger star behind it: its glow.
      ctx.globalAlpha = A * (0.1 + 0.12 * flare);
      star(p.x, p.y, rot, long * 1.6, short * 1.6);
      ctx.globalAlpha = A * (0.45 + 0.4 * flare);
      star(p.x, p.y, rot, long, short);
      ctx.globalAlpha = A * (0.5 + 0.4 * flare);
      star(p.x, p.y, rot + Math.PI / 4, short * 0.75, short * 0.75);
      // A white heart when it flares, ringed in its colour so it still reads on white.
      // A white-hot heart, and when it flares a flash: thin rays thrown out round it.
      ctx.globalAlpha = A * (0.6 + 0.4 * flare); ctx.fillStyle = "#fffaf0"; star(p.x, p.y, rot, base * (0.35 + 0.25 * flare), base * (0.25 + 0.2 * flare));
      if (flare > 0.3) {
        ctx.globalAlpha = A * flare * 0.55; ctx.strokeStyle = "rgb(240,170,50)"; ctx.lineWidth = 0.55 * grow; ctx.lineCap = "round";
        ctx.beginPath();
        for (let r = 0; r < 8; r++) { const a = rot + r * Math.PI / 4 + Math.PI / 8, r0 = base * 0.9, r1 = base * (1.2 + 1.6 * flare) * (r % 2 ? 0.6 : 1); ctx.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0); ctx.lineTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1); }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = A0;
  };
  // ---------- Party: carnival confetti (owner, 2026-12-30; kept for later, "this confetti can come out somewhere") ----------
  /** Carnival colours: pink, yellow, teal, orange, blue, green (no purple). */
  const PARTY = ["255,64,150", "255,206,40", "20,196,180", "255,128,40", "40,140,255", "90,200,70"];
  const PARTY_BACK = ["170,30,95", "190,140,10", "10,120,110", "180,80,20", "20,80,170", "50,130,40"];
  /** One piece: a strip, a dot, a little star or a curl; flipping in 3D shows its darker back. */
  const piece = (x: number, y: number, rot: number, flip: number, kind: number, col: number, g: number, a: number) => {
    if (!ctx || a < 0.02) return;
    const fy = Math.cos(flip);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, Math.abs(fy) < 0.12 ? 0.12 : Math.abs(fy));
    ctx.globalAlpha = a; ctx.fillStyle = ctx.strokeStyle = `rgb(${(fy >= 0 ? PARTY : PARTY_BACK)[col]!})`;
    if (kind === 0) ctx.fillRect(-3.2 * g, -1.4 * g, 6.4 * g, 2.8 * g);
    else if (kind === 1) { ctx.beginPath(); ctx.arc(0, 0, 1.9 * g, 0, Math.PI * 2); ctx.fill(); }
    else if (kind === 2) { ctx.restore(); ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = `rgb(${PARTY[col]!})`; star(x, y, rot, 3.6 * g, 3.6 * g); }
    else { ctx.lineWidth = 1.3 * g; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-3.5 * g, 0); ctx.bezierCurveTo(-1.5 * g, -3 * g, 1.5 * g, 3 * g, 3.5 * g, 0); ctx.stroke(); }
    ctx.restore();
  };
  /** A streamer curling round the target: a twisting ribbon that shows its darker side as it turns. */
  const streamer = (t: number, g0: ReturnType<typeof ring>, k: number, sz: number, a: number, quiet: boolean) => {
    if (!ctx) return;
    const n = 26, grow = Math.sqrt(sz), u0 = (k * 0.37 + (quiet ? 0 : t * 0.00005 * (k % 2 ? 1 : -1))) % 1 + 1, col = (k * 2 + 1) % PARTY.length;
    let px = 0, py = 0, pw = 0;
    for (let i = 0; i <= n; i++) {
      const u = u0 + i / n * 0.3, [rx, ry] = rimAt(g0.L, g0.R, g0.T, g0.B, g0.rad, u % 1);
      const cx = (g0.L + g0.R) / 2, cy = (g0.T + g0.B) / 2, dx = rx - cx, dy = ry - cy, d = Math.hypot(dx, dy) || 1;
      const off = (quiet ? 0.5 : Math.sin(i * 0.7 + t * 0.003 + k * 2)) * 3.5 * sz, x = rx + dx / d * off, y = ry + dy / d * off * 0.7;
      const tw = Math.cos(i * 0.55 + (quiet ? 0 : t * 0.004) + k), w = (0.35 + 1.9 * Math.abs(tw)) * grow * Math.min(1, i / 4, (n - i) / 4 + 0.15);
      if (i > 0) {
        const sx = x - px, sy = y - py, l = Math.hypot(sx, sy) || 1, nx = -sy / l, ny = sx / l;
        ctx.globalAlpha = a; ctx.fillStyle = `rgb(${(tw >= 0 ? PARTY : PARTY_BACK)[col]!})`;
        ctx.beginPath(); ctx.moveTo(px + nx * pw, py + ny * pw); ctx.lineTo(x + nx * w, y + ny * w); ctx.lineTo(x - nx * w, y - ny * w); ctx.lineTo(px - nx * pw, py - ny * pw); ctx.fill();
      }
      px = x; py = y; pw = w;
    }
  };
  const drawParty = (t: number, dt: number, b: CueBox, sz: number, quiet: boolean) => {
    if (!ctx) return;
    const A0 = ctx.globalAlpha, grow = Math.sqrt(sz), g0 = ring(b, 6 + 3 * sz, sz), cx = b.x + b.w / 2;
    const dim = (x: number, y: number) => A0 * (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h ? 0.3 : 1);
    // A pop on each new target: pieces fan out from its rim, then fall and flutter.
    if (popFor !== b && !quiet) {
      popFor = b;
      const n = Math.round(Math.min(60, 18 + g0.per / 14));
      for (let i = 0; i < n; i++) {
        const [x, y] = rimAt(g0.L, g0.R, g0.T, g0.B, g0.rad, Math.random()), ang = Math.atan2(y - (b.y + b.h / 2), x - cx), sp = (0.09 + Math.random() * 0.12) * grow;
        bits.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 0.1 * grow, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.02, flip: Math.random() * 6.3, vf: 0.006 + Math.random() * 0.012, kind: i % 4, col: i % PARTY.length, age: 0, life: 1100 + Math.random() * 700 });
      }
    }
    // A light rain of pieces over the target, drifting down past it.
    if (!quiet && t > nextRain) {
      nextRain = t + 260 / Math.min(3, 0.6 + b.w / 220);
      bits.push({ x: b.x + Math.random() * b.w, y: g0.T - 14 * sz, vx: 0, vy: 0.02 * grow, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.008, flip: Math.random() * 6.3, vf: 0.005 + Math.random() * 0.008, kind: (Math.random() * 4) | 0, col: (Math.random() * PARTY.length) | 0, age: 0, life: 1500 + b.h * 4 });
    }
    for (const c of bits) {
      c.age += dt;
      // Paper falls slowly: gravity against a strong drag, with a sideways sway as it flips.
      c.vy += 0.00022 * dt * grow; c.vx *= Math.exp(-dt / 320); c.vy *= Math.exp(-dt / 520);
      c.x += (c.vx + Math.sin(c.flip) * 0.012 * grow) * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.flip += c.vf * dt;
    }
    bits = bits.filter((c) => c.age < c.life);
    if (bits.length > 160) bits = bits.slice(-160);
    // Streamers first, under the pieces: two round a word, three round a block.
    for (let k = 0; k < (sz > 1.8 ? 3 : sz > 1.3 ? 2 : 1); k++) streamer(t, g0, k, sz, A0 * 0.9, quiet);
    // Pieces that orbit with the swarm, each flipping on its own.
    for (const [i, p] of flies.entries()) piece(p.x, p.y, p.ph + (quiet ? 0 : t * 0.0015 * (i % 2 ? 1 : -1)), quiet ? 0.6 : t * (0.004 + (i % 5) * 0.0013) + i, i % 4, (i * 5) % PARTY.length, grow, dim(p.x, p.y));
    for (const c of bits) { const k = c.age / c.life; piece(c.x, c.y, c.rot, c.flip, c.kind, c.col, grow, dim(c.x, c.y) * Math.min(1, (1 - k) * 4)); }
    ctx.globalAlpha = A0;
  };

  // ---------- Smoke (owner, 2026-12-30: "more realistic ... fog, mist, smoke ... I want smoke") ----------
  // RPuffs rise off the target as from something smouldering: each born small and dense, lifted and
  // curled by a slow turbulence, swelling and thinning as it ages, until it is gone. A puff is a
  // soft, lumpy sprite, turned its own way, so no two read alike and none reads as a circle. When
  // the target moves the new rpuffs rise from the new one and the old drift off: the trail is free.
  type RPuff = { x: number; y: number; vx: number; vy: number; age: number; life: number; r0: number; rot: number; vr: number; sp: number; ph: number };
  let rpuffs: RPuff[] = [], rpuffDue = 0, rseq = 0;
  // Little reddies (owner, 2026-12-30: "smoke curls sometimes ... microvortexes"): each rises with the
  // plume for a while, spinning the rpuffs near it round its middle, one way or the other.
  type REddy = { x: number; y: number; age: number; life: number; spin: number; R: number };
  let reddies: REddy[] = [], reddyDue = 0;
  const rpuffSprites: HTMLCanvasElement[] = [];
  /** A puff sprite: i picks its shape (0..3), tone its colour (0 grey, 1 near white, 2 a darker grey). */
  const rsprite = (i: number, tone = 0): HTMLCanvasElement | null => {
    const key = (i % 4) + 4 * tone;
    if (rpuffSprites[key]) return rpuffSprites[key]!;
    i %= 4;
    const cv = doc.createElement("canvas"), c = cv.getContext("2d"), S = 64;
    if (!c) return null;
    cv.width = S; cv.height = S;
    // Lumps of soft density, laid over one another: a puff, not a disc.
    for (let k = 0; k < 7; k++) {
      const a = hash(i * 17 + k) * 6.283, d = k === 0 ? 0 : 6 + 9 * hash(i * 13 + k), x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, r = (k === 0 ? 20 : 9 + 7 * hash(i * 11 + k));
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.5)"); g.addColorStop(0.45, "rgba(255,255,255,0.22)"); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    // Tinted once: a warm grey that reads on a white page and on a dark one.
    c.globalCompositeOperation = "source-in"; c.fillStyle = tone === 1 ? "rgb(246,247,249)" : tone === 2 ? "rgb(92,95,102)" : "rgb(128,130,136)"; c.fillRect(0, 0, S, S);
    rpuffSprites[key] = cv;
    return cv;
  };
  const drawRealSmoke = (t: number, dt: number, b: CueBox, sz: number, quiet: boolean) => {
    if (!ctx) return;
    const k = Math.min(3, dt / 16.7), A0 = ctx.globalAlpha, g = Math.sqrt(sz);
    if (quiet) {
      // Still: a haze that hangs over the word.
      rpuffs = [];
      for (let i = 0; i < 10; i++) rpuffs.push({ x: b.x + b.w * hash(i), y: b.y + b.h * (0.2 + 0.6 * hash(i + 3)) - 6 * sz * hash(i + 5), vx: 0, vy: 0, age: 900, life: 2600, r0: (6 + 5 * hash(i + 7)) * g, rot: hash(i + 9) * 6.28, vr: 0, sp: i % 4, ph: 0 });
    } else {
      // Born along the word, more for a wide one.
      const rate = Math.min(0.08, 0.02 + b.w / 9000) * (hop && t < hop.start + hop.dur ? 2.5 : 1);
      rpuffDue += dt * rate;
      while (rpuffDue >= 1 && rpuffs.length < 160) {
        rpuffDue -= 1; rseq++;
        const u = hash(rseq * 3), v = 0.45 + 0.55 * hash(rseq * 3 + 1);
        // Moving to a new target (owner, 2026-12-30: "no transition"), it is born along the way there.
        const [ox, oy] = along(t - rpuffDue * 16, b, (bx) => [bx.x + bx.w * u, bx.y + bx.h * v]);
        rpuffs.push({ x: ox, y: oy, vx: (hash(rseq * 5) - 0.5) * 0.2, vy: (hash(rseq * 7) - 0.5) * 0.2, age: 0, life: 1800 + 1600 * hash(rseq * 11), r0: (6 + 5 * hash(rseq * 13)) * g, rot: hash(rseq * 17) * 6.28, vr: (hash(rseq * 19) - 0.5) * 0.0016, sp: rseq % 4, ph: hash(rseq * 23) * 100 });
      }
      if (rpuffDue > 1) rpuffDue = 1;
      reddyDue += dt * 0.0011;
      while (reddyDue >= 1 && reddies.length < 5) {
        reddyDue -= 1; rseq++;
        reddies.push({ x: b.x + b.w * hash(rseq * 29), y: b.y - (4 + 14 * hash(rseq * 31)) * sz, age: 0, life: 1400 + 1200 * hash(rseq * 37), spin: (hash(rseq * 41) < 0.5 ? -1 : 1) * (0.05 + 0.05 * hash(rseq * 43)), R: (12 + 12 * hash(rseq * 47)) * sz });
      }
      if (reddyDue > 1) reddyDue = 1;
      let m = 0;
      for (const e of reddies) { e.age += dt; if (e.age >= e.life) continue; e.y -= 0.03 * g * dt; e.x += 0.008 * dt; reddies[m++] = e; }
      reddies.length = m;
    }
    let n = 0;
    for (const p of rpuffs) {
      if (!quiet) {
        p.age += dt;
        if (p.age >= p.life) continue;
        // Turbulence: three slow swirls of different sizes, so the plume curls and splits.
        const q = p.ph + t * 0.0003, w = 1 / (18 * sz);
        const ux = Math.sin(p.y * w * 1.7 + q) + 0.5 * Math.sin(p.y * w * 4.1 - q * 1.6) + 0.25 * Math.sin((p.x + p.y) * w * 7 + q * 2.3);
        const uy = Math.cos(p.x * w * 1.3 - q * 0.8) * 0.4;
        const [fx, fy] = flowAt(t);
        p.vx += (ux * 0.016 * g + fx * 0.022 * g) * k; p.vy += (uy * 0.008 * g + fy * 0.022 * g) * k;
        for (const w of swirls) { const om = swirlAt(w, p.x, p.y, t); if (om) { const dx = p.x - w.x, dy = p.y - w.y; p.vx += -dy * om * 0.06 * k; p.vy += dx * om * 0.06 * k; } }
        for (const e of reddies) {
          const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
          if (d > e.R || d < 0.5) continue;
          // Strongest a little way out from the middle, nothing at the edge; it swells in and dies away.
          const w = e.spin * Math.sin(Math.PI * d / e.R) * Math.sin(Math.PI * e.age / e.life) * g;
          p.vx += (-dy / d) * w * k; p.vy += (dx / d) * w * k;
        }
        // Heavier, so it drifts rather than springs.
        const damp = Math.pow(0.94, k); p.vx *= damp; p.vy *= damp;
        p.x += p.vx * k; p.y += p.vy * k; p.rot += p.vr * dt;
      }
      rpuffs[n++] = p;
      const a = p.age / p.life, r = p.r0 * (1 + 2.4 * Math.sqrt(a));
      // Dense as it comes off the word, thinning as it spreads.
      const dens = Math.min(1, a * 12) * Math.pow(1 - a, 1.6) * (quiet ? 0.7 : 1);
      // Volume (owner, 2026-12-30: "fluffy ... volume"): a darker underside, the body, and a lit top.
      const img = rsprite(p.sp), dark = rsprite(p.sp, 2), lit = rsprite(p.sp, 1);
      if (!img || !dark || !lit || dens < 0.01) continue;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = A0 * 0.2 * dens; ctx.drawImage(dark, -r * 1.45, -r * 1.3, r * 3.1, r * 3.1);
      ctx.globalAlpha = A0 * 0.36 * dens; ctx.drawImage(img, -r * 1.6, -r * 1.6, r * 3.2, r * 3.2);
      ctx.globalAlpha = A0 * 0.4 * dens; ctx.drawImage(lit, -r * 1.55, -r * 1.75, r * 2.7, r * 2.7);
      ctx.restore();
    }
    rpuffs.length = n;
    ctx.globalAlpha = A0;
  };

  // ---------- Magic smoke (owner, 2026-12-30: "smoke should not rise ... controlled, manipulated, magic";
  // "should be 1 ... flowy ... horizontally going to other places"; "some vortex") ----------
  // One wisp under a spell, swept sideways across and round the target on a lazy figure eight; the
  // smoke it leaves streams away sideways with the wisp's flow, widens, thins, and now and then
  // winds itself into a vortex. Drawn as the realistic smoke's soft puffs laid close along the trail,
  // so it reads as a soft ribbon of smoke. The trail is where the wisp was, so it needs no state.
  /** Where the wisp is at time t: a figure eight lying on its side, wider than the target. */
  const wispAt = (t: number, b: CueBox, sz: number): [number, number] => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2 + 22 * sz, ry = b.h / 2 + 9 * sz;
    // The same pace along the path at every size.
    const a = t * 0.0021 * Math.min(1, 40 * sz / rx);
    return [cx + Math.sin(a) * rx, cy + Math.sin(a * 2) * ry * 0.8 + Math.sin(a * 0.7 + 1) * 3 * sz];
  };
  const drawSmoke = (t: number, b: CueBox, sz: number, quiet: boolean): Extent | null => {
    if (!ctx) return null;
    const g = Math.sqrt(sz), A0 = ctx.globalAlpha, now = quiet ? 0 : t, N = 70, D = 26;
    const at = (bx: CueBox, tt: number) => wispAt(tt, bx, sizeOf(bx)), W = (tt: number) => quiet ? at(b, tt) : along(tt, b, at);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, stamp = 0, px = 0, py = 0;
    const puff = (x: number, y: number, r: number, a: number) => {
      const sp = stamp++ % 4, img = rsprite(sp), dark = rsprite(sp, 2), lit = rsprite(sp, 1);
      if (!img || !dark || !lit) return;
      // Volume: a darker underside, the body, a lit top.
      ctx.globalAlpha = A0 * a * 0.6; ctx.drawImage(dark, x - r * 1.45, y - r * 1.3, r * 3.1, r * 3.1);
      ctx.globalAlpha = A0 * a; ctx.drawImage(img, x - r * 1.6, y - r * 1.6, r * 3.2, r * 3.2);
      ctx.globalAlpha = A0 * a * 1.2; ctx.drawImage(lit, x - r * 1.55, y - r * 1.75, r * 2.7, r * 2.7);
      x0 = Math.min(x0, x - r * 1.7); y0 = Math.min(y0, y - r * 1.8); x1 = Math.max(x1, x + r * 1.7); y1 = Math.max(y1, y + r * 1.9);
    };
    // The head is measured along the trail, not in time, so in flight it is still just the first eighth.
    const base: [number, number][] = [], cum: number[] = [0];
    for (let k = 0; k <= N; k++) { base.push(W(now - k * D)); if (k) cum.push(cum[k - 1]! + Math.hypot(base[k]![0] - base[k - 1]![0], base[k]![1] - base[k - 1]![1])); }
    const total = cum[N]! || 1;
    for (let k = 0; k <= N; k++) {
      const u = k / N, [hx, hy] = base[k]!, [ax, ay] = W(now - k * D + 30), du = cum[k]! / total;
      // The smoke keeps flowing the way the wisp was going when it left it, slowing as it goes.
      const fx = hx - ax, fy = hy - ay, fl = Math.hypot(fx, fy) || 1, run = u * 26 * g;
      // A vortex now and then: the older smoke winds round on itself.
      const vort = Math.max(0, Math.sin(now * 0.00055 + 0.6)) ** 2, th = u * 15 - now * 0.0045, vr = vort * u * u * 11 * g;
      const curl = Math.sin(u * 8 + now * 0.002) * 4 * g * u;
      let x = hx + fx / fl * run - fy / fl * curl + Math.cos(th) * vr, y = hy + fy / fl * run * 0.6 + fx / fl * curl + Math.sin(th) * vr;
      // Chaos (owner, 2026-12-30: "more chaos, more volume ... not one single file"): the older the
      // smoke, the more it has wandered off its path on churning air, so the body spreads and breaks.
      // Thin only at the head, its first eighth (owner, 2026-12-30); behind that, volume far off the path.
      const hd = Math.min(1, du / 0.125), bd = Math.max(0, Math.max(u, du) - 0.125), ch = (hd ** 2 * 10 + bd * 26) * g, bt = now - k * D;
      x += (Math.sin(bt * 0.0017 + k * 0.37) + 0.6 * Math.sin(bt * 0.0041 + k * 1.3)) * ch;
      y += (Math.sin(bt * 0.0013 + k * 0.29 + 2) + 0.6 * Math.sin(bt * 0.0037 + k * 0.9)) * ch * 0.7;
      // Wound round any swirl it passes: older smoke has been turned longer.
      if (!quiet) for (const w of swirls) { const om = swirlAt(w, x, y, now); if (om) { const an = om * 180 * (0.4 + u), dx = x - w.x, dy = y - w.y, c = Math.cos(an), sn = Math.sin(an); x = w.x + dx * c - dy * sn; y = w.y + dx * sn + dy * c; } }
      // Fluffy, not sleek (owner, 2026-12-30): the trail swells and pinches into billows as it goes.
      // A head, a body, a tail (owner, 2026-12-30: "the head could remain ribbon-like, very
      // concentrated ... the body progressively more voluminous"): thin and dense at the head, the
      // billows growing as it goes back, so the body swells into volume before the tail thins away.
      const bil = 1 + u * (-0.4 + 0.8 * (0.5 + 0.5 * Math.sin(k * 0.8 - now * 0.003)) * (0.5 + 0.5 * Math.sin(k * 0.31 + now * 0.0011 + 1)) * 1.6);
      const r = (3.4 + 9 * hd ** 1.5 + 13 * bd) * g * bil, al = Math.min(1, u * 14) * (1 - u) ** 1.1 * (1.5 - 0.7 * u);
      if (k > 0 && al > 0.01) {
        const L = Math.hypot(x - px, y - py), n = Math.max(1, Math.ceil(L / (r * 0.35)));
        for (let i = 1; i <= n; i++) { const e = i / n; puff(px + (x - px) * e, py + (y - py) * e, r * (1 - 0.35 * bd), al * 0.24 * (1 - 0.7 * bd)); }
        // Billows bulging off its sides, more and bigger down the body.
        if (k % 2 === 0 && u > 0.12) for (const sd of [-1, 1]) { const o = r * (0.9 + 0.9 * hash(k * 7 + sd)) * hd * 1.6, ox = -fy / fl * o * sd, oy = fx / fl * o * sd; puff(x + ox, y + oy, r * (0.8 + 0.5 * hash(k * 3 + sd)), al * (0.26 + 0.14 * bd)); }
        // Loose clumps round the body, each drifting on its own: a cloud, not a tube.
        if (u > 0.14 && hd >= 1) for (let q = 0; q < 3; q++) {
          const h1 = hash(k * 13 + q), h2 = hash(k * 17 + q * 5), an = h1 * 6.283 + now * 0.0006 * (h2 - 0.5), o = r * (1.2 + 2.2 * h2) * hd;
          puff(x + Math.cos(an) * o, y + Math.sin(an) * o * 0.8, r * (0.85 + 0.6 * h1), al * (0.14 + 0.14 * bd));
        }
      }
      px = x; py = y;
    }
    ctx.globalAlpha = A0;
    return x0 < x1 ? { x0, y0, x1, y1 } : null;
  };

  // ---------- Ribbons of light and of fire (owner, 2026-12-30: "a ribbon ... but it's like pure light";
  // "a ribbon family kind of fire") ----------
  /**
   * The ribbon looks' journey to a new target (owner, 2026-12-30: "no transition ... pretty jarring"):
   * a point of a ribbon at time t is on its loop round the old target before the hop, on the new
   * one's after it, and between them (blended, on an arc) during it; so the head flies across first
   * and the rest of the ribbon streams after it.
   */
  type Hop = { from: CueBox; start: number; dur: number; arc: number; path?: [number, number][]; hits?: (CueObstacle | null)[] };
  /** A point a share q (0 to 1) of the way along a polyline. */
  const pathAt = (path: readonly [number, number][], q: number): [number, number] => {
    let L = 0; for (let i = 1; i < path.length; i++) L += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
    let d = Math.max(0, Math.min(1, q)) * L;
    for (let i = 1; i < path.length; i++) {
      const l = Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
      if (d <= l || i === path.length - 1) { const f = l ? Math.min(1, d / l) : 0; return [path[i - 1]![0] + (path[i]![0] - path[i - 1]![0]) * f, path[i - 1]![1] + (path[i]![1] - path[i - 1]![1]) * f]; }
      d -= l;
    }
    return path[0]!;
  };
  /**
   * The light's way to a new target (owner, 2026-12-30: "the light bounces off real things, like the
   * walls ... not zigzagging by itself"): a ray traced from where the light is, reflecting off the
   * edges of the window (angle in equals angle out) until it reaches the target. Of the launch angles
   * that get there in one to three bounces, the one whose bounces come nearest 45° is taken, then
   * the shortest. With no window to measure, the walls are a margin round the two targets.
   */
  const bouncePath = (x0: number, y0: number, x1: number, y1: number, tol: number, want: number): { path: [number, number][]; hits: (CueObstacle | null)[] } => {
    if (want <= 0) return { path: [[x0, y0], [x1, y1]], hits: [] };
    const iw = win.innerWidth, ih = win.innerHeight, ok = Number.isFinite(iw) && iw > 0 && Number.isFinite(ih) && ih > 0;
    const sx = Number.isFinite(win.scrollX) ? win.scrollX : 0, sy = Number.isFinite(win.scrollY) ? win.scrollY : 0, m = 4;
    const L = ok ? sx + m : Math.min(x0, x1) - 160, R = ok ? sx + iw - m : Math.max(x0, x1) + 160, T = ok ? sy + m : Math.min(y0, y1) - 120, B = ok ? sy + ih - m : Math.max(y0, y1) + 120;
    // The things it can bounce off: none that holds either end, and at most 40, the nearest first.
    const inside = (o: CueBox, x: number, y: number) => x > o.x - 2 && x < o.x + o.w + 2 && y > o.y - 2 && y < o.y + o.h + 2;
    const obs = (opts.obstacles?.() ?? []).filter((o) => o.w > 6 && o.h > 6 && !inside(o, x0, y0) && !inside(o, x1, y1) && o.x < R && o.x + o.w > L && o.y < B && o.y + o.h > T)
      .map((o) => ({ o, d: Math.hypot(o.x + o.w / 2 - (x0 + x1) / 2, o.y + o.h / 2 - (y0 + y1) / 2) })).sort((p, q) => p.d - q.d).slice(0, 40).map((p) => p.o);
    // Every way that gets there, by how many bounces it takes, with its score (bounces near 45°, then short).
    const found: { path: [number, number][]; hits: (CueObstacle | null)[]; score: number }[][] = [[], [], [], []];
    for (let a = 0; a < 720; a++) {
      const th = (a + 0.5) / 720 * Math.PI * 2;
      let dx = Math.cos(th), dy = Math.sin(th), px = x0, py = y0, len = 0, off = 0;
      const pts: [number, number][] = [[x0, y0]], hits: (CueObstacle | null)[] = [];
      for (let bnc = 0; bnc <= 3; bnc++) {
        // How far to the next wall, and the target's nearest point on this leg.
        let tx = dx > 0 ? (R - px) / dx : dx < 0 ? (L - px) / dx : Infinity, ty = dy > 0 ? (B - py) / dy : dy < 0 ? (T - py) / dy : Infinity;
        let hx: CueObstacle | null = null, hy: CueObstacle | null = null;
        // A box in the way: where the ray first meets one of its sides.
        for (const o of obs) {
          const ex = dx > 0 ? (o.x - px) / dx : dx < 0 ? (o.x + o.w - px) / dx : -1, ey = dy > 0 ? (o.y - py) / dy : dy < 0 ? (o.y + o.h - py) / dy : -1;
          if (ex > 0.5 && ex < Math.min(tx, ty)) { const yy = py + dy * ex; if (yy >= o.y && yy <= o.y + o.h) { tx = ex; hx = o; } }
          if (ey > 0.5 && ey < Math.min(tx, ty)) { const xx = px + dx * ey; if (xx >= o.x && xx <= o.x + o.w) { ty = ey; hy = o; } }
        }
        const tw = Math.max(0, Math.min(tx, ty));
        const tp = (x1 - px) * dx + (y1 - py) * dy;
        if (bnc > 0 && tp > 0 && tp < tw && Math.hypot(px + dx * tp - x1, py + dy * tp - y1) < tol) {
          found[bnc]!.push({ path: [...pts, [x1, y1]], hits: hits.slice(), score: off + (len + tp) * 0.002 });
          break;
        }
        if (!Number.isFinite(tw) || bnc === 3) break;
        px += dx * tw; py += dy * tw; len += tw; pts.push([px, py]); hits.push(tx <= ty ? hx : hy);
        // How far this bounce is from 45°.
        off += Math.abs(Math.abs(Math.atan2(Math.abs(dy), Math.abs(dx))) - Math.PI / 4);
        if (tx <= ty) dx = -dx; else dy = -dy;
      }
    }
    // Off a word, if any way gets there so (owner: "bounces off a random word"): the count asked for,
    // else the nearest count (fewer first); only with none off a word, off the walls. Among the good
    // ways of that count, one at random, so it is a different word each time.
    const order = [want, want - 1, want + 1, want - 2, want + 2].filter((n) => n >= 1 && n <= 3);
    for (const offWord of [true, false]) for (const n of order) {
      const ways = found[n]!.filter((w) => !offWord || w.hits.some((h) => h));
      if (!ways.length) continue;
      ways.sort((p, q) => p.score - q.score);
      const best = ways[0]!.score, good = ways.filter((w) => w.score <= best + 0.35).slice(0, 8);
      const pick = good[Math.floor(Math.random() * good.length)]!;
      return { path: pick.path, hits: pick.hits };
    }
    return { path: [[x0, y0], [x1, y1]], hits: [] };
  };
  let hop: Hop | null = null;
  /**
   * Every recent hop, oldest first (owner, 2026-12-30: "no transition whatsoever"): a new target
   * picked while a hop is still under way starts from where the cue has got to, not from the old
   * word, and the trail behind it keeps the way it really came.
   */
  let hops: Hop[] = [];
  /**
   * Swirls (owner, 2026-12-30: "more twirls, more vortexes ... even tornadoes ... if there's a very
   * sudden movement"): a vortex is left in the wake of every jump to a new target, at the old target
   * and halfway along, spinning the way the move turned, stronger the farther it went; confetti also
   * gets a tornado over its target now and then. Each swells in and dies away over its life.
   */
  type Swirl = { x: number; y: number; t0: number; life: number; spin: number; R: number };
  let swirls: Swirl[] = [], nextTwister = 0;
  /** How hard a swirl turns at (x, y) at time t, in radians per ms (0 outside it). */
  const swirlAt = (w: Swirl, x: number, y: number, t: number) => {
    const age = (t - w.t0) / w.life, d = Math.hypot(x - w.x, y - w.y);
    if (age <= 0 || age >= 1 || d >= w.R) return 0;
    return w.spin * Math.sin(Math.PI * Math.min(1, age * 3)) * (1 - age) * (1 - d / w.R) ** 1.5;
  };
  /**
   * The flow (owner, 2026-12-30: "why can't you make the particles go in different directions ...
   * following the vector related to the movements of the mouse"): smoke and fire are carried along a
   * vector made of the target's motion (it follows the player's aim), streaming back from the way it
   * moves, plus a slow wind that turns from side to side when it is still. Sampled each frame and
   * kept for a second, so each particle goes the way the flow went when it was born.
   */
  let flowPrev: [number, number] | null = null, flowV: [number, number] = [0, 0], flowLog: { t: number; x: number; y: number }[] = [];
  const flowStep = (t: number, dt: number, b: CueBox) => {
    const [cx, cy] = along(t, b, (bx) => [bx.x + bx.w / 2, bx.y + bx.h / 2]);
    if (flowPrev && dt > 0) {
      const k = 1 - Math.exp(-dt / 140), vx = (cx - flowPrev[0]) / dt, vy = (cy - flowPrev[1]) / dt;
      flowV = [flowV[0] + (vx - flowV[0]) * k, flowV[1] + (vy - flowV[1]) * k];
    }
    flowPrev = [cx, cy];
    const a = 1.3 * Math.sin(t * 0.0003 + 0.5) + 0.35 * Math.sin(t * 0.0011), sp = Math.hypot(flowV[0], flowV[1]);
    // The wind: sideways, slanting, now and then straight up; the motion: back along the way it goes.
    const m = Math.min(1, sp / 0.25), wx = Math.sin(a) * (1 - m), wy = -Math.cos(a) * (1 - m) * 0.8 - 0.15;
    const mx = sp > 1e-4 ? -flowV[0] / sp * m : 0, my = sp > 1e-4 ? -flowV[1] / sp * m : 0;
    flowLog.push({ t, x: wx + mx, y: wy + my });
    while (flowLog.length > 2 && flowLog[0]!.t < t - 1300) flowLog.shift();
  };
  const flowAt = (t: number): [number, number] => {
    for (let i = flowLog.length - 1; i >= 0; i--) if (flowLog[i]!.t <= t) return [flowLog[i]!.x, flowLog[i]!.y];
    return flowLog.length ? [flowLog[0]!.x, flowLog[0]!.y] : [0, -1];
  };
  const along = (t: number, b: CueBox, at: (bx: CueBox, tt: number) => [number, number]): [number, number] => {
    const posAt = (tt: number, i: number, to: CueBox): [number, number] => {
      const h = hops[i];
      if (!h || tt >= h.start + h.dur) return at(to, tt);
      if (tt <= h.start) return posAt(tt, i - 1, h.from);
      const e = smooth5((tt - h.start) / h.dur), [x0, y0] = posAt(tt, i - 1, h.from), [x1, y1] = at(to, tt);
      return [x0 + (x1 - x0) * e, y0 + (y1 - y0) * e - Math.sin(Math.PI * e) * h.arc];
    };
    return posAt(t, hops.length - 1, b);
  };
  /** Where a ribbon's head is at time t: running round the target's rim at an even pace, swaying in and out. */
  const loopAt = (t: number, g0: ReturnType<typeof ring>, sz: number, j: number, speed = 0.13, wob = 1): [number, number] => {
    const cx = (g0.L + g0.R) / 2, cy = (g0.T + g0.B) / 2, u = ((t * speed * Math.sqrt(sz) / g0.per + j * 0.5) % 1 + 1) % 1;
    const [rx, ry] = rimAt(g0.L, g0.R, g0.T, g0.B, g0.rad, u), dx = rx - cx, dy = ry - cy, d = Math.hypot(dx, dy) || 1;
    const off = (Math.sin(t * 0.0031 + j * 2) * 4 + Math.sin(t * 0.0073 + j) * 1.5) * sz * wob;
    return [rx + dx / d * off, ry + dy / d * off * 0.7];
  };
  /** The ribbon's trail: where its head was over the last n steps. */
  const ribbonPts = (t: number, b: CueBox, j: number, n: number, step: number, speed = 0.13, wob = 1, quiet = false) => {
    const out: [number, number][] = [], at = (bx: CueBox, tt: number) => { const z = sizeOf(bx); return loopAt(tt, ring(bx, 7 + 3 * z, z), z, j, speed, wob); };
    for (let k = 0; k <= n; k++) out.push(quiet ? at(b, t - k * step) : along(t - k * step, b, at));
    return out;
  };
  const grow = (e: Extent | null, x: number, y: number, r: number): Extent => e
    ? { x0: Math.min(e.x0, x - r), y0: Math.min(e.y0, y - r), x1: Math.max(e.x1, x + r), y1: Math.max(e.y1, y + r) }
    : { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
  /**
   * Beam of light (owner, 2026-12-30: "a very faint green background, no borders ... an aura that
   * moves out ... a swoop of green light, like Lift and Shine ... from one word to another a straight,
   * thick path of pure light"): the target is lit a faint green with fuzzy edges and no border; now
   * and then a glow swells out of it and fades; a band of brighter green sweeps across it. To a new
   * target a thick, straight shaft of pure light shoots across, the lit area riding its head, and the
   * shaft's tail catches up and is gone once it lands.
   */
  const litArea = (bx: CueBox, sz: number, now: number, a: number, quiet: boolean) => {
    const g = Math.sqrt(sz), A0 = ctx!.globalAlpha, c = ctx!;
    const deep = lightPage ? "40,190,95" : "70,235,130", hi = lightPage ? "120,240,160" : "190,255,210";
    const pad = 3 + 2 * g, rad = Math.min(bx.h / 2 + pad, 8 * g);
    const rr = (p: number) => { c.beginPath(); c.roundRect(bx.x - p, bx.y - p * 0.8, bx.w + 2 * p, bx.h + 1.6 * p, rad + p * 0.5); };
    // The fill: layers that grow and fade outward, so the edge is soft with no line round it.
    c.fillStyle = `rgb(${deep})`;
    for (let k = 0; k < 6; k++) { c.globalAlpha = A0 * a * (lightPage ? 0.032 : 0.045); rr(pad + k * 2.2 * g); c.fill(); }
    // The aura: every 1.8 s a glow swells out of the area and fades as it goes.
    if (!quiet) {
      const ph = (now % 1800) / 1800, o = pad + (4 + 16 * ph) * g, fa = (1 - ph) ** 2 * (lightPage ? 0.06 : 0.08);
      for (let k = 0; k < 3; k++) { c.globalAlpha = A0 * a * fa; rr(o + k * 3 * g); c.fill(); }
    }
    // The swoop: a band of brighter green light sweeping across, as Lift and Shine's sheen does.
    const per = 2400, ph = quiet ? 0.45 : (now % per) / per, span = bx.w + 2 * pad + 40 * g, sx = bx.x - pad - 20 * g + span * smooth5(Math.min(1, ph * 1.4)), bw = Math.max(14 * g, Math.min(60, bx.w * 0.3));
    if (ph < 0.72) {
      c.save(); rr(pad); c.clip();
      const gr = c.createLinearGradient(sx - bw, bx.y, sx + bw, bx.y);
      gr.addColorStop(0, `rgba(${hi},0)`); gr.addColorStop(0.5, `rgba(${hi},${lightPage ? 0.3 : 0.32})`); gr.addColorStop(1, `rgba(${hi},0)`);
      c.globalAlpha = A0 * a; c.fillStyle = gr; c.fillRect(sx - bw, bx.y - pad - 6 * g, bw * 2, bx.h + 2 * pad + 12 * g);
      c.restore();
    }
    c.globalAlpha = A0;
  };
  const drawBeam = (t: number, b: CueBox, sz: number, quiet: boolean): Extent | null => {
    if (!ctx) return null;
    const now = quiet ? 0 : t, g = Math.sqrt(sz), A0 = ctx.globalAlpha;
    const mid = (bx: CueBox): [number, number] => [bx.x + bx.w / 2, bx.y + bx.h / 2];
    let ext: Extent | null = null;
    const h = quiet ? null : hop, tail = 260;
    if (h && now < h.start + h.dur + tail) {
      const path = h.path ?? [mid(h.from), mid(b)], [x0, y0] = path[0]!, [x1, y1] = path[path.length - 1]!;
      const e = smooth5(Math.min(1, (now - h.start) / h.dur)), et = smooth5(Math.max(0, Math.min(1, (now - h.start - h.dur * 0.35) / (h.dur * 0.65 + tail))));
      const lens = [0]; for (let i = 1; i < path.length; i++) lens.push(lens[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
      const Lt = lens[lens.length - 1]! || 1, ptAt = (q: number) => pathAt(path, q);
      const [hx, hy] = ptAt(e), [tx, ty] = ptAt(et);
      const fade = now > h.start + h.dur ? 1 - (now - h.start - h.dur) / tail : 1;
      // The lit area rides the head, growing from the old size to the new.
      const from = h.from, cur = lerpBox(from, b, e), at = { ...cur, x: hx - cur.w / 2, y: hy - cur.h / 2 };
      if (e < 1) litArea(at, sz, now, 0.8, quiet); else litArea(b, sz, now, 1, quiet);
      // The shaft: thick and straight, a soft green glow round a white-hot core.
      ctx.lineCap = "round";
      const layers: readonly (readonly [string, number, number])[] = lightPage
        ? [["rgb(10,40,20)", 34, 0.05], ["rgb(40,200,100)", 28, 0.2], ["rgb(60,220,120)", 16, 0.5], ["rgb(170,255,200)", 9, 0.95], ["rgb(255,255,255)", 4.5, 1]]
        : [["rgb(60,230,120)", 34, 0.12], ["rgb(90,240,140)", 18, 0.35], ["rgb(190,255,210)", 9, 0.95], ["rgb(255,255,255)", 4.5, 1]];
      ctx.lineJoin = "round";
      for (const [col, w, a] of layers) {
        ctx.strokeStyle = col; ctx.globalAlpha = A0 * a * fade; ctx.lineWidth = w * g;
        ctx.beginPath(); ctx.moveTo(tx, ty);
        for (let i = 1; i < path.length; i++) { const q = lens[i]! / Lt; if (q > et && q < e) ctx.lineTo(path[i]![0], path[i]![1]); }
        ctx.lineTo(hx, hy); ctx.stroke();
      }
      // A flash where it bounces, as the head passes each turn.
      for (let i = 1; i < path.length - 1; i++) {
        const q = lens[i]! / Lt, since = (e - q) * h.dur;
        if (since < 0 || since > 220) continue;
        const [bx2, by2] = path[i]!, k = 1 - since / 220, rr2 = (6 + 10 * k) * g, gb = ctx.createRadialGradient(bx2, by2, 0, bx2, by2, rr2);
        gb.addColorStop(0, `rgba(255,255,255,${0.9 * k})`); gb.addColorStop(0.4, `rgba(120,245,170,${0.4 * k})`); gb.addColorStop(1, "rgba(120,245,170,0)");
        ctx.globalAlpha = A0 * fade; ctx.fillStyle = gb; ctx.beginPath(); ctx.arc(bx2, by2, rr2, 0, Math.PI * 2); ctx.fill();
        ext = grow(ext, bx2, by2, rr2);
      }
      // A flare where the shaft's head is.
      const r = 12 * g, gr = ctx.createRadialGradient(hx, hy, 0, hx, hy, r);
      gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.4, "rgba(120,245,170,0.35)"); gr.addColorStop(1, "rgba(120,245,170,0)");
      ctx.globalAlpha = A0 * fade; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(hx, hy, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = A0;
      for (const [x, y] of [[x0, y0], [x1, y1], [hx, hy]] as const) ext = grow(ext, x, y, 30 * g);
    } else litArea(b, sz, now, 1, quiet);
    // Off a line of text, the word it struck flashes, and the light floods the block it is in, then
    // ebbs (owner, 2026-12-31), outlasting the shaft.
    if (!quiet) for (const hh of hops) {
      if (!hh.path || !hh.hits?.length || now > hh.start + hh.dur + 900) continue;
      const p = hh.path;
      let Lt = 0; const lens = [0]; for (let i = 1; i < p.length; i++) lens.push(Lt += Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
      for (let i = 1; i < p.length - 1; i++) {
        const hit = hh.hits[i - 1], since = now - (hh.start + lens[i]! / (Lt || 1) * hh.dur);
        if (!hit || since < 0 || since >= 900) continue;
        const [bx2] = p[i]!, ww = Math.min(hit.w, 46 * g), wx = Math.max(hit.x, Math.min(hit.x + hit.w - ww, bx2 - ww / 2));
        const kw = since < 420 ? 1 - since / 420 : 0, kb = Math.sin(Math.PI * Math.min(1, since / 900)) * (1 - since / 900);
        if (hit.block && kb > 0.01) {
          ctx.globalAlpha = A0 * kb * (lightPage ? 0.16 : 0.2); ctx.fillStyle = lightPage ? "rgb(60,200,110)" : "rgb(120,245,170)";
          ctx.beginPath(); ctx.roundRect(hit.block.x - 4 * g, hit.block.y - 3 * g, hit.block.w + 8 * g, hit.block.h + 6 * g, 6 * g); ctx.fill();
          ext = grow(grow(ext, hit.block.x - 6 * g, hit.block.y - 6 * g, 0), hit.block.x + hit.block.w + 6 * g, hit.block.y + hit.block.h + 6 * g, 0);
        }
        if (kw > 0.01) {
          ctx.globalAlpha = A0 * kw * 0.75; ctx.fillStyle = lightPage ? "rgb(150,255,190)" : "rgb(230,255,240)";
          ctx.beginPath(); ctx.roundRect(wx - 2 * g, hit.y - 1 * g, ww + 4 * g, hit.h + 2 * g, 3 * g); ctx.fill();
          ext = grow(grow(ext, wx - 4 * g, hit.y - 4 * g, 0), wx + ww + 4 * g, hit.y + hit.h + 4 * g, 0);
        }
      }
      ctx.globalAlpha = A0;
    }
    const P = 3 + 2 * g + 34 * g;
    ext = grow(ext, b.x - P, b.y - P, 0); ext = grow(ext, b.x + b.w + P, b.y + b.h + P, 0);
    return ext;
  };

  /**
   * Blaze (owner, 2026-12-30: the first try "does not look real ... I don't want fires to look like
   * sprites"): real-looking fire left along the ribbon's path. Flame is many soft glows, each born
   * where the ribbon's head was, rising in a wavering column, shrinking, and cooling as it goes:
   * white-yellow, then yellow, orange, red, and gone. Young glows are drawn last, so the hot core
   * sits on top of the cooler licks. Each glow's life is worked out from the time alone (no state).
   */
  const FIRE: readonly Rgb[] = [[255, 244, 200], [255, 200, 70], [250, 130, 30], [215, 60, 20], [150, 30, 15]];
  const fireSprites: (HTMLCanvasElement | null)[] = [];
  const fireSprite = (i: number): HTMLCanvasElement | null => {
    if (fireSprites[i] !== undefined) return fireSprites[i]!;
    const cv = doc.createElement("canvas"), c = cv.getContext("2d"), S = 32, [r, g, b] = FIRE[i]!;
    if (!c) return (fireSprites[i] = null);
    cv.width = S; cv.height = S;
    const gr = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.4, `rgba(${r},${g},${b},0.55)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    c.fillStyle = gr; c.fillRect(0, 0, S, S);
    return (fireSprites[i] = cv);
  };
  const drawBlaze = (t: number, b: CueBox, sz: number, quiet: boolean): Extent | null => {
    if (!ctx) return null;
    // One flame (owner, 2026-12-30: "one flame that has dynamic ascension ... the angle of rise should
    // be dynamic"), carried slowly round the target like a torch and flown to the next one. Each glow
    // is born at the torch and left where it was born, so the flame streams back from the way the
    // torch is moving and stands up when it slows; it rises along a direction that sways, gusts and
    // leans, so the flame curls and licks rather than just going up.
    const g = Math.sqrt(sz), A0 = ctx.globalAlpha, now = quiet ? 0 : t, M = 190, LIFE = 820, H = 70 * g;
    // The flame sits on the target (owner: the flame should go "like the vector ... of the mouse"),
    // and is carried by the flow: back from the way the target moves, else on the turning wind.
    const at = (bx: CueBox, tt: number): [number, number] => { const z = sizeOf(bx); return [bx.x + bx.w / 2 + Math.sin(tt * 0.0013) * Math.min(bx.w * 0.3, 10 * z), bx.y + bx.h * 0.45 + Math.sin(tt * 0.0021) * 2 * z]; };
    const T = (tt: number) => quiet ? at(b, tt) : along(tt, b, at);
    let ext: Extent | null = null;
    const order: { x: number; y: number; r: number; age: number }[] = [];
    for (let e = 0; e < M; e++) {
      const life = LIFE * (0.65 + 0.7 * hash(e * 7)), ph = hash(e * 3) * life, cyc = Math.floor((now + ph) / life), age = ((now + ph) % life) / life;
      const born = now - age * life, [bx, by] = T(born), [qx, qy] = T(born - 16), sd = hash(cyc * 31 + e);
      // Flying fast, each glow is stretched bigger so the flame stays whole rather than a row of dots.
      const fast = 1 + Math.min(2.2, Math.hypot(bx - qx, by - qy) / 16 * 2.2);
      const jx = (sd - 0.5) * 7 * g, jy = (hash(cyc * 17 + e) - 0.5) * 3 * g;
      // The way up sways and gusts over time, and the tip whips round more than the root.
      // Blown sideways and diagonally (owner, 2026-12-30: "fire going sideways ... diagonally. Kind of
      // like smoke"): the wind turns slowly from one side to the other, so the flame streams left,
      // right, slants, and only now and then stands up; and it curls as it goes, as smoke does.
      const [fx0, fy0] = quiet ? [0, -1] : flowAt(born), fl = Math.hypot(fx0, fy0) || 1, ux = fx0 / fl, uy = fy0 / fl;
      const rise = (age ** 1.15) * H * (0.6 + 0.6 * hash(e * 11)) * (0.6 + 0.4 * Math.min(1, fl)), curl = Math.sin(age * 6 - now * 0.006 + born * 0.002) * 5 * g * age;
      // Along the flow, curling across it, with a little lift as hot air has.
      const x = bx + jx + ux * rise - uy * curl, y = by + jy + uy * rise + ux * curl - age * 5 * g;
      const r = (3.4 + 2.8 * hash(e * 5)) * g * (0.45 + 1.1 * Math.sin(Math.PI * Math.min(1, age * 1.25)) ** 0.7) * (1 - 0.45 * age);
      order.push({ x, y, r: r * fast, age });
    }
    order.sort((p, q) => q.age - p.age);
    for (const p of order) {
      const k = p.age < 0.12 ? 0 : p.age < 0.32 ? 1 : p.age < 0.58 ? 2 : p.age < 0.82 ? 3 : 4, img = fireSprite(k);
      if (!img || p.r < 0.4) continue;
      ctx.globalAlpha = A0 * Math.min(1, 0.4 + p.age * 6) * (1 - p.age) ** 1.4 * 0.75;
      ctx.drawImage(img, p.x - p.r * 0.75, p.y - p.r * 2, p.r * 1.5, p.r * 3.2);
      ext = grow(ext, p.x, p.y, p.r * 2.2);
    }
    ctx.globalAlpha = A0;
    return ext;
  };
  /**
   * Bolt (owner, 2026-12-30: "electricity ... that would be so interesting"): arcs of electricity
   * leaping between points round the target, jagged, forking, re-struck every few frames; a
   * white-hot core in a thin deep-blue edge (so it reads on white), a pale blue round it and a
   * wide glow. When the target changes, one bolt strikes from the old one to the new.
   */
  const jag = (x0: number, y0: number, x1: number, y1: number, seed: number, rough: number, out: [number, number][]) => {
    const pts: [number, number][] = [[x0, y0], [x1, y1]];
    let amp = Math.hypot(x1 - x0, y1 - y0) * rough;
    for (let lvl = 0; lvl < 5; lvl++) {
      for (let i = pts.length - 1; i > 0; i--) {
        const [ax, ay] = pts[i - 1]!, [cx, cy] = pts[i]!, dx = cx - ax, dy = cy - ay, l = Math.hypot(dx, dy) || 1, o = (hash(seed * 97 + lvl * 13 + i) - 0.5) * 2 * amp;
        pts.splice(i, 0, [(ax + cx) / 2 - dy / l * o, (ay + cy) / 2 + dx / l * o]);
      }
      amp *= 0.55;
    }
    out.push(...pts);
    return pts;
  };
  const drawBolt = (t: number, b: CueBox, sz: number, quiet: boolean): Extent | null => {
    if (!ctx) return null;
    // Currents that bend like ribbons (owner, 2026-12-30: "make electric currents bend like ribbon
    // ... not triangles"): two currents run round the target, one each way, on the ribbon's path;
    // each crackles (every point jumps a little sideways, re-struck every 40 ms), tapers to its tail,
    // and now and then throws a short fork off its head. To a new target they fly across.
    const g = Math.sqrt(sz), A0 = ctx.globalAlpha, now = quiet ? 0 : t, tick = Math.floor(now / 40), n = 40;
    const paths: { p: [number, number][]; w: number }[] = [];
    for (let j = 0; j < 1; j++) {
      const pts = ribbonPts(now, b, j, n, 15, 0.16, 0.45, quiet);
      const P = pts.map(([x, y], k): [number, number] => {
        if (quiet || k === 0) return [x, y];
        const [qx, qy] = pts[k - 1]!, dx = x - qx, dy = y - qy, l = Math.hypot(dx, dy) || 1, o = (hash(tick * 7 + k * 3 + j * 101) - 0.5) * 2 * (1.2 + 2.2 * Math.sin(Math.PI * k / n)) * g;
        return [x - dy / l * o, y + dx / l * o];
      });
      paths.push({ p: P, w: 1 });
      if (!quiet && hash(tick * 5 + j) < 0.35) {
        const [hx, hy] = P[0]!, a = hash(tick * 9 + j) * 6.283, l = (7 + 9 * hash(tick * 11 + j)) * g;
        paths.push({ p: jag(hx, hy, hx + Math.cos(a) * l, hy + Math.sin(a) * l, tick * 13 + j, 0.3, []), w: 0.6 });
      }
      // And brittle: now and then a straight, sudden arc jumps from the current to a point on the
      // word's far side (owner: "both flexible and brittle ... straight to the point"), lasting a
      // flash; now and then two at once.
      const jt = Math.floor(now / 70);
      if (!quiet && (hop === null || now > hop.start + hop.dur)) for (let q = 0; q < 2; q++) {
        if (hash(jt * 3 + q * 17) > (q ? 0.12 : 0.4)) continue;
        const src = P[Math.floor(hash(jt * 7 + q) * n * 0.6)]!, g0 = ring(b, 2, sz), u = hash(jt * 11 + q * 3);
        const [rx, ry] = rimAt(g0.L, g0.R, g0.T, g0.B, g0.rad, u);
        paths.push({ p: jag(src[0], src[1], rx, ry, jt * 19 + q, 0.12, []), w: 1.15 });
      }
    }
    let ext: Extent | null = null;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    const fl = 0.75 + 0.25 * hash(tick * 3);
    const layers: readonly (readonly [string, number, number])[] = lightPage
      ? [["rgb(10,20,45)", 16, 0.07], ["rgb(40,115,235)", 10, 0.18], ["rgb(60,140,245)", 4, 0.6], ["rgb(10,45,140)", 2.2, 0.9], ["rgb(250,252,255)", 1.1, 1]]
      : [["rgb(90,170,255)", 11, 0.13], ["rgb(130,200,255)", 4, 0.5], ["rgb(15,60,160)", 2.2, 0.85], ["rgb(250,252,255)", 1.1, 1]];
    for (const [c, w, a] of layers) {
      ctx.strokeStyle = c;
      for (const { p, w: pw } of paths) for (let k = 1; k < p.length; k++) {
        const tap = pw > 1 ? 0.85 : (1 - k / p.length) ** 0.6;
        ctx.globalAlpha = A0 * a * fl * tap; ctx.lineWidth = w * g * pw * (0.4 + 0.6 * tap);
        ctx.beginPath(); ctx.moveTo(p[k - 1]![0], p[k - 1]![1]); ctx.lineTo(p[k]![0], p[k]![1]); ctx.stroke();
      }
    }
    for (const { p } of paths) for (const [x, y] of p) ext = grow(ext, x, y, 10 * g);
    ctx.globalAlpha = A0;
    return ext;
  };

  // ---------- Confetti on the wind (owner, 2026-12-30: "not so colorful ... not explosions ... float like the wind ... leaves too") ----------
  type Drift = { x: number; y: number; vx: number; vy: number; hu: number; hv: number; rot: number; vr: number; flip: number; vf: number; kind: number; col: number; s: number; ph: number };
  let drift: Drift[] = [];
  /** Where the target's middle has been, so the confetti streams after it: a head, a body, a tail. */
  let trailOf: { t: number; x: number; y: number }[] = [];
  const trailAt = (t: number): [number, number] => {
    const h = trailOf;
    if (!h.length) return [0, 0];
    if (t <= h[0]!.t) return [h[0]!.x, h[0]!.y];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1]!, c = h[i]!;
      if (t >= a.t) { const e = c.t > a.t ? Math.min(1, (t - a.t) / (c.t - a.t)) : 1; return [a.x + (c.x - a.x) * e, a.y + (c.y - a.y) * e]; }
    }
    return [h[0]!.x, h[0]!.y];
  };
  /** Muted: gold, copper, sage, slate blue, dusty rose, a leaf's brown; each with its darker back. */
  const MUTED: readonly Rgb[] = [[205, 165, 80], [186, 112, 72], [122, 152, 108], [100, 128, 165], [192, 122, 122], [168, 128, 72]];
  const drawBreeze = (t: number, dt: number, b: CueBox, sz: number, quiet: boolean) => {
    if (!ctx) return;
    const g = Math.sqrt(sz), n = Math.round(Math.min(90, 40 + (b.w + b.h) / 10)), cx = b.x + b.w / 2, cy = b.y + b.h / 2, ex = b.w / 2 + 14 * sz, ey = b.h / 2 + 12 * sz;
    while (drift.length < n) {
      const i = drift.length, a = hash(i * 3) * 6.283, rr = 0.75 + 0.5 * hash(i * 3 + 1);
      // Mostly round dots (owner: "I like circles"), some short strips, one in six a leaf.
      drift.push({ x: cx, y: cy, vx: 0, vy: 0, hu: Math.cos(a) * rr, hv: Math.sin(a) * rr, rot: hash(i + 7) * 6.28, vr: (hash(i + 9) - 0.5) * 0.004, flip: hash(i + 11) * 6.28, vf: 0.003 + hash(i + 13) * 0.006, kind: i % 6 === 0 ? 2 : i % 6 === 3 ? 1 : 0, col: i % MUTED.length, s: 0.7 + 0.6 * hash(i + 17), ph: hash(i + 19) * 6.28 });
    }
    if (drift.length > n) drift.length = n;
    trailOf.push({ t, x: cx, y: cy });
    while (trailOf.length > 2 && trailOf[1]!.t < t - 1400) trailOf.shift();
    // Now and then a tornado over the target.
    if (!quiet && t > nextTwister) {
      if (nextTwister) swirls.push({ x: cx + (hash(t) - 0.5) * b.w * 0.5, y: cy - 6 * sz, t0: t, life: 2200, spin: (hash(t * 3) < 0.5 ? -1 : 1) * 0.011, R: Math.max(46 * sz, Math.min(160, (b.w + b.h) * 0.5)) });
      nextTwister = t + 5000 + 4000 * hash(t * 7);
      while (swirls.length > 8) swirls.shift();
    }
    // The wind: always from the left, in gusts.
    const k = Math.min(3, dt / 16.7), gust = 0.6 + 0.4 * Math.sin(t * 0.0005) + 0.25 * Math.sin(t * 0.0017 + 1.3), A0 = ctx.globalAlpha;
    for (const d of drift) {
      // A ribbon in the wind (owner, 2026-12-30: "confetti should behave like a ribbon ... sometimes
      // bursts ... how it moves in the wind ... sometimes vortexes"). The ribbon's head loops round
      // the target and its body streams after it, blown downwind; each piece keeps its place along
      // the ribbon (u, from head to tail) and across it. Now and then the ribbon bursts, its pieces
      // flung wide before they gather back, and now and then its tail winds into a vortex.
      const u = quiet ? 0 : hash(d.ph * 13), across = d.hv;
      const at = t - u * 1300, [tx, ty] = quiet ? [cx, cy] : trailAt(at), la = at * 0.0021;
      const headX = tx + Math.cos(la) * ex * 0.9, headY = ty + Math.sin(la * 2) * ey * 0.7;
      const nx = -Math.sin(la * 2) * 2 * ey * 0.7, ny = -Math.sin(la) * ex * 0.9, nl = Math.hypot(nx, ny) || 1;
      const burst = quiet ? 0 : Math.max(0, Math.sin(t * 0.00042 + 2)) ** 12, vort = quiet ? 0 : Math.max(0, Math.sin(t * 0.00031)) ** 3;
      const wide = (6 + 16 * u) * sz * (1 + 4 * burst), th = u * 12 - t * 0.005, vr = vort * u * u * 26 * sz;
      // Looser than single file (owner, 2026-12-30: "too organized ... more spaced out"): each piece
      // keeps its own offset from the ribbon, which wanders.
      const scx = quiet ? 0 : (hash(d.ph * 29) - 0.5) * 30 * sz * (0.4 + u) + Math.sin(t * 0.0017 + d.ph * 5) * 6 * sz, scy = quiet ? 0 : (hash(d.ph * 31) - 0.5) * 20 * sz * (0.4 + u) + Math.cos(t * 0.0013 + d.ph * 4) * 5 * sz;
      const hx = scx + headX + u * u * 60 * sz + (nx / nl) * across * wide + d.hu * burst * 30 * sz + Math.cos(th) * vr + (quiet ? d.hu * ex : 0);
      const hy = scy + headY + u * 10 * sz * Math.sin(t * 0.0013 + u * 5) + (ny / nl) * across * wide + d.hv * burst * 24 * sz + Math.sin(th) * vr + (quiet ? d.hv * ey : 0);
      if (quiet) { d.x = hx; d.y = hy; }
      else {
        // Each piece is pulled gently after the target and blown by the wind, so they stream after it.
        d.vx += ((hx - d.x) * 0.02 + gust * 0.03 * g + Math.sin(t * 0.0011 + d.ph) * 0.03) * k;
        d.vy += ((hy - d.y) * 0.02 + Math.sin(t * 0.0021 + d.ph * 2) * 0.035) * k;
        const damp = Math.pow(0.85, k), sp = Math.hypot(d.vx, d.vy), cap = 12 * g;
        // Caught in a swirl: whirled round it, and lifted, as a twister lifts what it catches.
        for (const w of swirls) { const om = swirlAt(w, d.x, d.y, t); if (om) { const dx = d.x - w.x, dy = d.y - w.y; d.vx += -dy * om * 0.14 * k; d.vy += (dx * om * 0.14 - Math.abs(om) * 30 * g) * k; } }
        d.vx *= damp; d.vy *= damp;
        if (sp > cap) { d.vx *= cap / sp; d.vy *= cap / sp; }
        d.x += d.vx * k; d.y += d.vy * k; d.rot += (d.vr * 16.7 + d.vx * 0.02) * k; d.flip += d.vf * 16.7 * k * (1 + Math.abs(d.vx) * 0.3);
      }
      // Depth (owner, 2026-12-30: "whenever something goes behind ... more transparent"): each piece
      // drifts in front of the target and behind it; behind, it is smaller and faint.
      const z = quiet ? 1 : Math.sin(t * 0.0008 * (0.8 + (d.col % 3) * 0.2) + d.ph * 7), behind = z < 0;
      const fy = Math.cos(d.flip), c = MUTED[d.col]!, back = fy < 0 ? 0.72 : 1, sc = d.s * g * 1.9 * (behind ? 0.8 + 0.2 * (1 + z) : 1);
      ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.scale(1, Math.max(0.15, Math.abs(fy)));
      const onWord = d.x > b.x && d.x < b.x + b.w && d.y > b.y && d.y < b.y + b.h;
      ctx.globalAlpha = A0 * (behind ? (onWord ? 0.1 : 0.32 + 0.3 * (1 + z)) : onWord ? 0.5 : 0.92);
      ctx.fillStyle = `rgb(${(c[0] * back) | 0},${(c[1] * back) | 0},${(c[2] * back) | 0})`;
      ctx.beginPath();
      if (d.kind === 0) ctx.arc(0, 0, 1.5 * sc, 0, Math.PI * 2);
      else if (d.kind === 1) ctx.rect(-1.8 * sc, -0.8 * sc, 3.6 * sc, 1.6 * sc);
      else { ctx.moveTo(-3.2 * sc, 0); ctx.quadraticCurveTo(0, -2.2 * sc, 3.2 * sc, 0); ctx.quadraticCurveTo(0, 2.2 * sc, -3.2 * sc, 0); }
      ctx.fill();
      if (d.kind === 2) { ctx.strokeStyle = `rgba(${(c[0] * 0.6) | 0},${(c[1] * 0.6) | 0},${(c[2] * 0.6) | 0},0.8)`; ctx.lineWidth = 0.5 * g; ctx.beginPath(); ctx.moveTo(-3.6 * sc, 0); ctx.lineTo(2.6 * sc, 0); ctx.stroke(); }
      ctx.restore();
    }
    ctx.globalAlpha = A0;
  };

  // ---------- Gems (owner, 2026-12-30: "purely based on jewels ... floating jewels") ----------
  /** Ruby, sapphire, emerald, topaz, aquamarine, rose quartz, diamond (no amethyst: no purple). */
  const shadeOf = (c: Rgb, k: number) => k >= 0
    ? `rgb(${(c[0] + (255 - c[0]) * k) | 0},${(c[1] + (255 - c[1]) * k) | 0},${(c[2] + (255 - c[2]) * k) | 0})`
    : `rgb(${(c[0] * (1 + k)) | 0},${(c[1] * (1 + k)) | 0},${(c[2] * (1 + k)) | 0})`;
  /** The cuts, as outline points (unit size): round brilliant, emerald cut, marquise, hexagon. */
  const CUTS: readonly (readonly (readonly [number, number])[])[] = [
    Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4 + Math.PI / 8), Math.sin(i * Math.PI / 4 + Math.PI / 8)] as const),
    [[-0.75, -0.62], [0.75, -0.62], [1, -0.32], [1, 0.32], [0.75, 0.62], [-0.75, 0.62], [-1, 0.32], [-1, -0.32]],
    [[-1.35, 0], [-0.8, -0.5], [0, -0.68], [0.8, -0.5], [1.35, 0], [0.8, 0.5], [0, 0.68], [-0.8, 0.5]],
    Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3)] as const),
  ];
  const gem = (x: number, y: number, r: number, rot: number, cut: number, c: Rgb, light: number, a: number) => {
    if (!ctx || a < 0.02) return;
    const pts = CUTS[cut]!, cs = Math.cos(rot), sn = Math.sin(rot), P = (u: number, v: number, k: number) => [x + (u * cs - v * sn) * r * k, y + (u * sn + v * cs) * r * k] as const;
    ctx.globalAlpha = a;
    // The crown's facets: each lit by how it faces the turning light, the table on top.
    for (let i = 0; i < pts.length; i++) {
      const [u0, v0] = pts[i]!, [u1, v1] = pts[(i + 1) % pts.length]!, mid = Math.atan2(v0 + v1, u0 + u1) + rot, k = Math.cos(mid - light);
      const o0 = P(u0, v0, 1), o1 = P(u1, v1, 1), t1 = P(u1, v1, 0.52), t0 = P(u0, v0, 0.52);
      ctx.fillStyle = shadeOf(c, k > 0 ? k * 0.6 : k * 0.42);
      ctx.beginPath(); ctx.moveTo(o0[0], o0[1]); ctx.lineTo(o1[0], o1[1]); ctx.lineTo(t1[0], t1[1]); ctx.lineTo(t0[0], t0[1]); ctx.fill();
    }
    ctx.fillStyle = shadeOf(c, 0.3 + 0.15 * Math.cos(light * 2));
    ctx.beginPath(); pts.forEach(([u, v], i) => { const q = P(u, v, 0.52); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.fill();
    ctx.strokeStyle = shadeOf(c, -0.45); ctx.lineWidth = Math.max(0.6, r * 0.07); ctx.lineJoin = "round";
    ctx.beginPath(); pts.forEach(([u, v], i) => { const q = P(u, v, 1); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.stroke();
  };
  /**
   * Gems (owner, 2026-12-31: "4 corners ... and one in the center ... embedded in it while it's
   * highlighted ... popping out when the highlight ends"): five cut stones set into the target, lit
   * from the top left, still while it is highlighted. Each snaps in with a glint; when the highlight
   * ends or moves on, they pop out, spinning, fall and fade. Emerald, ruby, sapphire and topaz.
   */
  const SET_STONES: readonly Rgb[] = [[15, 165, 105], [220, 30, 70], [35, 85, 215], [250, 165, 30]];
  type Popped = { x: number; y: number; vx: number; vy: number; r: number; c: Rgb; rot: number; vr: number; age: number };
  let gemSet: { b: CueBox; t0: number; first: number } | null = null, popped: Popped[] = [];
  const GEM_LIGHT = -Math.PI * 0.75, POP_MS = 750;
  const popGems = (bx: CueBox, first: number) => {
    const cx = bx.x + bx.w / 2, cy = bx.y + bx.h / 2;
    for (const [i, [x, y, r]] of gemSpots(bx).entries()) {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1, sp = 0.06 + Math.random() * 0.07;
      popped.push({ x, y, vx: dx / d * sp + (Math.random() - 0.5) * 0.04, vy: -0.16 - Math.random() * 0.1, r, c: SET_STONES[(first + i) % 4]!, rot: 0, vr: (Math.random() - 0.5) * 0.02, age: 0 });
    }
    while (popped.length > 15) popped.shift();
  };
  const drawGems = (t: number, dt: number, b: CueBox, quiet: boolean) => {
    if (!ctx) return;
    const A0 = ctx.globalAlpha, sameBox = (p: CueBox, q: CueBox) => Math.abs(p.x - q.x) < 1 && Math.abs(p.y - q.y) < 1 && Math.abs(p.w - q.w) < 1 && Math.abs(p.h - q.h) < 1;
    // A new target, or none: the stones set in the old one pop out.
    if (gemSet && (!box || !sameBox(gemSet.b, b))) { if (!quiet) popGems(gemSet.b, gemSet.first); gemSet = null; }
    if (box && !gemSet) gemSet = { b, t0: t, first: Math.floor(hash(Math.round(b.x) * 7 + Math.round(b.y) * 13) * 4) };
    if (gemSet) {
      const since = quiet ? 1e9 : t - gemSet.t0;
      for (const [i, [x, y, r]] of gemSpots(gemSet.b).entries()) {
        // In: each lands a beat after the last, overshooting a little, then sits still.
        const e = Math.max(0, Math.min(1, (since - i * 45) / 160)), k = e < 1 ? 1.5 - 0.5 * smooth5(e) : 1;
        if (e <= 0) continue;
        const c = SET_STONES[(gemSet.first + i) % 4]!;
        // Its setting: a dark seat under the stone, so it looks sunk in, not lying on top.
        ctx.globalAlpha = A0 * e * 0.5; ctx.fillStyle = "rgb(20,20,30)";
        ctx.beginPath(); ctx.arc(x + r * 0.12, y + r * 0.15, r * 1.08, 0, Math.PI * 2); ctx.fill();
        gem(x, y, r * k, Math.PI / 8, 0, c, GEM_LIGHT, A0 * e);
        // The table's highlight, top left.
        ctx.globalAlpha = A0 * e * 0.85; ctx.fillStyle = "rgb(255,255,255)";
        ctx.beginPath(); ctx.ellipse(x - r * 0.28, y - r * 0.3, r * 0.22, r * 0.13, -0.6, 0, Math.PI * 2); ctx.fill();
        // The glint as it lands, and now and then one after (each stone in turn).
        const glint = since - i * 45 - 140, later = (t + i * 977) % 3400;
        const gk = glint > 0 && glint < 260 ? Math.sin(Math.PI * glint / 260) : !quiet && later < 240 ? Math.sin(Math.PI * later / 240) * 0.8 : 0;
        if (gk > 0.02) { ctx.globalAlpha = A0 * gk; ctx.fillStyle = "rgb(255,255,250)"; star(x - r * 0.3, y - r * 0.35, Math.PI / 4, r * 1.3 * gk, r * 1.3 * gk); }
      }
    }
    // The popped stones fall and spin, fading, whatever the cue's own fade.
    for (const p of popped) {
      p.age += dt; p.vy += 0.0009 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      const a = Math.max(0, 1 - p.age / POP_MS);
      if (a > 0.02) gem(p.x, p.y, p.r, Math.PI / 8 + p.rot, 0, p.c, GEM_LIGHT - p.rot, a * a);
    }
    popped = popped.filter((p) => p.age < POP_MS);
    ctx.globalAlpha = A0;
  };
  /**
   * The ghost (owner, 2026-12-31: "translucent ... possessing the target ... not cliché"): a faceless,
   * cold, translucent wisp, a soft head thinning into a tail, smoky inside with a faint bright edge.
   * Its outline is points on springs, so it squeezes as it seeps into the target. Once in, the target
   * glows cold and our drawing of it shivers; then it breathes out, now and then, while it holds it.
   */
  type GhostPt = { x: number; y: number; vx: number; vy: number };
  let ghost: { b: CueBox; t0: number; fx: number; fy: number; pts: GhostPt[] } | null = null;
  const GHOST_N = 16, SEEP_MS = 650;
  const ghostAt = (t: number) => {
    if (!ghost) return null;
    const { b: gb, t0, fx, fy } = ghost, cx = gb.x + gb.w / 2, cy = gb.y + gb.h / 2, e = smooth5((t - t0) / SEEP_MS);
    return { x: fx + (cx - fx) * e, y: fy + (cy - fy) * e - Math.sin(Math.PI * e) * 14, e, cx, cy };
  };
  const drawGhost = (t: number, dt: number, b: CueBox, sz: number, quiet: boolean): Extent | null => {
    if (!ctx) return null;
    const A0 = ctx.globalAlpha, g = Math.sqrt(sz), c = ctx;
    const sameBox = (p: CueBox, q: CueBox) => Math.abs(p.x - q.x) < 1 && Math.abs(p.y - q.y) < 1 && Math.abs(p.w - q.w) < 1 && Math.abs(p.h - q.h) < 1;
    if (!ghost || !sameBox(ghost.b, b)) {
      // It leaves where it was for the new target; the first time, it drifts in from the upper left.
      const at = ghostAt(t), fx = at ? at.x : b.x - 50 * g, fy = at ? at.y : b.y - 36 * g;
      ghost = { b, t0: quiet ? -1e9 : t, fx, fy, pts: ghost?.pts ?? Array.from({ length: GHOST_N }, () => ({ x: fx, y: fy, vx: 0, vy: 0 })) };
    }
    const at = ghostAt(t)!, since = t - ghost.t0;
    const tint = lightPage ? "120,170,215" : "185,225,255", edge = lightPage ? "90,140,200" : "235,250,255";
    let ext: Extent | null = grow(null, b.x - 12 * g, b.y - 12 * g, 0);
    ext = grow(ext, b.x + b.w + 12 * g, b.y + b.h + 12 * g, 0);
    // The possession: a cold glow over the target, soft edged, that shivers as it takes hold, then
    // breathes slowly while it holds it.
    const hold = Math.max(0, Math.min(1, (since - SEEP_MS * 0.7) / 300));
    if (hold > 0) {
      const shiver = since < SEEP_MS + 600 && !quiet ? Math.sin(since * 0.11) * 1.4 * g * (1 - (since - SEEP_MS * 0.7) / (600 + SEEP_MS * 0.3)) : 0;
      const breath = quiet ? 0.5 : 0.5 + 0.5 * Math.sin(t * 0.0026), pad = 2 + 2 * g, rad = Math.min(b.h / 2 + pad, 8 * g);
      c.fillStyle = `rgb(${tint})`;
      for (let k = 0; k < 5; k++) {
        c.globalAlpha = A0 * hold * (0.05 + 0.025 * breath) * (since < SEEP_MS + 300 && !quiet ? 1.6 : 1);
        c.beginPath(); c.roundRect(b.x - pad - k * 2 * g + shiver, b.y - pad * 0.8 - k * 1.6 * g, b.w + 2 * (pad + k * 2 * g), b.h + 1.6 * (pad + k * 1.6 * g), rad + k * g); c.fill();
      }
      // Smoke drifting inside it.
      c.save(); c.beginPath(); c.roundRect(b.x - pad + shiver, b.y - pad * 0.8, b.w + 2 * pad, b.h + 1.6 * pad, rad); c.clip();
      for (let i = 0; i < 4; i++) {
        const u = ((quiet ? 0.2 * i : t * 0.00005 * (1 + i * 0.3)) + hash(i + 3)) % 1, px = b.x + u * b.w, py = b.y + b.h * (0.3 + 0.4 * hash(i + 9)), r = Math.max(b.h * 0.6, 8 * g);
        const gr = c.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, `rgba(${edge},0.16)`); gr.addColorStop(1, `rgba(${edge},0)`);
        c.globalAlpha = A0 * hold; c.fillStyle = gr; c.fillRect(px - r, py - r, r * 2, r * 2);
      }
      c.restore();
      // The breath out: every 3.2 s a thin wisp leaves its top and fades as it rises.
      if (!quiet && since > SEEP_MS + 400) {
        const ph = ((t - ghost.t0 - SEEP_MS - 400) % 3200) / 3200;
        if (ph < 0.45) {
          const q = ph / 0.45, wx = b.x + b.w * (0.35 + 0.3 * hash(Math.floor((t - ghost.t0) / 3200))), wy = b.y - q * 22 * g, r = (3 + 5 * q) * g;
          const gr = c.createRadialGradient(wx, wy, 0, wx, wy, r); gr.addColorStop(0, `rgba(${edge},${0.3 * (1 - q)})`); gr.addColorStop(1, `rgba(${edge},0)`);
          c.globalAlpha = A0; c.fillStyle = gr; c.beginPath(); c.ellipse(wx + Math.sin(q * 5) * 3 * g, wy, r * 0.7, r, 0, 0, Math.PI * 2); c.fill();
          ext = grow(ext, wx, wy, r + 4);
        }
      }
    }
    // The wisp itself, while it seeps in: a teardrop whose outline points chase their places on springs.
    const body = quiet ? 0 : 1 - Math.max(0, Math.min(1, (since - SEEP_MS * 0.75) / (SEEP_MS * 0.5)));
    if (body > 0.01) {
      const dx = at.cx - ghost.fx, dy = at.cy - ghost.fy, dl = Math.hypot(dx, dy) || 1, ux = dx / dl, uy = dy / dl;
      // It squeezes to the target's height as it goes in.
      const full = 11 * g, fit = Math.max(3, b.h / 2), rH = full + (Math.min(full, fit) - full) * at.e, tail = rH * (2.6 - at.e);
      for (let i = 0; i < GHOST_N; i++) {
        const a = i / GHOST_N * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        // Along its way: the head ahead (cos > 0), the tail drawn out behind and thin.
        const along = ca > 0 ? ca * rH : ca * tail, across = sa * rH * (ca > 0 ? 1 : 0.35 + 0.65 * (1 + ca)), wob = Math.sin(t * 0.006 + i * 1.7) * 1.2 * g;
        const tx = at.x + ux * along - uy * (across + wob), ty = at.y + uy * along + ux * (across + wob), p = ghost.pts[i]!;
        const k = 0.0009, damp = Math.exp(-dt / 90);
        p.vx = (p.vx + (tx - p.x) * k * dt) * damp; p.vy = (p.vy + (ty - p.y) * k * dt) * damp;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (Math.hypot(p.x - tx, p.y - ty) > 60 * g) { p.x = tx; p.y = ty; p.vx = 0; p.vy = 0; }
        ext = grow(ext, p.x, p.y, 6 * g);
      }
      const P = ghost.pts, path = () => {
        c.beginPath(); const m0 = [(P[0]!.x + P[GHOST_N - 1]!.x) / 2, (P[0]!.y + P[GHOST_N - 1]!.y) / 2] as const; c.moveTo(m0[0], m0[1]);
        for (let i = 0; i < GHOST_N; i++) { const p = P[i]!, q = P[(i + 1) % GHOST_N]!; c.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2); }
        c.closePath();
      };
      const gr = c.createRadialGradient(at.x, at.y, 0, at.x, at.y, rH * 2.2);
      gr.addColorStop(0, `rgba(${tint},0.42)`); gr.addColorStop(0.6, `rgba(${tint},0.22)`); gr.addColorStop(1, `rgba(${tint},0.05)`);
      c.globalAlpha = A0 * body; c.fillStyle = gr; path(); c.fill();
      // Smoky inside: two soft swirls turning in the head.
      for (let j = 0; j < 2; j++) {
        const a = t * 0.004 * (j ? -1 : 1) + j * 2, sx = at.x + Math.cos(a) * rH * 0.35, sy = at.y + Math.sin(a) * rH * 0.35, rr = rH * 0.7;
        const sg = c.createRadialGradient(sx, sy, 0, sx, sy, rr); sg.addColorStop(0, `rgba(${edge},0.22)`); sg.addColorStop(1, `rgba(${edge},0)`);
        c.fillStyle = sg; c.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
      }
      c.globalAlpha = A0 * body * 0.55; c.strokeStyle = `rgb(${edge})`; c.lineWidth = Math.max(0.7, 0.8 * g); path(); c.stroke();
    }
    c.globalAlpha = A0;
    return ext;
  };
  /**
   * Ice (owner, 2026-12-31: "translucent ... painterly, fake ice ... highlights and darks"): the target
   * frozen under a pale cool sheet, its facets a shade darker or lighter, white streaks slanting across,
   * a bright rim top left and a dark one bottom right, two or three cracks, and sparkles where facets
   * meet. It frosts over from the left as it is picked.
   */
  const drawIce = (t: number, b: CueBox, sz: number, quiet: boolean): Extent => {
    const c = ctx!, A0 = c.globalAlpha, g = Math.sqrt(sz), pad = 2 + 1.5 * g, rad = Math.min(b.h / 2, 5 * g);
    const x0 = b.x - pad, y0 = b.y - pad * 0.8, w = b.w + 2 * pad, h = b.h + 1.6 * pad, seed = Math.round(b.x) * 3 + Math.round(b.y) * 7 + Math.round(b.w);
    const spread = quiet ? 1 : smooth5((t - changedAt) / 260), clipW = w * spread;
    const shape = () => { c.beginPath(); c.roundRect(x0, y0, w, h, rad); };
    c.save(); c.beginPath(); c.rect(x0 - 2, y0 - 2, clipW + 4, h + 4); c.clip();
    // The sheet.
    c.globalAlpha = A0 * 0.3; c.fillStyle = lightPage ? "rgb(165,215,245)" : "rgb(190,230,255)"; shape(); c.fill();
    c.save(); shape(); c.clip();
    // Facets: a strip of slanted quads across it, each a shade off the sheet.
    const n = Math.max(2, Math.round(w / (18 * g))), cuts: [number, number][] = [];
    for (let i = 0; i <= n; i++) cuts.push([x0 + w * i / n + (i && i < n ? (hash(seed + i) - 0.5) * w / n * 0.6 : 0), x0 + w * i / n + (i && i < n ? (hash(seed + i + 50) - 0.5) * w / n * 0.8 : 0)]);
    const mids: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const [a0, b0] = cuts[i]!, [a1, b1] = cuts[i + 1]!, my = y0 + h * (0.35 + 0.3 * hash(seed + i + 90)), dark = hash(seed + i + 20) < 0.5;
      for (const [top, ya, yb] of [[true, y0, my], [false, my, y0 + h]] as const) {
        c.globalAlpha = A0 * (dark !== top ? 0.12 : 0.1); c.fillStyle = dark !== top ? (lightPage ? "rgb(60,120,170)" : "rgb(90,150,200)") : "rgb(255,255,255)";
        const xa = top ? a0 : (a0 + b0) / 2, xb = top ? a1 : (a1 + b1) / 2, xc = top ? (a1 + b1) / 2 : b1, xd = top ? (a0 + b0) / 2 : b0;
        c.beginPath(); c.moveTo(xa, ya); c.lineTo(xb, ya); c.lineTo(xc, yb); c.lineTo(xd, yb); c.closePath(); c.fill();
      }
      mids.push([(a1 + b1) / 2, my]);
    }
    // White streaks, slanting up to the right.
    c.strokeStyle = "rgb(255,255,255)"; c.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const sx = x0 + w * (0.15 + 0.3 * i + 0.1 * hash(seed + i + 7)), len = Math.min(h * 1.2, 26 * g);
      c.globalAlpha = A0 * (0.5 - i * 0.12); c.lineWidth = (2.2 - i * 0.5) * g;
      c.beginPath(); c.moveTo(sx, y0 + h * 0.85); c.lineTo(sx + len * 0.6, y0 + h * 0.85 - len); c.stroke();
    }
    // Cracks: thin jagged lines from an edge inward.
    c.strokeStyle = lightPage ? "rgb(70,120,165)" : "rgb(225,245,255)"; c.lineWidth = Math.max(0.6, 0.6 * g);
    for (let i = 0; i < 2 + (hash(seed) < 0.5 ? 1 : 0); i++) {
      let px = x0 + w * hash(seed + i * 11 + 3), py = hash(seed + i * 11 + 4) < 0.5 ? y0 : y0 + h;
      const dir = py === y0 ? 1 : -1;
      c.globalAlpha = A0 * 0.45; c.beginPath(); c.moveTo(px, py);
      for (let k = 0; k < 3; k++) { px += (hash(seed + i * 11 + k + 5) - 0.5) * 10 * g; py += dir * h * 0.18; c.lineTo(px, py); }
      c.stroke();
    }
    c.restore();
    // The rims: bright along the top and left, dark along the bottom and right.
    c.lineWidth = Math.max(1, 1.2 * g);
    c.globalAlpha = A0 * 0.8; c.strokeStyle = "rgb(255,255,255)";
    c.beginPath(); c.moveTo(x0 + 0.5, y0 + h - rad); c.lineTo(x0 + 0.5, y0 + rad); c.arcTo(x0 + 0.5, y0 + 0.5, x0 + rad, y0 + 0.5, rad); c.lineTo(x0 + w - rad, y0 + 0.5); c.stroke();
    c.globalAlpha = A0 * 0.45; c.strokeStyle = lightPage ? "rgb(40,85,130)" : "rgb(70,120,170)";
    c.beginPath(); c.moveTo(x0 + w - 0.5, y0 + rad); c.lineTo(x0 + w - 0.5, y0 + h - rad); c.arcTo(x0 + w - 0.5, y0 + h - 0.5, x0 + w - rad, y0 + h - 0.5, rad); c.lineTo(x0 + rad, y0 + h - 0.5); c.stroke();
    // Sparkles where the facets meet, each flashing in its own time.
    c.fillStyle = "rgb(255,255,255)";
    for (const [i, [mx, my]] of mids.slice(0, -1).entries()) {
      const ph = quiet ? 0.5 : ((t * 0.0006 + hash(seed + i + 40)) % 1), k = ph < 0.18 ? Math.sin(Math.PI * ph / 0.18) : 0;
      if (k > 0.02) { c.globalAlpha = A0 * k; star(mx, my, Math.PI / 4, 3.2 * g * k, 3.2 * g * k); }
    }
    c.restore();
    c.globalAlpha = A0;
    return grow(grow(null, x0 - 4, y0 - 4, 0), x0 + w + 4, y0 + h + 4, 0);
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
    if (!quiet && (style === "smoke" || style === "blaze")) flowStep(t, dt, b);
    switch (style) {
      case "liquid":
      case "slime":
      case "bubble": {
        pool = 1;
        for (const p of blobs) p.k = p.k0;
        liquidParts(t, b, quiet, 1.4, parts);
        // A fine grid, so the edge stays crisp at every size (owner, 2026-12-30: "too fuzzy").
        const cell = Math.min(1.2, 0.75 + 0.15 * sz), swirl = (_px: number, _py: number, f: number, _age: number, nx: number, ny: number) => film(Math.atan2(ny, nx) / (Math.PI * 2) + t * 0.00006 + f * 0.18);
        if (style === "liquid") extent = field(ctx, parts, cell, b, liquidShade3(sz), swirl, { cut: 0.03, smooth: true, normal: true, over: true });
        else if (style === "slime") { extent = field(ctx, parts, cell, b, slimeShade(sz), slimeTint(sz, t), { cut: 0.03, smooth: true, normal: true, over: true }); if (!flight) drawSlimeBubbles(t, b, sz, quiet); }
        else {
          // v2: a fine grid at every size, each droplet fading smoothly to nothing at its reach;
          // the colour follows the surface at the skin, the calm ring colour deeper in.
          const inner = ringTint(b, t);
          extent = field(ctx, parts, cell, b, bubbleShade(b, sz),
            (px, py, f, age, nx, ny) => depth(f, Math.hypot(nx, ny)) > 3 * sz ? inner(px, py, f) : window_(swirl(px, py, f, age, nx, ny), nx, ny),
            { cut: 0.03, smooth: true, normal: true, over: true });
        }
        break;
      }
      case "fireflies":
        fliesStep(t, b, quiet); drawFlies(t, flies, 1, sz);
        break;
      case "clouds": {
        // The cloud drifts to a new target whole, eased, its wisps trailing (owner, 2026-12-30).
        let at = b, s = 1;
        if (flight && !quiet) { s = (t - flight.start) / flight.dur; if (s >= 1) flight = null; else at = lerpBox(flight.from, flight.to, smooth5(s)); }
        const trail = flight ? [1, 2, 3].map((k) => lerpBox(flight!.from, flight!.to, smooth5(s - 0.07 * k))) : [];
        extent = drawCloud(t, at, sizeOf(at), quiet, trail);
        break;
      }
      case "confetti":
        drawBreeze(t, dt, b, sz, quiet);
        break;
      case "smoke":
        drawRealSmoke(t, dt, b, sz, quiet);
        break;
      case "magic":
        extent = drawSmoke(t, b, sz, quiet);
        break;
      case "beam":
        extent = drawBeam(t, b, sz, quiet);
        break;
      case "blaze":
        extent = drawBlaze(t, b, sz, quiet);
        break;
      case "bolt":
        extent = drawBolt(t, b, sz, quiet);
        break;
      case "party":
        fliesStep(t, b, quiet, 1.5); drawParty(t, dt, b, sz, quiet);
        break;
      case "gems":
        drawGems(t, dt, b, quiet);
        break;
      case "ghost":
        extent = drawGhost(t, dt, b, sz, quiet);
        break;
      case "ice":
        extent = drawIce(t, b, sz, quiet);
        break;
      case "glints": {
        // More of them, closer together (owner: "way too far in between. It's not enough").
        fliesStep(t, b, quiet, 2.6);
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
    for (const p of rpuffs) { const r = p.r0 * 4.2 * 1.6; x0 = Math.min(x0, p.x - r); y0 = Math.min(y0, p.y - r); x1 = Math.max(x1, p.x + r); y1 = Math.max(y1, p.y + r); }
    for (const c of drift) { x0 = Math.min(x0, c.x - m / 2); y0 = Math.min(y0, c.y - m / 2); x1 = Math.max(x1, c.x + m / 2); y1 = Math.max(y1, c.y + m / 2); }
    for (const c of bits) { x0 = Math.min(x0, c.x - m / 2); y0 = Math.min(y0, c.y - m / 2); x1 = Math.max(x1, c.x + m / 2); y1 = Math.max(y1, c.y + m / 2); }
    for (const p of [...blobs, ...flies, ...rim]) if (placed && Number.isFinite(p.x)) { x0 = Math.min(x0, p.x - m); y0 = Math.min(y0, p.y - m); x1 = Math.max(x1, p.x + m); y1 = Math.max(y1, p.y + m); }
    for (const s of sparks) { x0 = Math.min(x0, s.x - m / 2); y0 = Math.min(y0, s.y - m / 2); x1 = Math.max(x1, s.x + m / 2); }
    for (const p of popped) { x0 = Math.min(x0, p.x - 2 * p.r); y0 = Math.min(y0, p.y - 2 * p.r); x1 = Math.max(x1, p.x + 2 * p.r); y1 = Math.max(y1, p.y + 2 * p.r); }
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
    if (!b || (alpha < 0.02 && !popped.length)) { el.style.display = "none"; prev = 0; seen = 0; if (!box) reset(); return; }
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
          changedAt = win.performance.now() - lostMs; settledAt = Infinity; spawn = 0; readPage();
          // The liquid flies from where it is (mid-flight: from where it has got to) to the new box.
          if ((style === "magic" || style === "smoke" || style === "confetti") && placed && last && alpha > 0.1) {
            const ax = last.x + last.w / 2, ay = last.y + last.h / 2, bx = next.x + next.w / 2, by = next.y + next.h / 2, D = Math.hypot(bx - ax, by - ay);
            if (D > 20) {
              const z = sizeOf(last), spin = (bx > ax ? 1 : -1) * Math.min(0.012, 0.004 + D * 0.00001), R = Math.min(140, 40 * z + D * 0.12);
              swirls.push({ x: ax, y: ay, t0: changedAt, life: 1700, spin, R }, { x: (ax + bx) / 2, y: (ay + by) / 2 - 10 * z, t0: changedAt + 150, life: 1400, spin: -spin * 0.8, R: R * 0.8 });
              while (swirls.length > 8) swirls.shift();
            }
          }
          if ((style === "magic" || style === "smoke" || style === "beam" || style === "blaze" || style === "bolt") && placed && last && alpha > 0.1) {
            const D = Math.hypot(next.x + next.w / 2 - last.x - last.w / 2, next.y + next.h / 2 - last.y - last.h / 2);
            flightSide = -flightSide;
            hop = { from: last, start: changedAt, dur: Math.min(1100, 450 + D * 0.7), arc: flightSide * Math.min(50, D * 0.15) };
            if (style === "beam") {
              // From where the light is now: the last hop's head if it is still under way.
              const p = hops.at(-1), x1 = next.x + next.w / 2, y1 = next.y + next.h / 2;
              const [x0, y0] = p?.path && changedAt < p.start + p.dur ? pathAt(p.path, smooth5((changedAt - p.start) / p.dur)) : [last.x + last.w / 2, last.y + last.h / 2];
              const way = bouncePath(x0, y0, x1, y1, Math.max(3, Math.min(next.h, next.w) / 2), bouncesFor(Math.hypot(x1 - x0, y1 - y0), Math.random()));
              hop.path = way.path; hop.hits = way.hits;
              let Lp = 0; for (let i = 1; i < hop.path.length; i++) Lp += Math.hypot(hop.path[i]![0] - hop.path[i - 1]![0], hop.path[i]![1] - hop.path[i - 1]![1]);
              // Light is quick: the time grows with the way, but never past 0.9 s.
              hop.dur = Math.min(900, 320 + Lp * 0.35);
            }
            hops.push(hop);
            // A hop is kept while any trail could still reach back into it (the longest, 2 s).
            while (hops.length > 6 || (hops.length > 1 && hops[1]!.start + hops[1]!.dur < changedAt - 2500)) hops.shift();
          }
          if ((style === "liquid" || style === "slime" || style === "bubble" || style === "clouds") && placed && last && alpha > 0.1) {
            const from = flight ? lerpBox(flight.from, flight.to, smooth5((changedAt - flight.start) / flight.dur)) : last;
            const D = Math.hypot(next.x + next.w / 2 - from.x - from.w / 2, next.y + next.h / 2 - from.y - from.h / 2);
            flightSide = -flightSide;
            // A near word, a quick glide; a far one, longer, but never over 0.85 s; the arc grows with the way.
            flight = { from, to: next, start: changedAt, dur: Math.min(1250, 520 + D * 0.8) * (style === "bubble" ? 1.3 : style === "clouds" ? 1.4 : 1), arc: flightSide * Math.min(40, D * 0.12) * (0.4 + Math.random() * 1.2),
              // Whimsy (owner, 2026-12-30: "constantly in a horizontal orientation"): the liquid turns
              // as it goes, a different way and by a different amount each time.
              spin: (Math.random() < 0.5 ? -1 : 1) * Math.PI * (0.4 + Math.random() * 1.2) };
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
