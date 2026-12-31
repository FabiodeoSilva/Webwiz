// The grab cue's pixels are pinned (B2's six looks, chosen by the owner after playtesting):
// a recording canvas logs every draw call and every pixel the field puts, over 90 frames,
// for each look, with a seeded Math.random. A change that makes the cue cheaper must
// keep these hashes; a change to how it looks updates them on purpose.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCue, CUE_STYLES, film, type CueInk, type CueStyle } from "../src/cue.js";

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
      if (prop === "measureText") return (s: string) => { log.text(`${name}.measureText ${s}`); return { width: s.length * 8 }; };
      if (prop === "getImageData") return (x: number, y: number, w: number, h: number) => {
        log.text(`${name}.getImageData ${x} ${y} ${w} ${h}`);
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 3; i < data.length; i += 8) data[i] = 255; // every other pixel ink
        return { width: w, height: h, data };
      };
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
const run = (style: CueStyle, box: Box | (Box & { ink: CueInk }), gaps = every(16.7), moveAt = 45, reduced = false, shows?: Map<number, Box | null>, hashFrom = 0) => {
  const log = hasher();
  let draws = 0;
  const drawnAt: number[] = [];
  let canvases = 0;
  let frameNo = 0;
  const doc = { createElement: () => recordingCanvas(log, `c${canvases++}`, () => { draws++; drawnAt.push(frameNo); }) };
  let pending: ((t: number) => void) | null = null;
  let now = 1000;
  const win = {
    requestAnimationFrame: (f: (t: number) => void) => { pending = f; return 1; },
    cancelAnimationFrame: () => { pending = null; },
    performance: { now: () => now },
    devicePixelRatio: 2,
    matchMedia: () => ({ matches: reduced }),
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
  // The first six's hashes are unchanged since B2: adding the lift looks didn't touch them.
  const FIRST = ["all", "liquid", "fireflies", "pool", "fire", "drip"] as const;
  const expected: Record<string, Record<typeof FIRST[number], string>> = {
    word: { all: "dacdc0eb", liquid: "cf2397d1", fireflies: "14aa2013", pool: "9ab436d1", fire: "7aba5608", drip: "d3025b71" },
    heading: { all: "f54724fa", liquid: "542cbb37", fireflies: "cfb1ff37", pool: "d015310d", fire: "fe454529", drip: "df3c1703" },
  };
  for (const [name, box] of [["word", word], ["heading", heading]] as const) {
    for (const style of FIRST) {
      it(`${style} on a ${name}`, () => {
        expect(run(style, box).hash).toBe(expected[name]![style]);
      });
    }
  }
});

