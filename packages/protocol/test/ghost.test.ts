// Ghost runs (S12; ADR-021, decision 8): the format's codecs and rules.
import { describe, expect, it } from "vitest";
import {
  checkGhostRun,
  createBlockTable,
  fromBase64,
  fromWire,
  ghostBytes,
  ghostDurationMs,
  ghostPositions,
  GHOST_FRAME_MS,
  GHOST_VERSION,
  isGhostRun,
  MAX_GHOST_BYTES,
  packFrames,
  toBase64,
  toWire,
  unpackFrames,
  utf8Length,
  type BlockRef,
  type ElementRef,
  type GhostPos,
  type GhostRun,
  type Pos,
  type WirePos,
} from "../src/index.js";
import { GhostRunSchema } from "../src/schemas/index.js";

const block = (fp: number, occ = 0): BlockRef => ({ fp, occ, sec: 7, ord: 1, quote: "The toaster is a small e" });
const ground: WirePos = { mode: "ground", block: 0, at: { kind: "text", offset: 12 }, facing: -1 };
const boxGround: WirePos = { mode: "ground", block: 1, at: { kind: "box", u: 0, v: 1 }, facing: 1 }; // fractions on the 16-bit grid round-trip exactly
const air: WirePos = { mode: "air", block: 1, ref: { kind: "text", offset: 3 }, dx: -2.5, dy: 1.25, vx: 40, vy: -120 };

const sidebar: ElementRef = { el: "body > *:nth-child(3) > *:nth-child(2)" };

const runOf = (frames: WirePos[], over: Partial<GhostRun> = {}): GhostRun => ({
  v: GHOST_VERSION,
  page: { lang: "en", pageId: 1, rev: 2 },
  recordedAt: 0,
  widthPx: 1280,
  blocks: [block(1), block(2)],
  frames: toBase64(packFrames(frames)),
  events: [],
  ...over,
});

describe("base64", () => {
  it("round-trips every length and byte, padded as usual", () => {
    for (let n = 0; n < 7; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + 255) & 255);
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
    expect(toBase64(Uint8Array.of(0xfb, 0xff))).toBe("+/8=");
    expect(toBase64(new TextEncoder().encode("Man"))).toBe("TWFu");
  });

  it("refuses anything toBase64 wouldn't write", () => {
    for (const bad of ["T", "TWF", "TW=u", "TW==", "TQ==x", "T Fu", "TWF_", "TR==", "=AAA"]) expect(() => fromBase64(bad), bad).toThrow(RangeError);
  });
});

describe("frames", () => {
  it("are wire updates back to back: each knows its length from its flags", () => {
    const bytes = packFrames([ground, boxGround, air, ground]);
    expect(bytes.length).toBe(5 + 7 + 13 + 5);
    expect(unpackFrames(bytes)).toEqual([ground, boxGround, air, ground]);
  });

  it("refuse a truncated update or trailing bytes", () => {
    const bytes = packFrames([ground, air]);
    expect(() => unpackFrames(bytes.subarray(0, bytes.length - 1))).toThrow(RangeError);
    expect(() => unpackFrames(Uint8Array.of(...bytes, 0, 1))).toThrow(RangeError);
  });

  it("go to and from positions through the run's block table", () => {
    const table = createBlockTable();
    const b1 = block(10);
    const pos: Pos = { mode: "air", ref: { kind: "box", block: b1, u: 1, v: 0 }, dx: 1, dy: -1, vx: 2, vy: 3 };
    expect(table.idOf(block(9))).toEqual({ id: 0, added: true });
    expect(table.idOf(b1)).toEqual({ id: 1, added: true });
    expect(table.idOf({ ...b1, ord: 99 })).toEqual({ id: 1, added: false }); // a block is its text hash and copy
    expect(table.idOf(block(10, 1))).toEqual({ id: 2, added: true });
    expect(fromWire(toWire(pos, 1), table.blocks)).toEqual(pos);
    expect(() => fromWire(toWire(pos, 3), table.blocks)).toThrow(RangeError);
  });

  it("hang outside the article on an element: its path from body, a box anchor and an offset (ADR-024 amendment 1)", () => {
    const table = createBlockTable();
    const onSidebar: GhostPos = { mode: "ground", at: { kind: "box", block: sidebar, u: 0.25, v: 0 }, facing: 1 };
    const besideIt: GhostPos = { mode: "air", ref: { kind: "box", block: sidebar, u: 1, v: 0.5 }, dx: 1.5, dy: -2, vx: 3, vy: 0 };
    expect(table.idOf(block(9))).toEqual({ id: 0, added: true });
    expect(table.idOf(sidebar)).toEqual({ id: 1, added: true });
    expect(table.idOf({ el: sidebar.el })).toEqual({ id: 1, added: false });
    expect(table.idOf({ el: "body > *:nth-child(4)" })).toEqual({ id: 2, added: true });
    expect(fromWire(toWire(onSidebar, 1), table.blocks)).toEqual(onSidebar);
    expect(fromWire(toWire(besideIt, 1), table.blocks)).toEqual(besideIt);
  });
});

