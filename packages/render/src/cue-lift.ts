// The grab cue's lift looks (owner, 2026-12-30, from the live studies): the word rises off
// the page in our layer and hovers, with a shadow under it, and a finish on it: a few gold
// glints, a faint colour split, a band of light, glitter in mixed sizes, micro glitter,
// red-green-blue screen pixels, or its letters coming loose one by one. And one more that
// doesn't lift: a single square, the exact negative of the paper or ink under it, landing
// somewhere new in the word each frame. And the ribbon looks (`cue-ribbon.ts`): a pink
// ribbon with a blue glow that flies from target to target round the lifted word. Everything is drawn in our canvas: the page's word
// stays where it is, under our copy of its paper. The copy is drawn from the word's text and
// computed style (`CueInk`), read in the task after the frame, never its HTML.

export type CueInk = {
  /** The word as the page shows it (textContent). */
  text: string;
  /** The canvas font for it, from its computed style. */
  font: string;
  /** Its colour and the paper behind it (CSS colours, as computed). */
  color: string;
  paper: string;
};
export type LiftBox = { x: number; y: number; w: number; h: number; ink?: CueInk };
export type LiftLook = "glitter" | "sparkle" | "chromatic" | "shine" | "micro" | "rgb" | "loose" | "negative" | RibbonLook;

import { createRibbon, RIBBON_LOOKS, type RibbonLook } from "./cue-ribbon.js";
const RIBBON: ReadonlySet<string> = new Set<string>(RIBBON_LOOKS);

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
export const ease = (u: number) => 1 - (1 - u) ** 3;

/** A speck's beat: on for a moment, then gone, landing somewhere new each time it fires. */
const pew = (t: number, k: number, seed: number, quiet: boolean) => {
  const per = 160 + hash(seed + k) * 380, off = hash(seed + k + 0.5) * per, ph = ((t + off) % per) / per, cyc = Math.floor((t + off) / per);
  const on = quiet ? (hash(seed + k + 0.7) > 0.85 ? 0.8 : 0) : ph < 0.35 ? 1 - ph / 0.35 : 0;
  return { on, r: (q: number) => hash(seed + k * 13.7 + (quiet ? 0 : cyc) * 91.3 + q) };
};
/** White, silver and a little gold: the bright ones on the letters, deeper ones on the paper round them. */
const SILVER_IN = ["255,255,255", "255,255,255", "236,239,243", "214,219,226", "255,232,170", "246,214,140"];
const SILVER_OUT = ["122,128,138", "154,160,170", "186,191,199", "98,104,114", "200,156,52", "222,182,84"];
const RGB3 = ["255,40,40", "40,255,70", "50,90,255"];
/** Glitter has a fixed budget a frame: a big target gets sparser specks, never a slower frame. */
const GLITTER_BUDGET = 2500;

/** "rgb(r, g, b)" or "rgba(r, g, b, a)" as numbers; anything else as `fallback`. */
export const parseRgb = (c: string, fallback: readonly [number, number, number]): [number, number, number, number] => {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(c.trim());
  if (!m) return [fallback[0], fallback[1], fallback[2], 1];
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
};

