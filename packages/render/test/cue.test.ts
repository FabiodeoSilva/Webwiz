// The grab cue's pixels are pinned (B2's six looks, chosen by the owner after playtesting):
// a recording canvas logs every draw call and every pixel the field puts, over 90 frames,
// for each look, with a seeded Math.random. A change that makes the cue cheaper must
// keep these hashes; a change to how it looks updates them on purpose.
import { afterEach, describe, expect, it, vi } from "vitest";
import { bouncesFor, createCue, CUE_STYLES, film, gemSpots, type CueObstacle, type CueStyle } from "../src/cue.js";

/** FNV-1a over a stream of strings and bytes. */
const hasher = () => {
  let h = 0x811c9dc5;
  const restart = () => { h = 0x811c9dc5; };
  const byte = (b: number) => { h ^= b & 0xff; h = Math.imul(h, 0x01000193) >>> 0; };
  return {
    text: (s: string) => { for (let i = 0; i < s.length; i++) byte(s.charCodeAt(i)); byte(10); },
    bytes: (a: Uint8ClampedArray) => { for (let i = 0; i < a.length; i++) byte(a[i]!); },
    restart,
    get value() { return h.toString(16).padStart(8, "0"); },
  };
};

const num = (v: unknown) => (typeof v === "number" ? (Math.round(v * 1000) / 1000).toString() : typeof v === "object" ? "obj" : String(v));

/** A canvas whose 2D context records every call; ImageData is real bytes. */
const recordingCanvas = (log: ReturnType<typeof hasher>, name: string, onDraw: () => void) => {
  const canvas = {
    width: 300, height: 150, className: "", style: {} as Record<string, string>,
    setAttribute: () => {}, remove: () => {},
    getContext: () => ctx,
  };
  const target: Record<string, unknown> = {};
  const ctx: Record<string, unknown> = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      if (prop === "createImageData") return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (prop === "putImageData") return (img: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number) => {
        log.text(`${name}.putImageData ${img.width}x${img.height} ${x} ${y}`);
        log.bytes(img.data);
      };
      if (prop === "createRadialGradient" || prop === "createLinearGradient") return (...a: unknown[]) => {
        log.text(`${name}.${prop} ${a.map(num).join(" ")}`);
        return { addColorStop: (o: number, c: string) => log.text(`stop ${num(o)} ${c}`) };
      };
      // A clear empties the whole canvas, whatever its size: the backing store's size isn't the look.
      // Each frame the cue draws starts with one (so a draw is counted here).
      if (prop === "clearRect") return () => { onDraw(); log.text(`${name}.clearRect`); };
      return (...a: unknown[]) => log.text(`${name}.${prop} ${a.map(num).join(" ")}`);
    },
    set(t, prop: string, v: unknown) {
      t[prop] = v;
      log.text(`${name}.${prop}= ${num(v)}`);
      return true;
    },
  });
  return canvas;
};

/** Seeded Math.random (mulberry32). */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Frame gaps in ms, one per frame. */
const every = (ms: number, n = 90) => Array.from({ length: n }, () => ms);

type Box = { x: number; y: number; w: number; h: number };
/**
 * Runs a cue over these frame gaps. By default it shows the box and moves it at frame 45;
 * `shows` scripts it instead (frame → box, or null to let go), and `hashFrom` hashes only
 * from that frame on.
 */
