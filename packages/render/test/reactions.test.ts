// Hit reactions' pool (ADR-021, decisions 1 and 10). happy-dom has no Web Animations,
// so `animate` is faked: each call returns an animation the test finishes by hand.
import { Window } from "happy-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { createDocumentLayer, createReactions, type DocumentLayer } from "../src/index.js";

type FakeAnimation = { keyframes: Keyframe[]; cancelled: boolean; onfinish: (() => void) | null; cancel(): void };
let layer: DocumentLayer;
let animations: FakeAnimation[];

beforeEach(() => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/X" });
  const doc = win.document as unknown as Document;
  animations = [];
  (win.HTMLElement.prototype as unknown as { animate: unknown }).animate = function (keyframes: Keyframe[]) {
    const a: FakeAnimation = { keyframes, cancelled: false, onfinish: null, cancel() { this.cancelled = true; } };
    animations.push(a);
    return a;
  };
  layer = createDocumentLayer(doc, "ww-1");
});

const box = (x: number) => ({ x, y: 10, w: 50, h: 20 });

describe("hit reactions (ADR-021, decisions 1 and 10)", () => {
  it("makes effect elements as needed, at most the pool's size, and hides each when it ends", () => {
    const r = createReactions(layer, 8, false);
    r.play(box(0), "paper");
    r.play(box(100), "glass");
    expect(r.count()).toBe(2);
    expect(r.active()).toBe(2);
    animations[0]!.onfinish!();
    expect(r.active()).toBe(1);
    r.play(box(200), "stone"); // reuses the hidden one
    expect(r.count()).toBe(2);
  });

  it("ends the oldest early when all are playing", () => {
    const r = createReactions(layer, 8, false);
    for (let i = 0; i < 9; i++) r.play(box(i * 60), "crate");
    expect(r.count()).toBe(8);
    expect(r.active()).toBe(8);
    expect(animations[0]!.cancelled).toBe(true);
    expect(animations.slice(1).every((a) => !a.cancelled)).toBe(true);
  });

  it("picks the effect by name and, with reduced motion, only fades a still outline", () => {
    const moving = createReactions(layer, 8, false);
    moving.play(box(0), "rope");
    expect(new Set(animations[0]!.keyframes.map((k) => k.transform)).size).toBeGreaterThan(1);
    const still = createReactions(layer, 8, true);
    still.play(box(0), "rope");
    expect(new Set(animations[1]!.keyframes.map((k) => k.transform)).size).toBe(1);
    expect(animations[1]!.keyframes.at(-1)!.opacity).toBe(0);
  });
});