describe("a run", () => {
  it("lasts one frame interval per position", () => {
    const run = runOf([ground, air, boxGround]);
    expect(GHOST_FRAME_MS).toBe(100);
    expect(ghostDurationMs(run)).toBe(300);
    expect(ghostPositions(run)[1]).toEqual(fromWire(air, run.blocks));
  });

  it("is measured as UTF-8 JSON, the way it's stored", () => {
    expect(utf8Length("aé€🧙")).toBe(1 + 2 + 3 + 4);
    expect(utf8Length("\ud83e")).toBe(3);
    const run = runOf([ground], { blocks: [{ ...block(1), quote: "🧙".repeat(12) }, block(2)] });
    expect(ghostBytes(run)).toBe(new TextEncoder().encode(JSON.stringify(run)).length);
  });

  it("is at most 64 KB, and the schema and the guard both say so", () => {
    const frames = Array.from({ length: 4000 }, () => air); // 52,000 bytes, 69,336 as base64
    const big = runOf(frames);
    expect(ghostBytes(big)).toBeGreaterThan(MAX_GHOST_BYTES);
    expect(checkGhostRun(big)).toMatch(/at most 65536 bytes/);
    expect(GhostRunSchema.safeParse(big).success).toBe(false);
    expect(isGhostRun(big)).toBe(false);
    const fits = runOf(frames.slice(0, 3000));
    expect(ghostBytes(fits)).toBeLessThanOrEqual(MAX_GHOST_BYTES);
    expect(isGhostRun(fits)).toBe(true);
  });

  it("names only blocks in its table, in frames that decode", () => {
    expect(checkGhostRun(runOf([ground, air]))).toBeNull();
    expect(checkGhostRun(runOf([{ ...ground, block: 2 }]))).toMatch(/outside the table/);
    expect(checkGhostRun({ ...runOf([]), frames: toBase64(Uint8Array.of(0, 0, 0, 0, 8)) })).toMatch(/frames:/);
    expect(checkGhostRun({ ...runOf([]), frames: "not base64" })).toMatch(/frames:/);
  });

  it("is version 2: element entries in its table take box anchors only, and old runs don't pass", () => {
    expect(GHOST_VERSION).toBe(2);
    const onSidebar: WirePos = { mode: "ground", block: 2, at: { kind: "box", u: 0.5, v: 0 }, facing: 1 };
    const withSidebar = runOf([ground, onSidebar], { blocks: [block(1), block(2), sidebar] });
    expect(checkGhostRun(withSidebar)).toBeNull();
    expect(isGhostRun(withSidebar)).toBe(true);
    expect(GhostRunSchema.safeParse(withSidebar).success).toBe(true);
    const textOnElement = runOf([{ ...ground, block: 2 }], { blocks: [block(1), block(2), sidebar] });
    expect(checkGhostRun(textOnElement)).toMatch(/box anchor/);
    expect(isGhostRun(textOnElement)).toBe(false);
    for (const el of ["body", "body > div", "html > *:nth-child(1)", "body > *:nth-child(0)"]) {
      const bad = runOf([], { blocks: [{ el }] });
      expect(isGhostRun(bad), el).toBe(false);
      expect(GhostRunSchema.safeParse(bad).success, el).toBe(false);
    }
    const v1 = { ...runOf([ground]), v: 1 };
    expect(isGhostRun(v1)).toBe(false);
    expect(GhostRunSchema.safeParse(v1).success).toBe(false);
  });
});
