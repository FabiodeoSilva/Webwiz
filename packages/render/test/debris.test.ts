import { describe, expect, it } from "vitest";
import { DEBRIS_LIMITS, createDebrisRenderer, planDebrisSurface, validateDebris, visibleDebris, fullyCoveredDebris, type DebrisAtom, type DebrisViewport } from "../src/debris.js";
import type { DocumentLayer } from "../src/document-layer.js";

const viewport: DebrisViewport = { x: 0, y: 102400, width: 1280, height: 800, dpr: 2 };
const atom = (patch: Partial<DebrisAtom> = {}): DebrisAtom => ({
  id: "a", x: 80, y: viewport.y + 100, w: 40, h: 16, angle: 0, text: "word",
  style: { family: "sans-serif", sizePx: 14, weight: 400, italic: false, color: "#123456" },
  ...patch,
});

describe("debris surface budget", () => {
  it("depends on viewport size, not how far down an article Jay is", () => {
    const a = planDebrisSurface(viewport);
    const b = planDebrisSurface({ ...viewport, y: viewport.y + 10_000_000 });
    expect([a.width, a.height, a.pixelWidth, a.pixelHeight]).toEqual([b.width, b.height, b.pixelWidth, b.pixelHeight]);
    expect(b.y).toBeGreaterThan(a.y);
  });
  it("covers the viewport and full tile overscan across zoom, dimensions and scroll positions", () => {
    for (const width of [1, 320, 1280, 3840, 100_000]) {
      for (const height of [1, 640, 2160, 100_000]) {
        for (const dpr of [0.5, 1, 1.25, 2, 4, 16]) {
          for (const x of [-130, 0, 127, 128, 100_031]) {
            const v = { ...viewport, x, y: x * 30, width, height, dpr };
            const s = planDebrisSurface(v), margin = DEBRIS_LIMITS.tilePx;
            expect(s.x).toBeLessThanOrEqual(x - margin);
            expect(s.y).toBeLessThanOrEqual(v.y - margin);
            expect(s.x + s.width).toBeGreaterThanOrEqual(x + width + margin);
            expect(s.y + s.height).toBeGreaterThanOrEqual(v.y + height + margin);
            expect(s.pixelWidth).toBeLessThanOrEqual(DEBRIS_LIMITS.maxBackingSide);
            expect(s.pixelHeight).toBeLessThanOrEqual(DEBRIS_LIMITS.maxBackingSide);
            expect(s.pixelWidth * s.pixelHeight).toBeLessThanOrEqual(DEBRIS_LIMITS.maxBackingPixels);
          }
        }
      }
    }
  });
  it("keeps dimensions and origin stable inside a tile, and only origin moves across tiles", () => {
    const a = planDebrisSurface(viewport), b = planDebrisSurface({ ...viewport, x: 127 }), c = planDebrisSurface({ ...viewport, x: 128 });
    expect(b).toEqual(a);
    expect(c.x - a.x).toBe(DEBRIS_LIMITS.tilePx);
    expect(c.pixelWidth).toBe(a.pixelWidth);
    expect(c.pixelHeight).toBe(a.pixelHeight);
  });
  it("refuses unusable geometry", () => {
    for (const bad of [{ width: 0 }, { height: -1 }, { dpr: NaN }, { x: Infinity }]) {
      expect(() => planDebrisSurface({ ...viewport, ...bad })).toThrow();
    }
  });
  it("only fully covered rotated rectangles can relinquish their native DOM view", () => {
    const s = planDebrisSurface(viewport);
    const edge = atom({ x: s.x + 10, y: viewport.y + 100, w: 4, h: 40 });
    expect(fullyCoveredDebris(edge, s)).toBe(true);
    expect(fullyCoveredDebris({ ...edge, angle: Math.PI / 2 }, s)).toBe(false);
    expect(fullyCoveredDebris({ ...edge, y: s.y - 10 }, s)).toBe(false);
  });
  it("culls by the rotated box without dropping an edge contact", () => {
    const s = planDebrisSurface(viewport);
    const a = atom({ x: s.x - 10, y: s.y + 100, w: 4, h: 40 });
    expect(visibleDebris(a, s)).toBe(false);
    expect(visibleDebris({ ...a, angle: Math.PI / 2 }, s)).toBe(true);
    expect(visibleDebris({ ...a, x: s.x - 2 }, s)).toBe(true);
  });
});