const run = (style: CueStyle, box: Box, gaps = every(16.7), moveAt = 45, reduced = false, shows?: Map<number, Box | null>, hashFrom = 0, page?: string) => {
  const log = hasher();
  let draws = 0;
  const drawnAt: number[] = [];
  let canvases = 0;
  let frameNo = 0;
  const doc = { createElement: () => recordingCanvas(log, `c${canvases++}`, () => { draws++; drawnAt.push(frameNo); }), body: page ? {} : undefined };
  let pending: ((t: number) => void) | null = null;
  let now = 1000;
  const win = {
    requestAnimationFrame: (f: (t: number) => void) => { pending = f; return 1; },
    cancelAnimationFrame: () => { pending = null; },
    performance: { now: () => now },
    devicePixelRatio: 2,
    matchMedia: () => ({ matches: reduced }),
    ...(page ? { getComputedStyle: () => ({ backgroundColor: page, colorScheme: "normal" }) } : {}),
  };
  const root = { ownerDocument: doc, appendChild: () => {} } as unknown as Node & ParentNode;
  vi.spyOn(Math, "random").mockImplementation(seeded(7));
  const cue = createCue(root, { style, win: win as unknown as Window });
  if (!shows) cue.show(box);
  for (const [i, gap] of gaps.entries()) {
    frameNo = i;
    now += gap;
    if (i === hashFrom && i > 0) log.restart();
    if (shows?.has(i)) cue.show(shows.get(i)!);
    if (!shows && i === moveAt) cue.show({ ...box, x: box.x + 40 }); // the target moves: the cue travels
    const f = pending as ((t: number) => void) | null;
    pending = null;
    f?.(now);
  }
  cue.destroy();
  return { hash: log.value, draws, drawnAt };
};

afterEach(() => { vi.restoreAllMocks(); });

describe("the grab cue's look is pinned", () => {
  const word = { x: 200, y: 300, w: 60, h: 18 };
  const heading = { x: 100, y: 120, w: 260, h: 40 };
  const expected: Record<string, Record<CueStyle, string>> = {
    // Liquid v2 (2026-12-30) moved every field look: the field's margin now covers its whole surface.
    // 2026-12-31: gems set in, the beam's bounces by distance (a 40 px move goes straight), ghost and ice.
    word: { all: "e72bad87", liquid: "36d7e3c0", fireflies: "76f4a7a5", glints: "398e2649", pool: "429db8d8", fire: "9e7d0a2e", drip: "e44b4cdc", bubble: "1fff63b5", clouds: "d6222bd3", confetti: "40fc57cb", gems: "61537570", party: "9a7550c2", smoke: "7ddb0872", slime: "e60e357c", magic: "821270fd", beam: "0507e8a6", blaze: "d054bd01", bolt: "92c9edb1", ghost: "3cc73b48", ice: "2b34d163" },
    heading: { all: "637b846b", liquid: "37e9f3f2", fireflies: "a29400ef", glints: "debd5025", pool: "833b2d9a", fire: "22e16bf0", drip: "98ca8a41", bubble: "2481ff4b", clouds: "c851dd4f", confetti: "aff74a4e", gems: "a80598a7", party: "2f5ecc39", smoke: "be9858b0", slime: "7304a5a0", magic: "0e05685d", beam: "8264af09", blaze: "abbb2c5b", bolt: "50b8f056", ghost: "628ffdde", ice: "82f72391" },
  };
  for (const [name, box] of [["word", word], ["heading", heading]] as const) {
    for (const style of CUE_STYLES) {
      // 90 frames of a field look over a heading is ~1.5 s here and up to 11 s on the CI runner:
      // the hash is the check, the time isn't (the frame-budget gate measures that in the browser).
      it(`${style} on a ${name}`, () => {
        expect(run(style, box).hash).toBe(expected[name]![style]);
      }, 30_000);
    }
  }
});