describe("the lift looks (owner, 2026-12-30)", () => {
  const ink: CueInk = { text: "toaster", font: "normal 400 16px serif", color: "rgb(32, 33, 34)", paper: "rgb(255, 255, 255)" };
  const word = { x: 200, y: 300, w: 56, h: 18, ink };
  const LIFT = ["glitter", "sparkle", "chromatic", "shine", "micro", "rgb", "loose", "negative"] as const;
  const pinned: Record<typeof LIFT[number], string> = { glitter: "05aa0b57", sparkle: "16a1e450", chromatic: "7ae58c2d", shine: "1fa10909", micro: "e30c432b", rgb: "f649248f", loose: "dd28134f", negative: "4b0fe65a" };
  it("the default (the iridescent liquid) first, then the ribbon looks, then the lift looks, then the rest of the first six", () => {
    expect(CUE_STYLES).toEqual(["liquid", ...RIBBONS, ...LIFT, "all", "fireflies", "pool", "fire", "drip"]);
  });
  for (const style of LIFT) {
    it(`${style} on a word is pinned, and differs with no text to redraw (an image)`, () => {
      const withInk = run(style, word), bare = run(style, { x: 200, y: 300, w: 56, h: 18 });
      expect(withInk.hash).toBe(pinned[style]);
      expect(withInk.draws).toBeGreaterThanOrEqual(90); // every frame (the skin canvas's clears count too)
      if (style !== "negative") expect(bare.hash).not.toBe(withInk.hash);
    });
  }
  it("the lifted word is our copy of its text, over our copy of its paper; a wrapped link's text (too long for its box) isn't drawn", () => {
    const log: string[] = [];
    const doc = { createElement: () => ({ width: 300, height: 150, className: "", style: {}, setAttribute: () => {}, remove: () => {}, getContext: () => new Proxy({}, { get: (_t, p: string) => p === "measureText" ? (s: string) => ({ width: s.length * 8 }) : p === "createRadialGradient" || p === "createLinearGradient" ? () => ({ addColorStop: () => {} }) : p === "getImageData" ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : (...a: unknown[]) => { if (p === "fillText" || p === "fillRect") log.push(`${p} ${String(a[0])}`); }, set: (_t, p: string, v) => { if (p === "fillStyle") log.push(`fill ${String(v)}`); return true; } }) }) };
    let pending: ((t: number) => void) | null = null, now = 1000;
    const win = { requestAnimationFrame: (f: (t: number) => void) => { pending = f; return 1; }, cancelAnimationFrame: () => {}, performance: { now: () => now }, devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
    const cue = createCue({ ownerDocument: doc, appendChild: () => {} } as unknown as Node & ParentNode, { style: "sparkle", win: win as unknown as Window });
    cue.show(word);
    for (let i = 0; i < 5; i++) { now += 16.7; const f = pending as ((t: number) => void) | null; pending = null; f?.(now); }
    expect(log).toContain("fill rgb(255, 255, 255)");
    expect(log).toContain("fillText toaster");
    log.length = 0;
    cue.show({ ...word, ink: { ...ink, text: "a toaster that wraps onto the next line" } });
    for (let i = 0; i < 5; i++) { now += 16.7; const f = pending as ((t: number) => void) | null; pending = null; f?.(now); }
    expect(log.some((l) => l.startsWith("fillText"))).toBe(false);
    cue.destroy();
  });
});

const RIBBONS = ["ribbonmixchunky", "ribbonmix", "ribbon", "ribbonmicro", "ribbonloopy", "ribbonconstrict", "ribbonconstrictv", "ribbonconstricttie", "ribbondual"] as const;
describe("the ribbon looks (owner, 2026-12-30)", () => {
  const ink: CueInk = { text: "toaster", font: "normal 400 16px serif", color: "rgb(32, 33, 34)", paper: "rgb(255, 255, 255)" };
  const word = { x: 200, y: 300, w: 56, h: 18, ink };
  const block = { x: 100, y: 120, w: 420, h: 84 };
  // Shown on a word, then a block (a flight, and the constrictor coils round it), then another word 200 px off
  // (it lets go and unwinds; a long hop: it may dive), over 4 s.
  const shows = new Map<number, Box | null>([[0, word], [30, block], [150, { ...word, x: 520, y: 260 }]]), gaps = every(16.7, 240);
  const pinned: Record<typeof RIBBONS[number], string> = { ribbonmixchunky: "a1a3351f", ribbonmix: "35593c13", ribbon: "e1417cbc", ribbonmicro: "2860a21b", ribbonloopy: "5373d004", ribbonconstrict: "82d1eeeb", ribbonconstrictv: "ef10e4e7", ribbonconstricttie: "50fc8c8a", ribbondual: "6bb476fb" };
  for (const style of RIBBONS) {
    it(`${style} flying from a word to a block and on is pinned, draws every frame, and holds still with reduced motion`, () => {
      const moving = run(style, word, gaps, -1, false, shows), still = run(style, word, gaps, -1, true, shows);
      expect(moving.hash).toBe(pinned[style]);
      expect(moving.draws).toBeGreaterThanOrEqual(240);
      expect(still.hash).not.toBe(moving.hash);
    }, 30_000); // two 4 s runs of a ribbon: ~2 s here, past 5 s on a slow runner; the hash is the check, not the time
  }
  it("the ribbon's looks differ from one another (each pin above is its own run's)", () => {
    expect(new Set(Object.values(pinned)).size).toBe(RIBBONS.length);
  });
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

describe("the cue is drawn behind Jay (owner, 12-30: a lifted word or its ribbons covered him)", () => {
  const layer = async () => {
    const { Window } = await import("happy-dom");
    const win = new Window();
    const doc = win.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    return { win, doc, root };
  };
  it("control: with no Jay in the layer, the cue goes at the end", async () => {
    const { win, doc, root } = await layer();
    root.appendChild(doc.createElement("span"));
    const cue = createCue(root, { win: win as unknown as Window });
    expect(root.lastElementChild?.className).toBe("cue");
    cue.destroy();
  });
  it("made after Jay, it goes before him in the layer, so he paints over it", async () => {
    const { win, doc, root } = await layer();
    const jay = doc.createElement("div");
    jay.className = "wizard has-jay";
    root.appendChild(jay);
    const cue = createCue(root, { win: win as unknown as Window });
    expect([...root.children].map((e) => e.className)).toEqual(["cue", "wizard has-jay"]);
    cue.destroy();
  });
});