export const createLift = (doc: Document) => {
  const rib = createRibbon(doc);
  const skin = doc.createElement("canvas"), sk = skin.getContext("2d");
  /** The negative square's mask: which pixels of the word are ink, for the target it was made for. */
  let mask: { key: string; w: number; h: number; a: Uint8ClampedArray } | null = null;

  const draw = (ctx: CanvasRenderingContext2D, t: number, b: LiftBox, f0: number, look: LiftLook, quiet: boolean, dpr: number) => {
    const f = ease(Math.min(1, Math.max(0, f0)));
    const ink = b.ink;
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;

    if (look === "negative") { negative(ctx, b, quiet, dpr); return; }

    const wrapped = RIBBON.has(look);
    const calm = look === "chromatic" || look === "shine" || look === "micro" || look === "glitter" || look === "rgb" || wrapped;
    const up = (calm ? 4 : 7) * f;
    const tx = quiet ? 0 : calm ? Math.sin(t * 0.0021) * 0.25 * f : Math.sin(t * 0.031) * 0.5 * f;
    const ty = quiet ? 0 : calm ? Math.sin(t * 0.0017 + 1) * 0.5 * f : Math.sin(t * 0.027 + 1) * 0.6 * f;
    const sc = 1 + 0.08 * f;

    // The text, fitted to the word's box: a wrapped link's text is longer than its line box, so it isn't drawn.
    let fit = 0;
    if (ink && ink.text.trim()) {
      ctx.font = ink.font;
      const mw = ctx.measureText(ink.text).width;
      const k = mw > 0 ? b.w / mw : 0;
      if (k > 0.8 && k < 1.25) fit = k;
    }

    // The slot it leaves: our copy of the paper over the word, a faint inset, a soft shadow under it.
    if (fit && look !== "loose") {
      ctx.fillStyle = ink!.paper; ctx.fillRect(b.x - 1, b.y, b.w + 2, b.h + 1);
      ctx.strokeStyle = `rgba(0,0,0,${0.12 * f})`; ctx.lineWidth = 1; ctx.strokeRect(b.x - 0.5, b.y + 2.5, b.w + 1, b.h - 5);
    }
    if (look !== "loose") {
      const sy = b.y + b.h - 2, sr = Math.max(8, b.w * 0.6), sh = ctx.createRadialGradient(cx, sy, 0, cx, sy, sr);
      sh.addColorStop(0, `rgba(0,0,0,${0.25 * f})`); sh.addColorStop(1, "rgba(0,0,0,0)");
      ctx.save(); ctx.translate(cx, sy); ctx.scale(1, Math.min(0.22, 14 / sr)); ctx.translate(-cx, -sy);
      ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(cx, sy, sr, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }

    if (fit && look === "loose") { loose(ctx, t, b, ink!, f, fit, quiet); return; }

    // The ribbon's back turns go behind the word, its front turns over it.
    if (wrapped) rib.draw(ctx, t, b, tx, ty - up, false, look as RibbonLook, quiet, dpr);
    const microSkin = wrapped && rib.micro(look as RibbonLook);

    if (fit) {
      const text = ink!.text;
      ctx.save(); ctx.translate(cx + tx, cy - up + ty); ctx.scale(sc * fit, sc);
      ctx.font = ink!.font; ctx.textBaseline = "middle"; ctx.textAlign = "center";
      if (look === "chromatic") {
        const d = 1.1 * f;
        ctx.globalAlpha *= 0.6; ctx.fillStyle = "rgb(255,40,90)"; ctx.fillText(text, d, 1);
        ctx.fillStyle = "rgb(0,190,255)"; ctx.fillText(text, -d, 1 + d * 0.3); ctx.globalAlpha /= 0.6;
      } else if (look === "sparkle" || look === "shine") {
        ctx.shadowColor = `rgba(255,190,90,${(look === "shine" ? 0.55 : 0.8) * f})`; ctx.shadowBlur = 8 * f;
      }
      if (look === "glitter" || look === "micro" || look === "rgb" || microSkin) skinned(ctx, t, b, ink!, text, f, microSkin ? "micro" : look, quiet, dpr, snap);
      else {
        ctx.fillStyle = ink!.color; ctx.fillText(text, 0, 1);
        ctx.shadowColor = "transparent";
        if (look === "shine" && !quiet) shine(ctx, t, b, ink!, text, f, dpr);
      }
      ctx.restore();
    }
    if (wrapped) rib.draw(ctx, t, b, tx, ty - up, true, look as RibbonLook, quiet, dpr);
    const ox = tx, oy = ty - up;
    if (look === "glitter") halo(ctx, t, b, ox, oy, f, quiet, snap, mixSize(dpr), false, dpr);
    if (look === "micro") halo(ctx, t, b, ox, oy, f, quiet, snap, microSize(dpr), false, dpr);
    if (look === "rgb") halo(ctx, t, b, ox, oy, f, quiet, snap, microSize(dpr), true, dpr);
    // Sparkle; and the looks that need the word's text show glints when there is none to draw (an image, a box).
    if (look === "sparkle" || (!fit && (look === "chromatic" || look === "shine" || look === "loose"))) sparkle(ctx, t, b.x - 3, b.y - up - 2, b.w + 6, b.h + 2, f, quiet);
  };

  /** Mixed sizes in real screen pixels: mostly 1 and 2, some 3 and 4, a few 5 or 6 across. */
  function mixSize(dpr: number) { return (r: number) => (r < 0.45 ? 1 : r < 0.7 ? 2 : r < 0.85 ? 3 : r < 0.94 ? 4 : r < 0.985 ? 5 : 6) / dpr; }
  function microSize(dpr: number) { return (r: number) => (r < 0.7 ? 1 : r < 0.95 ? 2 : 3) / dpr; }

  /** The letters filled with glitter: drawn in the skin canvas (text as the mask), then put on the lifted word. */
  function skinned(ctx: CanvasRenderingContext2D, t: number, b: LiftBox, ink: CueInk, text: string, f: number, look: LiftLook, quiet: boolean, dpr: number, snap: (v: number) => number) {
    if (!sk) { ctx.fillStyle = ink.color; ctx.fillText(text, 0, 1); return; }
    const w = Math.ceil(b.w) + 8, h = Math.ceil(b.h) + 8, W2 = Math.ceil(w * dpr), H2 = Math.ceil(h * dpr);
    if (skin.width < W2 || skin.height < H2) { skin.width = Math.max(skin.width, W2); skin.height = Math.max(skin.height, H2); }
    sk.setTransform(1, 0, 0, 1, 0, 0); sk.globalCompositeOperation = "source-over"; sk.clearRect(0, 0, W2 + 1, H2 + 1);
    sk.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The skin is drawn at the word's measured width, so the lifted copy's horizontal fit applies to it too.
    sk.font = ink.font; sk.textBaseline = "middle"; sk.textAlign = "center"; sk.fillStyle = ink.color;
    const mw = sk.measureText(text).width || b.w;
    sk.fillText(text, w / 2, h / 2 + 1);
    sk.globalCompositeOperation = "source-atop";
    const area = mw * b.h, seed = b.x * 2.7 + b.y * 1.9;
    const n = Math.min(GLITTER_BUDGET, Math.ceil(area / (look === "rgb" ? 9 : look === "micro" ? 3 : 4)));
    const size = look === "glitter" ? mixSize(dpr) : microSize(dpr);
    // On small type a 6-pixel speck would hide a letter: capped at about a fifth of the line.
    const cap = Math.max(2 / dpr, b.h * 0.22);
    const x0 = (w - mw) / 2;
    if (look === "rgb") sk.globalCompositeOperation = "lighter";
    for (let k = 0; k < n; k++) {
      const q = pew(t, k, seed, quiet); if (!q.on) continue;
      const x = snap(x0 + q.r(3) * mw), y = snap(q.r(4) * h);
      if (look === "rgb") { rgbSpeck(sk, x, y, q, q.on * f, dpr); continue; }
      const s = Math.min(cap, size(q.r(1)));
      sk.fillStyle = `rgba(${SILVER_IN[Math.floor(q.r(2) * SILVER_IN.length)]},${q.on * f})`;
      sk.fillRect(x, y, s, s);
    }
    if (look === "rgb") { sk.globalCompositeOperation = "destination-in"; sk.fillStyle = "#000"; sk.fillText(text, w / 2, h / 2 + 1); }
    sk.globalCompositeOperation = "source-over";
    ctx.drawImage(skin, 0, 0, W2, H2, -w / 2, -h / 2, w, h);
  }

  /** A screen pixel seen up close: red, green and blue columns; mostly all three lit, now and then one or two. */
  function rgbSpeck(c: CanvasRenderingContext2D, x: number, y: number, q: { r: (n: number) => number }, a: number, dpr: number) {
    const u = (q.r(1) < 0.8 ? 1 : 2) / dpr, mono = q.r(5) > 0.7;
    for (let i = 0; i < 3; i++) {
      const on = mono ? (q.r(6 + i) > 0.45 ? 0.35 + 0.65 * q.r(9 + i) : 0) : 0.75 + 0.25 * q.r(9 + i);
      if (!on) continue;
      c.fillStyle = `rgba(${RGB3[i]},${a * on})`; c.fillRect(x + i * u, y, u, u * 3);
    }
  }

  /** Glitter in a thin band just outside the lifted word. */
  function halo(ctx: CanvasRenderingContext2D, t: number, b: LiftBox, ox: number, oy: number, f: number, quiet: boolean, snap: (v: number) => number, size: (r: number) => number, rgb: boolean, dpr: number) {
    const pad = Math.min(8, 3 + b.h * 0.2), x0 = b.x + ox - pad, y0 = b.y + oy - pad, w = b.w + pad * 2, h = b.h + pad * 2;
    const n = Math.min(GLITTER_BUDGET, Math.ceil((w + h) * (rgb ? 1.2 : 3))), seed = b.x * 1.31 + b.y * 0.77;
    for (let k = 0; k < n; k++) {
      const q = pew(t, k, seed, quiet); if (!q.on) continue;
      const x = x0 + q.r(3) * w, y = y0 + q.r(4) * h;
      if (x > b.x + ox + 1 && x < b.x + ox + b.w - 1 && y > b.y + oy + 1 && y < b.y + oy + b.h - 1) continue;
      if (rgb) { rgbSpeck(ctx, snap(x), snap(y), q, q.on * f, dpr); continue; }
      const s = size(q.r(1));
      ctx.fillStyle = `rgba(${SILVER_OUT[Math.floor(q.r(2) * SILVER_OUT.length)]},${q.on * f})`;
      ctx.fillRect(snap(x), snap(y), s, s);
    }
  }

  /** A few four-point gold glints that twinkle at the word's edges, one or two at a time. */
  function sparkle(ctx: CanvasRenderingContext2D, t: number, x: number, y: number, w: number, h: number, f: number, quiet: boolean) {
    const glints = [[0.08, 0.1, 0, 1700], [0.92, 0.2, 0.23, 2130], [0.55, -0.05, 0.46, 2560], [0.25, 0.95, 0.69, 2990]] as const;
    for (const [u, v, ph, per] of glints) {
      const c = quiet ? 0.5 : ((t / per) + ph) % 1, a = quiet ? 0.6 : Math.max(0, Math.sin(c * Math.PI * 2.2)) ** 3;
      if (a < 0.02) continue;
      const r = 3.2 * a * f;
      ctx.save(); ctx.translate(x + w * u, y + h * v); ctx.rotate(c * 0.8);
      ctx.fillStyle = `rgba(236,170,40,${0.95 * a * f})`; ctx.shadowColor = `rgba(255,190,60,${a * f})`; ctx.shadowBlur = 5;
      ctx.beginPath(); ctx.moveTo(0, -r * 1.6); ctx.quadraticCurveTo(0, 0, r * 1.6, 0); ctx.quadraticCurveTo(0, 0, 0, r * 1.6); ctx.quadraticCurveTo(0, 0, -r * 1.6, 0); ctx.quadraticCurveTo(0, 0, 0, -r * 1.6); ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Shine: a band of light glides across the lifted letters, then rests a while. Turned up
   * from the study (owner, 2026-12-30: "more visible, more intense ... just a bit"): brighter,
   * a little wider, and it comes round sooner.
   */
  function shine(ctx: CanvasRenderingContext2D, t: number, b: LiftBox, ink: CueInk, text: string, f: number, dpr: number) {
    if (!sk) return;
    const band = ((t + 1900) % 2600) / 2600 * 3.4 - 0.4;
    if (band <= -0.4 || band >= 1.4) return;
    const w = Math.ceil(b.w) + 8, h = Math.ceil(b.h) + 8, W2 = Math.ceil(w * dpr), H2 = Math.ceil(h * dpr);
    if (skin.width < W2 || skin.height < H2) { skin.width = Math.max(skin.width, W2); skin.height = Math.max(skin.height, H2); }
    sk.setTransform(1, 0, 0, 1, 0, 0); sk.globalCompositeOperation = "source-over"; sk.clearRect(0, 0, W2 + 1, H2 + 1);
    sk.setTransform(dpr, 0, 0, dpr, 0, 0);
    sk.font = ink.font; sk.textBaseline = "middle"; sk.textAlign = "center"; sk.fillStyle = "#000"; sk.fillText(text, w / 2, h / 2 + 1);
    const x = band * w, g = sk.createLinearGradient(x - 22, 0, x + 10, h);
    g.addColorStop(0, "rgba(255,240,200,0)"); g.addColorStop(0.5, `rgba(255,240,200,${0.95 * f})`); g.addColorStop(1, "rgba(255,240,200,0)");
    sk.globalCompositeOperation = "source-in"; sk.fillStyle = g; sk.fillRect(0, 0, w, h); sk.globalCompositeOperation = "source-over";
    ctx.drawImage(skin, 0, 0, W2, H2, -w / 2, -h / 2, w, h);
  }

  /** The letters come loose from the line one by one, in a slow wave along the word. */
  function loose(ctx: CanvasRenderingContext2D, t: number, b: LiftBox, ink: CueInk, f: number, fit: number, quiet: boolean) {
    ctx.fillStyle = ink.paper; ctx.fillRect(b.x - 1, b.y, b.w + 2, b.h + 1);
    ctx.font = ink.font; ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.fillStyle = ink.color;
    const A = Math.min(4, b.h * 0.2) * f, y = b.y + b.h / 2 + 1;
    let x = b.x;
    for (const ch of ink.text) {
      const adv = ctx.measureText(ch).width * fit, mid = x + adv / 2;
      const ph = quiet ? 1 : -mid * 0.05 + t * 0.0032, lift = A * (0.55 + 0.45 * Math.sin(ph)), rot = quiet ? 0 : 0.05 * Math.cos(ph) * f;
      ctx.save(); ctx.translate(mid, y - lift); ctx.rotate(rot); ctx.scale(fit, 1);
      ctx.shadowColor = `rgba(0,0,0,${0.22 * f})`; ctx.shadowBlur = 2 + lift; ctx.shadowOffsetY = lift * 0.9;
      ctx.fillText(ch, -adv / fit / 2, 0); ctx.restore();
      x += adv;
    }
  }

  /**
   * One negative square, 4 screen pixels across, the exact inverse of the paper or the ink
   * under it, somewhere new in the word each frame (held in one place with reduced motion).
   * Which pixels are ink comes from the word drawn once into a mask, for each new target.
   */
  function negative(ctx: CanvasRenderingContext2D, b: LiftBox, quiet: boolean, dpr: number) {
    const S = 4 / dpr;
    const u = quiet ? hash(b.x * 0.37 + b.y * 0.11) : Math.random(), v = quiet ? hash(b.x * 0.53 + b.y * 0.29) : Math.random();
    const x = b.x + Math.floor(u * Math.max(0, b.w - S) * dpr) / dpr, y = b.y + Math.floor(v * Math.max(0, b.h - S) * dpr) / dpr;
    const ink = b.ink, paper = parseRgb(ink?.paper ?? "", [255, 255, 255]), color = parseRgb(ink?.color ?? "", [32, 33, 34]);
    let a = 0;
    if (ink && sk) {
      const key = `${ink.text}|${ink.font}|${Math.round(b.w)}|${Math.round(b.h)}`;
      if (!mask || mask.key !== key) {
        const w = Math.max(1, Math.ceil(b.w)), h = Math.max(1, Math.ceil(b.h));
        if (skin.width < w || skin.height < h) { skin.width = Math.max(skin.width, w); skin.height = Math.max(skin.height, h); }
        sk.setTransform(1, 0, 0, 1, 0, 0); sk.globalCompositeOperation = "source-over"; sk.clearRect(0, 0, w + 1, h + 1);
        sk.font = ink.font; sk.textBaseline = "middle"; sk.textAlign = "center"; sk.fillStyle = "#000";
        const mw = sk.measureText(ink.text).width, k = mw > 0 ? b.w / mw : 1;
        sk.save(); sk.translate(w / 2, h / 2 + 1); sk.scale(k > 0.8 && k < 1.25 ? k : 1, 1); sk.fillText(ink.text, 0, 0); sk.restore();
        const img = sk.getImageData(0, 0, w, h);
        mask = { key, w, h, a: img.data };
      }
      const mx = Math.min(mask.w - 1, Math.max(0, Math.round(x - b.x + S / 2))), my = Math.min(mask.h - 1, Math.max(0, Math.round(y - b.y + S / 2)));
      a = (mask.a[(my * mask.w + mx) * 4 + 3] ?? 0) / 255;
    }
    const under = [0, 1, 2].map((i) => paper[i]! + (color[i]! - paper[i]!) * a);
    ctx.fillStyle = `rgb(${255 - Math.round(under[0]!)},${255 - Math.round(under[1]!)},${255 - Math.round(under[2]!)})`;
    ctx.fillRect(x, y, S, S);
  }

  /** The ribbon flies between targets, outside the target's own box: the cue's canvas grows to hold it. */
  return Object.assign(draw, { bounds: rib.bounds, reset: rib.reset });
};