describe("under load the cue draws only now and then, and still moves", () => {
  const word = { x: 200, y: 300, w: 60, h: 18 };
  it("draws every frame at 60 fps and at 41 fps", () => {
    expect(run("all", word, every(16.7)).draws).toBe(90);
    expect(run("all", word, every(24.4)).draws).toBe(90);
  });
  it("at 20 fps, draws a still cue every sixth frame, and at once when the target moves", () => {
    const { draws, drawnAt } = run("all", word, every(50), 60);
    expect(draws).toBeLessThanOrEqual(25);
    expect(drawnAt).toContain(60); // the frame the target moved
    for (let i = 1; i < drawnAt.length; i++) if (drawnAt[i]! > 20 && drawnAt[i] !== 60) expect(drawnAt[i]! - drawnAt[i - 1]!).toBeGreaterThanOrEqual(6);
  });
  it("moves under load, unlike reduced motion: held still, fire and drip showed nothing (owner, 2026-12-27)", () => {
    // A cue that already knows the page is loaded: shown, let go and faded, then shown again.
    // Only the second showing is compared (the first frames of the first ran before the
    // smoothed gap crossed the line).
    const shows = new Map<number, Box | null>([[0, word], [20, null], [50, { ...word, y: 340 }], [80, { ...word, y: 380 }]]);
    for (const style of CUE_STYLES) {
      const moving = run(style, word, every(50, 120), -1, false, shows, 50), still = run(style, word, every(50, 120), -1, true, shows, 50);
      expect(moving.draws, style).toBeGreaterThan(0);
      expect(moving.hash, style).not.toBe(still.hash);
    }
    // and at full frame rate the two differ: the comparison can fail
    expect(run("all", word).hash).not.toBe(run("all", word, every(16.7), 45, true).hash);
  });
  it("stays loaded at 41 fps once loaded, and draws every frame again above 50 fps", () => {
    const gaps = [...every(50, 30), ...every(24.4, 30), ...every(16.7, 60)];
    const { drawnAt } = run("all", word, gaps, 1000);
    expect(drawnAt.filter((f) => f >= 30 && f < 60).length).toBeLessThanOrEqual(6);
    expect(drawnAt.filter((f) => f >= 75).length).toBe(45);
  });
});