describe("debris identity and budgets", () => {
  it("accepts every slot and rejects one extra rather than drawing invisibly", () => {
    const full = Array.from({ length: DEBRIS_LIMITS.maxAtoms }, (_, i) => atom({ id: String(i) }));
    validateDebris(full);
    expect(() => validateDebris([...full, atom({ id: "extra" })])).toThrow();
  });
  it("rejects duplicates and non-finite or missing paint data", () => {
    expect(() => validateDebris([atom(), atom()])).toThrow();
    for (const bad of [{ w: -1 }, { angle: NaN }, { text: "" }, { text: "x".repeat(201) }]) {
      expect(() => validateDebris([atom(bad)])).toThrow();
    }
  });
});

/** Minimal instrumented canvas, not a browser. All layout access would fail. */
function rig(onFault?: (error: Error) => void) {
  let contextLost = false;
  const listeners = new Map<string, (event: Event) => void>();
  const calls: string[] = [];
  const transforms: number[][] = [];
  let width = 300, height = 150, writes = 0, mounts = 0, removed = 0;
  const backingAreas: number[] = [];
  const paint: { font: string; fillStyle: string; direction: string; text: string }[] = [];
  const context = {
    font: "", fillStyle: "", direction: "", textAlign: "", textBaseline: "",
    isContextLost: () => contextLost,
    setTransform(...args: number[]) { transforms.push(args); },
    clearRect() { calls.push("clear"); }, save() { calls.push("save"); }, restore() { calls.push("restore"); },
    translate() {}, rotate() {}, beginPath() {}, rect() {}, clip() {},
    fillText(text: string) { paint.push({ font: this.font, fillStyle: this.fillStyle, direction: this.direction, text }); },
  };
  const canvas = {
    get width() { return width; }, set width(value: number) { width = value; writes++; backingAreas.push(width * height); },
    get height() { return height; }, set height(value: number) { height = value; writes++; backingAreas.push(width * height); },
    style: {}, className: "", setAttribute() {}, getContext: () => context,
    addEventListener(name: string, listener: (event: Event) => void) { listeners.set(name, listener); },
    removeEventListener(name: string) { listeners.delete(name); },
    remove() { removed++; },
    getBoundingClientRect() { throw new Error("layout read"); },
  };
  const layer = { root: { ownerDocument: { createElement: () => canvas }, firstChild: null, insertBefore: () => { mounts++; } } } as unknown as DocumentLayer;
  return { renderer: createDebrisRenderer(layer, onFault), calls, transforms, paint, backingAreas, mounted: () => mounts, writes: () => writes, removed: () => removed,
    lose(syntheticEvent: boolean) {
      contextLost = true;
      if (syntheticEvent) listeners.get("contextlost")?.({ currentTarget: canvas } as unknown as Event);
    },
    listenerCount: () => listeners.size,
  };
}

