import { describe, expect, it } from "vitest";
import { assertReplay, difference, firstDivergence, snapshot, type Frame } from "./support/replay-trace.js";

const frame = (tick: number, state: unknown): Frame => ({ tick, commands: snapshot([{ t: "kick" }]), state: snapshot(state) });
describe("replay oracle (not just a final position or hash)", () => {
  it("detaches nested mutable state and identifies the first changed tick and field", () => {
    const live = { combat: { bugs: [{ id: 7, x: 10 }] } };
    const old = frame(1, live);
    live.combat.bugs[0]!.x = 11;
    const newer = frame(1, live);
    const d = firstDivergence([frame(0, {}), old, frame(2, {})], [frame(0, {}), newer, frame(2, { other: 1 })]);
    expect(d).toMatchObject({ tick: 1, path: "$.state.combat.bugs[0].x", expected: 10, actual: 11 });
    expect(() => assertReplay([old], [newer], "seed 7")).toThrow(/seed 7: first divergence at tick 1.*bugs\[0\]\.x.*commands=/);
  });
  it("ignores record insertion order but preserves array/event order", () => {
    expect(difference(snapshot({ b: 2, a: 1 }), snapshot({ a: 1, b: 2 }))).toBeNull();
    expect(difference(snapshot(["loose", "split"]), snapshot(["split", "loose"]))?.path).toBe("$[0]");
  });
  it("does not conflate omitted keys, undefined, signed zeros or a one-ULP change", () => {
    expect(difference(snapshot({ x: undefined }), snapshot({}))?.reason).toBe("key presence differs");
    expect(difference(0, -0)?.path).toBe("$");
    expect(difference(1, 1 + Number.EPSILON)?.path).toBe("$");
  });
  it("rejects non-finite or non-plain data rather than silently serializing it", () => {
    for (const n of [NaN, Infinity, -Infinity]) expect(() => snapshot({ x: n })).toThrow(/non-finite.*\.x/);
    for (const v of [new Map(), new Set(), () => 0]) expect(() => snapshot({ x: v })).toThrow(/non-plain.*\.x/);
  });
  it("detects missing ticks in both directions, including empty traces", () => {
    const a = [frame(0, {}), frame(1, {})], b = [frame(0, {})];
    expect(firstDivergence(a, b)).toMatchObject({ tick: 1, path: "$.length", expected: 2, actual: 1 });
    expect(firstDivergence(b, a)).toMatchObject({ tick: 1, path: "$.length", expected: 1, actual: 2 });
    expect(firstDivergence([], a)?.tick).toBe(0);
    expect(firstDivergence(a, [])?.tick).toBe(0);
    expect(firstDivergence(a, a)).toBeNull();
  });
});