describe("the default look", () => {
  it("is the iridescent liquid (owner, 2026-12-30), first in the list, so the lab ships it too", () => {
    const root = { ownerDocument: { createElement: () => recordingCanvas(hasher(), "c", () => {}) }, appendChild: () => {} } as unknown as Node & ParentNode;
    const win = { requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, performance: { now: () => 0 }, devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
    expect(createCue(root, { win: win as unknown as Window }).style).toBe("liquid");
    expect(CUE_STYLES[0]).toBe("liquid");
  });
});

describe("the film colour", () => {
  it("is the same as ((h % 1) + 1) % 1 into the five colours, for every finite h", () => {
    const FILM = [[255, 110, 180], [150, 120, 255], [80, 180, 255], [80, 220, 160], [255, 190, 60]] as const;
    const before = (h: number) => {
      const s = (((h % 1) + 1) % 1) * 5, i = Math.floor(s) % 5, j = (i + 1) % 5, u = s - Math.floor(s);
      return [0, 1, 2].map((c) => FILM[i]![c]! + (FILM[j]![c]! - FILM[i]![c]!) * u);
    };
    let seed = 1;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const hs = [0, -0, 1, -1, 0.5, -0.5, 1 - 2 ** -53, -(1 - 2 ** -53), 2 ** -60, -(2 ** -60), 1e9 + 0.3, -1e9 - 0.3];
    for (let i = 0; i < 100_000; i++) hs.push((rnd() - 0.5) * 10 ** (rnd() * 8 - 3));
    const wrong = hs.filter((h) => { const a = before(h), b = [...film(h)]; return !a.every((v, k) => Object.is(v, b[k])); });
    expect(wrong).toEqual([]);
    // Not a number fails as it did before (there's no colour to read), not with a wrong colour.
    for (const h of [NaN, Infinity, -Infinity]) expect(() => film(h)).toThrow();
  });
});

describe("liquid v2 (owner, 2026-12-30)", () => {
  type Img = { width: number; height: number; data: Uint8ClampedArray };
  /** A cue on canvases that keep what was drawn: the main canvas's place, the field's images and where they went. */
  const capture = (frames: number, script: (i: number, cue: ReturnType<typeof createCue>) => void) => {
    const made: { style: Record<string, string>; draws: { x: number; y: number; w: number; h: number }[]; img: Img | null }[] = [];
    const doc = {
      createElement: () => {
        const c = { width: 300, height: 150, className: "", style: {} as Record<string, string>, setAttribute: () => {}, remove: () => {}, draws: [] as { x: number; y: number; w: number; h: number }[], img: null as Img | null, getContext: () => ctx };
        const ctx = new Proxy({} as Record<string, unknown>, {
          get(t, p: string) {
            if (p in t) return t[p];
            if (p === "createImageData") return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
            if (p === "putImageData") return (img: Img) => { c.img = { ...img, data: img.data.slice() }; };
            if (p === "drawImage") return (_s: unknown, x: number, y: number, w: number, h: number) => { c.draws.push({ x, y, w, h }); };
            if (p === "createRadialGradient" || p === "createLinearGradient") return () => ({ addColorStop: () => {} });
            return () => {};
          },
          set(t, p: string, v) { t[p] = v; return true; },
        });
        made.push(c);
        return c;
      },
    };
    let pending: ((t: number) => void) | null = null, now = 1000;
    const win = { requestAnimationFrame: (f: (t: number) => void) => { pending = f; return 1; }, cancelAnimationFrame: () => {}, performance: { now: () => now }, devicePixelRatio: 2, matchMedia: () => ({ matches: false }) };
    const root = { ownerDocument: doc, appendChild: () => {} } as unknown as Node & ParentNode;
    const cue = createCue(root, { style: "liquid", win: win as unknown as Window });
    const frames_: { region: { x: number; y: number; w: number; h: number }; field: { x: number; y: number; w: number; h: number } | undefined; head: { x: number; y: number; w: number; h: number } | undefined; img: Img | null }[] = [];
    for (let i = 0; i < frames; i++) {
      script(i, cue);
      now += 16.7;
      const el = made[0]!, f = pending as ((t: number) => void) | null;
      pending = null;
      el.draws = [];
      f?.(now);
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform ?? "");
      frames_.push({ region: { x: Number(m?.[1]), y: Number(m?.[2]), w: parseFloat(el.style.width ?? "0"), h: parseFloat(el.style.height ?? "0") }, field: el.draws.at(-1), head: el.draws[0], img: made[1]?.img ?? null });
    }
    cue.destroy();
    return frames_;
  };

  it("a new target picked mid-hop: magic smoke flies on from where it had got to (owner, 2026-12-30)", () => {
    const a = { x: 60, y: 300, w: 60, h: 18 }, c = { x: 660, y: 300, w: 60, h: 18 }, d = { x: 360, y: 120, w: 60, h: 18 };
    const out = capture(130, (i, cue) => { if (i === 0) { cue.setStyle("magic"); cue.show(a); } if (i === 60) cue.show(c); if (i === 75) cue.show(d); });
    // The head of the smoke (its first puff) never jumps more than a fast flight's step in a frame.
    let worst = 0;
    for (let i = 61; i < 130; i++) {
      const p = out[i - 1]!.head, q = out[i]!.head;
      if (p && q) worst = Math.max(worst, Math.hypot(q.x + q.w / 2 - p.x - p.w / 2, q.y + q.h / 2 - p.y - p.h / 2));
    }
    expect(worst).toBeLessThan(40);
  });

  it("a single letter's liquid is never cut off by its canvas", () => {
    const letter = { x: 300, y: 200, w: 7, h: 18 };
    const out = capture(120, (i, cue) => { if (i === 0) cue.show(letter); });
    let seen = 0;
    for (const { region: r, field: d, img } of out) {
      if (!d || !img) continue;
      seen++;
      // Nothing reaches the field's own edge (it was cut there: "the edges are cut off by like mask").
      let edge = 0;
      for (let x = 0; x < img.width; x++) edge = Math.max(edge, img.data[x * 4 + 3]!, img.data[((img.height - 1) * img.width + x) * 4 + 3]!);
      for (let y = 0; y < img.height; y++) edge = Math.max(edge, img.data[y * img.width * 4 + 3]!, img.data[(y * img.width + img.width - 1) * 4 + 3]!);
      expect(edge).toBe(0);
      expect(d.x).toBeGreaterThanOrEqual(r.x);
      expect(d.y).toBeGreaterThanOrEqual(r.y);
      expect(d.x + d.w).toBeLessThanOrEqual(r.x + r.w);
      expect(d.y + d.h).toBeLessThanOrEqual(r.y + r.h);
    }
    expect(seen).toBeGreaterThan(100);
  });

  it("on a far target the droplets part, then come back together, easing out and in (owner, 2026-12-30)", () => {
    const from = { x: 100, y: 300, w: 60, h: 18 }, to = { x: 760, y: 420, w: 80, h: 18 };
    const out = capture(150, (i, cue) => { if (i === 0) cue.show(from); if (i === 60) cue.show(to); });
    const f = (i: number) => out[i]!.field!;
    // Eased out of the old word: in its first frames the liquid has barely moved (at an even
    // speed its leading droplets would go ~17 px a frame).
    expect(Math.abs(f(63).x + f(63).w - (f(60).x + f(60).w))).toBeLessThan(4);
    // Parted on the way: at some moment the droplets string out across most of the way (670 px).
    expect(Math.max(...out.slice(70, 120).map((o) => o.field?.w ?? 0))).toBeGreaterThan(330);
    // Eased into the new one: a few frames before the slowest droplet lands it is nearly there
    // (at an even speed it would still be ~70 px out), and it settles round the word.
    const end = f(149);
    expect(Math.abs(f(132).x - end.x) + Math.abs(f(132).w - end.w)).toBeLessThan(40);
    expect(end.x).toBeLessThan(to.x);
    expect(end.x + end.w).toBeGreaterThan(to.x + to.w);
    // Settled round it, not left strung out (330 px and more): the filled liquid and its field's
    // reach come to about 100 px over the word's width.
    expect(end.w).toBeLessThan(to.w + 120);
  });

  it("the bubble crosses whole, it doesn't part (owner, 2026-12-30)", () => {
    const from = { x: 100, y: 300, w: 60, h: 18 }, to = { x: 760, y: 420, w: 80, h: 18 };
    const out = capture(150, (i, cue) => { if (i === 0) { cue.setStyle("bubble"); cue.show(from); } if (i === 60) cue.show(to); });
    let widest = 0;
    for (let i = 62; i < 120; i++) widest = Math.max(widest, out[i]!.field?.w ?? 0);
    // The liquid's droplets spread over 330 px on this flight; the bubble stays about its own size.
    expect(widest).toBeGreaterThan(0);
    expect(widest).toBeLessThan(to.w + 200);
  });

  it("on a dark page the light looks drop their halos and deeper colours (owner, 2026-12-30)", () => {
    const word = { x: 200, y: 300, w: 60, h: 18 };
    for (const style of ["glints", "bolt", "beam"] as const) {
      const white = run(style, word, every(16.7), 45, false, undefined, 0, "rgb(255, 255, 255)").hash;
      const dark = run(style, word, every(16.7), 45, false, undefined, 0, "rgb(16, 20, 28)").hash;
      // A white page is drawn as no page read at all; a dark one is drawn differently.
      expect(white).toBe(run(style, word).hash);
      expect(dark).not.toBe(white);
    }
  });

  it("every blob look lies in front of the word (owner, 2026-12-30: \"the cue should be in the front\")", () => {
    const word = { x: 200, y: 200, w: 90, h: 20 };
    const over = (style: CueStyle) => {
      const out = capture(80, (i, cue) => { if (i === 0) { cue.setStyle(style); cue.show(word); } });
      const { img, field: d } = out.at(-1)!, px = d!.w / img!.width;
      const gx = Math.round((word.x + word.w / 2 - d!.x) / px), gy = Math.round((word.y + word.h / 2 - d!.y) / px);
      return img!.data[(gy * img!.width + gx) * 4 + 3]! / 255;
    };
    expect(over("liquid")).toBeGreaterThan(0.1);
    expect(over("slime")).toBeGreaterThan(0.3);
    expect(over("bubble")).toBeGreaterThan(0.05);
    // The cloud is painted on its own canvas and laid over the page whole: over the word too.
    const cloud = capture(80, (i, cue) => { if (i === 0) { cue.setStyle("clouds"); cue.show(word); } }).at(-1)!.field!;
    expect(cloud.x).toBeLessThan(word.x); expect(cloud.y).toBeLessThan(word.y);
    expect(cloud.x + cloud.w).toBeGreaterThan(word.x + word.w); expect(cloud.y + cloud.h).toBeGreaterThan(word.y + word.h);
  });

  it("a big target's edge is as crisp as a word's: it rises from clear to full within a few pixels", () => {
    const block = { x: 100, y: 100, w: 420, h: 140 };
    const out = capture(80, (i, cue) => { if (i === 0) cue.show(block); });
    const { img, field: d } = out.at(-1)!;
    const px = d!.w / img!.width; // document px per field cell
    // Along the row through the block's middle, from the left edge inwards.
    const row = Math.round((block.y + block.h / 2 - d!.y) / px), alpha = (gx: number) => img!.data[(row * img!.width + gx) * 4 + 3]! / 255;
    let start = -1, peak = -1;
    for (let gx = 0; gx < img!.width / 2; gx++) {
      if (start < 0 && alpha(gx) > 0.08) start = gx;
      if (start >= 0 && alpha(gx) > 0.5) { peak = gx; break; }
    }
    expect(start).toBeGreaterThanOrEqual(0);
    expect(peak).toBeGreaterThanOrEqual(start);
    expect((peak - start + 1) * px).toBeLessThanOrEqual(4.5);
  });
});