describe("debris canvas lifetime (instrumented context)", () => {
  it("is lazy, paints every visible identity in order, culls, and releases when empty", () => {
    const r = rig();
    expect(r.renderer.draw(viewport, []).drawn).toBe(0);
    expect(r.mounted()).toBe(0);
    const frame = [atom(), atom({ id: "b", text: "ب", style: { ...atom().style, dir: "rtl" } }), atom({ id: "c", y: -10000 })];
    expect(r.renderer.draw(viewport, frame)).toMatchObject({ submitted: 3, drawn: 2, offscreen: 1, reallocations: 1 });
    expect(r.paint.map((p) => [p.text, p.direction])).toEqual([["word", "ltr"], ["ب", "rtl"]]);
    expect(r.mounted()).toBe(1);
    expect(r.calls.filter((x) => x === "save")).toHaveLength(2);
    expect(r.calls.filter((x) => x === "restore")).toHaveLength(2);
    const n = r.writes();
    r.renderer.draw({ ...viewport, x: 128 }, frame);
    expect(r.writes()).toBe(n);
    expect(r.mounted()).toBe(1);
    // A far native scroll hides the canvas, but does not retire live atoms or
    // churn the backing. Returning draws the same identities.
    expect(r.renderer.draw({ ...viewport, y: 0 }, frame.slice(0, 2)).drawn).toBe(0);
    expect(r.removed()).toBe(0);
    expect(r.renderer.draw(viewport, frame).drawn).toBe(2);
    expect(r.writes()).toBe(n);
    expect(r.renderer.draw(viewport, []).backingPixels).toBe(0);
    expect(r.removed()).toBe(1);
    r.renderer.destroy();
    r.renderer.destroy();
    expect(r.removed()).toBe(1);
    expect(() => r.renderer.draw(viewport, frame)).toThrow();
  });
  it("clears in backing pixels then transforms from document coordinates", () => {
    const r = rig(), s = planDebrisSurface(viewport);
    r.renderer.draw(viewport, [atom()]);
    expect(r.transforms).toEqual([[1, 0, 0, 1, 0, 0], [s.scaleX, 0, 0, s.scaleY, -s.x * s.scaleX, -s.y * s.scaleY]]);
    expect(r.calls[0]).toBe("clear");
  });
  it("caps even intermediate canvas allocations during a drastic aspect change", () => {
    const r = rig();
    r.renderer.draw({ ...viewport, width: 128, height: 7000 }, [atom()]);
    r.renderer.draw({ ...viewport, width: 7000, height: 128 }, [atom()]);
    r.renderer.draw({ ...viewport, width: 128, height: 7000 }, [atom()]);
    expect(Math.max(...r.backingAreas)).toBeLessThanOrEqual(DEBRIS_LIMITS.maxBackingPixels);
  });
  it("clear releases pixels and context-loss listener; the painter can remount after pause", () => {
    const r = rig();
    r.renderer.draw(viewport, [atom()]);
    expect(r.listenerCount()).toBe(1);
    expect(r.renderer.clear()).toMatchObject({ drawn: 0, backingPixels: 0 });
    expect(r.listenerCount()).toBe(0);
    expect(r.removed()).toBe(1);
    expect(r.renderer.draw(viewport, [atom()]).drawn).toBe(1);
    expect(r.mounted()).toBe(2);
    r.renderer.destroy();
    expect(r.listenerCount()).toBe(0);
  });
  it("context-loss event notifies the owner, and silent loss cannot paint as if valid", () => {
    const errors: Error[] = [];
    const r = rig((error) => errors.push(error));
    r.renderer.draw(viewport, [atom()]);
    r.lose(true);
    expect(errors.map((error) => error.message)).toEqual(["debris Canvas2D context lost"]);
    expect(() => r.renderer.draw(viewport, [atom()])).toThrow();
    r.renderer.destroy();
    expect(r.listenerCount()).toBe(0);
    const silent = rig();
    silent.renderer.draw(viewport, [atom()]);
    silent.lose(false);
    expect(() => silent.renderer.draw(viewport, [atom()])).toThrow();
    silent.renderer.destroy();
  });
  it("fails before any canvas mutation on an invalid frame", () => {
    const r = rig();
    expect(() => r.renderer.draw(viewport, [atom(), atom()])).toThrow();
    expect(r.mounted()).toBe(0);
    expect(r.writes()).toBe(0);
  });
});
