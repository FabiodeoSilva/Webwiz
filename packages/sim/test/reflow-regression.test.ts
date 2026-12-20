// Geometry epoch regression, on the production controller (no DOM or clock).
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, groundOf, reanchor, step, type PlatformInput } from "../src/index.js";
import { TUNING, level, run } from "./support/movement.js";

const line = (x0: number, x1: number, y: number, blockId: number, charStart = 0, charEnd = 60): PlatformInput =>
  ({ x0, x1, y, blockId, charStart, charEnd, kind: "line" });
const wide = () => level({ width: 1200, height: 2000, platforms: [line(100, 700, 500, 7)] });
const standing = () => {
  const w = createWorld(wide(), TUNING, { x: 400 - TUNING.wizardWidth / 2, y: 500 - TUNING.wizardHeight - 3 });
  run(w, 0.2);
  expect(w.wizard.anchor).toEqual({ blockId: 7, charOffset: 30 });
  expect(groundOf(w.wizard)).toEqual({ kind: "platform", id: 0 });
  return w;
};
const narrow = () => level({ width: 520, height: 2000, platforms: [
  line(100, 450, 300, 8), // reuses old numeric id but is not the anchor's block
  line(40, 340, 650, 7, 0, 30),
  line(100, 400, 682, 7, 30, 60), // a boundary offset belongs to this line, not the former line's end
] });

describe("geometry epoch / anchored movement", () => {
  it("keeps the exact line-boundary character across repeated wide/narrow rescans and reused platform ids", () => {
    const w = standing();
    for (let i = 0; i < 20; i++) {
      reanchor(w, narrow());
      expect(w.wizard.x + w.wizard.w / 2).toBe(100);
      expect(w.wizard.y + w.wizard.h).toBe(682);
      expect(groundOf(w.wizard)).toEqual({ kind: "platform", id: 2 });
      step(w, [], FIXED_DT);
      expect(w.wizard.anchor).toEqual({ blockId: 7, charOffset: 30 });

      reanchor(w, wide());
      expect(w.wizard.x + w.wizard.w / 2).toBe(400);
      expect(w.wizard.y + w.wizard.h).toBe(500);
      expect(groundOf(w.wizard)).toEqual({ kind: "platform", id: 0 });
      step(w, [], FIXED_DT);
      expect(w.wizard.anchor).toEqual({ blockId: 7, charOffset: 30 });
    }
  });

  it("retains the actual airborne trajectory rather than reattaching to a stale text anchor", () => {
    const w = standing();
    step(w, [{ t: "jump", down: true }], FIXED_DT);
    expect(w.wizard.contact.kind).toBe("air");
    expect(w.wizard.anchor).toBeNull();
    expect(w.wizard.vy).toBeLessThan(0);
    const before = { ...w.wizard };
    reanchor(w, narrow());
    expect(w.wizard).toEqual(before);
    step(w, [], FIXED_DT);
    expect(w.wizard.y).toBeLessThan(before.y);
    expect(w.wizard.contact.kind).toBe("air");
  });

  it("losing a block clears contact and does not inherit another block's recycled numeric id", () => {
    const w = standing();
    // Exercise nonzero old contact locks; a reflow that deletes the support may not leave them behind.
    Object.assign(w.wizard, { coyote: 0.08, wallCoyote: 0.05, wallLock: 0.1, ledgeLock: 0.1 });
    const before = { x: w.wizard.x, y: w.wizard.y };
    const next = level({ width: 1200, height: 2000, platforms: [line(100, 700, 610, 9)] });
    reanchor(w, next);
    expect(w.wizard).toMatchObject({ ...before, contact: { kind: "air" }, anchor: null, coyote: 0, wallCoyote: 0, wallLock: 0, ledgeLock: 0 });
    expect(groundOf(w.wizard)).toBeNull();
    step(w, [], FIXED_DT);
    expect(w.wizard.y).toBeGreaterThan(before.y);
    run(w, 0.4);
    expect(w.wizard.y + w.wizard.h).toBe(610);
    expect(w.wizard.anchor?.blockId).toBe(9);
  });
});
