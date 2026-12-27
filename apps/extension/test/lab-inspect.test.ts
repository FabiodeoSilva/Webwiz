// The glove's flags (owner, 2026-12-27): what is under it, whether it clips into something, and
// the flags themselves, carried in the URL (the lab saves nothing).
import { describe, expect, it } from "vitest";
import { CLIP_SLOP_PX, decodeFlags, encodeFlags, overlapDepth, propsAt, type Flag, type Inspectable } from "../lib/lab-inspect";

const prop = (obj: string, x: number, y: number, w: number, h: number, extra: Partial<Inspectable> = {}): Inspectable => ({
  obj, kind: "word", phase: "flying", plane: "play", at: { x, y }, angle: 0, size: { w, h }, v: { x: 300, y: -400 }, sleeping: false, ...extra,
});

describe("what is under the glove", () => {
  it("finds a body by its turned box, not its upright one", () => {
    const tilted = prop("a", 100, 100, 200, 20, { angle: Math.PI / 4 });
    // On the box's long diagonal: inside once turned 45°.
    expect(propsAt({ x: 150, y: 150 }, [tilted], []).map((h) => h.obj)).toEqual(["a"]);
    // Inside the upright box, outside the turned one.
    expect(propsAt({ x: 190, y: 100 }, [tilted], [])).toEqual([]);
  });

  it("reads its speed and says what it clips into, past the solver's slop", () => {
    const a = prop("a", 100, 100, 40, 40);
    const b = prop("b", 130, 100, 40, 40); // 10 px into a
    const c = prop("c", 100 + 40 - CLIP_SLOP_PX / 2, 160, 40, 40); // only touching a's corner region, below
    const far = prop("d", 128, 100, 40, 40, { plane: "back" }); // another plane: never a clip
    const [hit] = propsAt({ x: 100, y: 100 }, [a, b, c, far], [{ x: 60, y: 115, w: 200, h: 100 }]);
    expect(hit!.speed).toBeCloseTo(500, 6);
    expect(hit!.clips.map((k) => [k.with, k.id, Math.round(k.depth)])).toEqual([["prop", "b", 10], ["solid", "0", 5]]); // the deepest first
  });

  it("measures the overlap of two boxes as the least push that parts them", () => {
    const box = (x: number, y: number, w: number, h: number, angle = 0) => ({ x, y, w, h, angle });
    expect(overlapDepth(box(0, 0, 10, 10), box(8, 0, 10, 10))).toBeCloseTo(2, 6);
    expect(overlapDepth(box(0, 0, 10, 10), box(11, 0, 10, 10))).toBe(0);
    expect(overlapDepth(box(0, 0, 10, 10), box(0, 9, 10, 10, Math.PI / 4))).toBeGreaterThan(0);
  });
});

describe("flags in the URL", () => {
  const flags: Flag[] = [
    { section: "moves", frame: 412, scale: 0, x: 300, y: 590, what: { k: "jay", parts: ["eye", "head"], motion: "jump", phase: 0.42 }, note: "his eye leaves his face ~ at the top, 100%: why?",
      scene: { inside: ["ash"], ground: "props", on: [{ kind: "word", n: 2 }], touching: 1, kickedS: 0.6, head: { turned: 340, min: -170, max: 170 }, from: 300, to: 412, motions: ["kick", "walk"] }, level: "bug" },
    { section: "words", frame: 9, scale: 0.25, x: 2500, y: 600, what: { k: "prop", kind: "word", phase: "flying", plane: "play", speed: 512.4, clip: { with: "solid", depth: 6.25 } }, note: "", scene: null, level: "meh" },
    { section: "words", frame: 10, scale: 1, x: 2900, y: 560, what: { k: "el", specimen: "plinth" }, note: "", scene: null, level: "meh" },
    { section: "rules", frame: 11, scale: 1, x: 12400, y: 300, what: { k: "pt" }, note: "nothing here, but there should be", scene: null, level: "meh" },
  ];
  it("writes them so they read back the same, whatever the note says", () => {
    const text = encodeFlags(flags);
    expect(text.split(",")).toHaveLength(4);
    expect(decodeFlags(text)).toEqual(flags.map((f) => f.what.k === "prop" ? { ...f, what: { ...f.what, speed: 512, clip: { with: "solid", depth: 6 } } } : f));
  });
  it("skips a flag it can't read, and keeps the rest", () => {
    expect(decodeFlags(`garbage,${encodeFlags([flags[3]!])},moves~x~0~1~2~pt~`)).toEqual([flags[3]]);
    expect(decodeFlags("")).toEqual([]);
    // A flag from before scenes (seven fields) still reads, without one.
    expect(decodeFlags("moves~5~1~10~20~pt~old")).toEqual([{ section: "moves", frame: 5, scale: 1, x: 10, y: 20, what: { k: "pt" }, note: "old", scene: null, level: "bug" }]);
  });
});
