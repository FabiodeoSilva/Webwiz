// The grab cue's pixels are pinned (B2's six looks, chosen by the owner after playtesting):
// a recording canvas logs every draw call and every pixel the field puts, over 90 frames,
// for each look, with a seeded Math.random. A change that makes the cue cheaper must
// keep these hashes; a change to how it looks updates them on purpose.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCue, CUE_STYLES, film, type CueStyle } from "../src/cue.js";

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
const run = (style: CueStyle, box: Box, gaps = every(16.7), moveAt = 45, reduced = false, shows?: Map<number, Box | null>, hashFrom = 0) => {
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
  const expected: Record<string, Record<CueStyle, string>> = {
    word: { all: "dacdc0eb", liquid: "cf2397d1", fireflies: "14aa2013", pool: "9ab436d1", fire: "7aba5608", drip: "d3025b71" },
    heading: { all: "f54724fa", liquid: "542cbb37", fireflies: "cfb1ff37", pool: "d015310d", fire: "fe454529", drip: "df3c1703" },
  };
  for (const [name, box] of [["word", word], ["heading", heading]] as const) {
    for (const style of CUE_STYLES) {
      it(`${style} on a ${name}`, () => {
        expect(run(style, box).hash).toBe(expected[name]![style]);
      });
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
