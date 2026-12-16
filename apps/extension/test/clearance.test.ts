// A hole closes only when nothing is in it (ADR-023); a broken word (P1) lying in it heals
// rather than hold it open, so words resting in each other's holes can't wait forever.
import { describe, expect, it } from "vitest";
import { clearance, type InTheWay } from "../lib/clearance";

type Box = { x: number; y: number; w: number; h: number };
const meets = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const blockedBy = (hole: Box) => (boxes: readonly Box[]) => boxes.some((b) => meets(hole, b));
const away: Box = { x: 900, y: 900, w: 20, h: 40 };

describe("clearance", () => {
  it("the wizard or any prop in the hole keeps it open", () => {
    const hole = { x: 100, y: 100, w: 40, h: 18 };
    expect(clearance(blockedBy(hole), { x: 110, y: 80, w: 20, h: 40 }, []).clear).toBe(false);
    const prop: InTheWay<string> = { key: "image", box: { x: 120, y: 105, w: 30, h: 10 }, piece: false, resting: true };
    expect(clearance(blockedBy(hole), away, [prop])).toEqual({ clear: false, healNow: [] });
    expect(clearance(blockedBy(hole), away, []).clear).toBe(true);
  });

  it("a broken word resting in the hole heals now; one still moving doesn't", () => {
    const hole = { x: 100, y: 100, w: 40, h: 18 };
    const resting: InTheWay<string> = { key: "a", box: { x: 110, y: 104, w: 30, h: 12 }, piece: true, resting: true };
    const moving: InTheWay<string> = { key: "b", box: { x: 110, y: 104, w: 30, h: 12 }, piece: true, resting: false };
    expect(clearance(blockedBy(hole), away, [resting, moving])).toEqual({ clear: false, healNow: ["a"] });
  });

  it("two broken words in each other's holes both heal (no wait forever)", () => {
    const holes = { a: { x: 100, y: 100, w: 40, h: 18 }, b: { x: 300, y: 100, w: 40, h: 18 } };
    // Each lies across the other's hole; healing takes its body away.
    const bodies = new Map<"a" | "b", Box>([
      ["a", { x: 305, y: 102, w: 30, h: 12 }],
      ["b", { x: 105, y: 102, w: 30, h: 12 }],
    ]);
    const closed = new Set<string>();
    for (let step = 0; step < 10 && closed.size < 2; step++) {
      for (const k of ["a", "b"] as const) {
        if (closed.has(k)) continue;
        const others = [...bodies].filter(([q]) => q !== k).map(([q, box]) => ({ key: q, box, piece: true, resting: true }));
        const c = clearance(blockedBy(holes[k]), away, others);
        for (const q of c.healNow) bodies.delete(q); // heals: its body leaves, it floats home
        if (c.clear) closed.add(k);
      }
    }
    expect([...closed].sort()).toEqual(["a", "b"]);
  });
});