describe("the owner's looks of 2026-12-31: gems, the beam's bounces, the ghost and ice", () => {
  type Call = { f: string; a: number[] };
  /** A cue whose canvas logs every call with its numbers, frame by frame; `obstacles` are the lines it may bounce off. */
  const trace = (style: CueStyle, frames: number, script: (i: number, cue: ReturnType<typeof createCue>) => void, obstacles?: () => readonly CueObstacle[]) => {
    const out: { calls: Call[]; shown: boolean; at: [number, number] }[] = [];
    let calls: Call[] = [];
    const el = { width: 300, height: 150, className: "", style: {} as Record<string, string>, setAttribute: () => {}, remove: () => {}, getContext: () => ctx };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(t, p: string) {
        if (p in t) return t[p];
        if (p === "createImageData") return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        if (p === "createRadialGradient" || p === "createLinearGradient") return (...a: number[]) => { calls.push({ f: p, a }); return { addColorStop: () => {} }; };
        return (...a: unknown[]) => { calls.push({ f: p, a: a.filter((v): v is number => typeof v === "number") }); };
      },
      set(t, p: string, v) { t[p] = v; return true; },
    });
    const doc = { createElement: () => el };
    let pending: ((t: number) => void) | null = null, now = 1000;
    const win = { requestAnimationFrame: (f: (t: number) => void) => { pending = f; return 1; }, cancelAnimationFrame: () => {}, performance: { now: () => now }, devicePixelRatio: 1, matchMedia: () => ({ matches: false }), innerWidth: 1000, innerHeight: 800, scrollX: 0, scrollY: 0 };
    const root = { ownerDocument: doc, appendChild: () => {} } as unknown as Node & ParentNode;
    vi.spyOn(Math, "random").mockImplementation(seeded(11));
    const cue = createCue(root, { style, win: win as unknown as Window, ...(obstacles ? { obstacles } : {}) });
    for (let i = 0; i < frames; i++) {
      script(i, cue);
      now += 16.7;
      calls = [];
      const f = pending as ((t: number) => void) | null;
      pending = null;
      f?.(now);
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style["transform"] ?? "");
      out.push({ calls, shown: el.style["display"] === "block" && !!f, at: [Number(m?.[1]), Number(m?.[2])] });
    }
    cue.destroy();
    return out;
  };
  const word = { x: 300, y: 400, w: 60, h: 18 };

  it("bounces by distance: none when near, once in the middle, twice when far, now and then three times on a long way", () => {
    expect(bouncesFor(100, 0)).toBe(0);
    expect(bouncesFor(149, 0.9)).toBe(0);
    expect(bouncesFor(150, 0.9)).toBe(1);
    expect(bouncesFor(499, 0)).toBe(1);
    expect(bouncesFor(600, 0)).toBe(2);
    expect(bouncesFor(800, 0.5)).toBe(2);
    expect(bouncesFor(800, 0.1)).toBe(3);
  });

  it("sets five gems: one at each corner, inside the box, and a larger one in the middle", () => {
    const spots = gemSpots(word);
    expect(spots).toHaveLength(5);
    for (const [x, y, r] of spots.slice(0, 4)) {
      expect(x).toBeGreaterThan(word.x); expect(x).toBeLessThan(word.x + word.w);
      expect(y).toBeGreaterThan(word.y); expect(y).toBeLessThan(word.y + word.h);
      expect(r * 2).toBeGreaterThanOrEqual(7); expect(r * 2).toBeLessThanOrEqual(14);
    }
    expect(spots[4]![2]).toBeGreaterThan(spots[0]![2]);
    expect(spots[4]![0]).toBe(word.x + word.w / 2);
    // A heading's stones are bigger than a word's, but never past 14 px.
    expect(gemSpots({ x: 0, y: 0, w: 400, h: 60 })[0]![2] * 2).toBe(14);
  });

  it("the gems sit still while it is highlighted, then pop out and fall when it ends", () => {
    const out = trace("gems", 120, (i, cue) => { if (i === 0) cue.show(word); if (i === 40) cue.show(null); });
    const ys = (k: number) => out[k]!.calls.filter((c) => c.f === "moveTo").map((c) => c.a[1]!);
    // Still: the stones' outlines are drawn in the same places frame after frame (glints aside).
    const still = (k: number) => out[k]!.calls.filter((c) => c.f === "moveTo").slice(0, 10).map((c) => c.a.map((v) => Math.round(v)).join(","));
    expect(still(30)).toEqual(still(36));
    // Once let go, the stones go on being drawn as the cue fades, and fall below the word.
    expect(out[60]!.shown).toBe(true);
    expect(Math.max(...ys(70))).toBeGreaterThan(word.y + word.h + 10);
    // And all is gone once they have fallen.
    expect(out[119]!.shown).toBe(false);
  });

  it("a gems target that moves on pops the old stones and sets new ones", () => {
    const next = { ...word, x: word.x + 200 };
    const out = trace("gems", 70, (i, cue) => { if (i === 0) cue.show(word); if (i === 40) cue.show(next); });
    const xs = out[50]!.calls.filter((c) => c.f === "moveTo").map((c) => c.a[0]!);
    expect(xs.some((x) => x < word.x + word.w + 30)).toBe(true); // the old ones, flying off
    expect(xs.some((x) => x > next.x)).toBe(true); // the new ones, set in
  });

  /** Lines of text over the top half of the window, in one block. */
  const block = { x: 50, y: 120, w: 900, h: 200 };
  const lines: CueObstacle[] = Array.from({ length: 8 }, (_, i) => ({ x: 50, y: 120 + i * 25, w: 900, h: 18, block }));
  const floods = (out: ReturnType<typeof trace>) => out.some((f) => f.calls.some((c) => c.f === "roundRect" && c.a[2]! > block.w));

  it("the beam bounces off a line of text on a far hop, flashing the word and flooding its block", () => {
    const far = { ...word, x: word.x + 520 };
    const out = trace("beam", 120, (i, cue) => { if (i === 0) cue.show(word); if (i === 30) cue.show(far); }, () => lines);
    expect(floods(out)).toBe(true);
  });

  it("the beam goes straight on a near hop: no bounce, nothing flooded", () => {
    const near = { ...word, x: word.x + 100 };
    const out = trace("beam", 120, (i, cue) => { if (i === 0) cue.show(word); if (i === 30) cue.show(near); }, () => lines);
    expect(floods(out)).toBe(false);
  });

  it("the ghost seeps in from beside the target, then holds it", () => {
    const out = trace("ghost", 200, (i, cue) => { if (i === 0) cue.show(word); });
    // At first the canvas reaches up and left to the wisp; later only the target's own reach.
    expect(out[3]!.at[0]).toBeLessThan(word.x - 45);
    expect(out[199]!.at[0]).toBeGreaterThan(word.x - 45);
    expect(out[199]!.calls.some((c) => c.f === "roundRect")).toBe(true);
  });

  it("ice frosts over from the left, then covers the whole target", () => {
    const out = trace("ice", 40, (i, cue) => { if (i === 0) cue.show(word); });
    const clipW = (k: number) => out[k]!.calls.find((c) => c.f === "rect")!.a[2]!;
    expect(clipW(2)).toBeLessThan(word.w * 0.6);
    expect(clipW(39)).toBeGreaterThan(word.w);
  });
});
