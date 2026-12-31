// P3 A1, matter everywhere: the zones a moving body brings (lib/pieces/strike-zones.ts).
import { describe, expect, it } from "vitest";
import { DEFAULT_STRIKE_ZONES } from "@webwiz/content";
import { awakeCapacity, strikeZones, strikeZonesDue, type Mover } from "../lib/pieces/strike-zones";

const T = DEFAULT_STRIKE_ZONES;
const jay = { x: 0, y: 0, w: 520, h: 240 };
const far = (id: number, vx: number, vy = 0, x = 2000, y = 1500): Mover => ({ id, x, y, w: 40, h: 20, vx, vy });

describe("strike zones (P3 A1)", () => {
  it("a body moving far from him brings a zone that covers where it will be, and its margin", () => {
    const [z] = strikeZones([far(7, 400, 300)], jay, T);
    expect(z!.body).toBe(7);
    // From its box now to its box in 0.3 s, grown by 24 px.
    expect(z!.read).toEqual({ x: 2000 - 20 - 24, y: 1500 - 10 - 24, w: 400 * 0.3 + 40 + 48, h: 300 * 0.3 + 20 + 48 });
  });

  it("none for a slow body, none inside his own zone, and at most two, the fastest first", () => {
    expect(strikeZones([far(1, 59)], jay, T)).toEqual([]);
    expect(strikeZones([{ ...far(1, 200), x: 200, y: 100 }], jay, T)).toEqual([]);
    const zs = strikeZones([far(1, 100), far(2, 900), far(3, 500), far(4, 900)], jay, T);
    expect(zs.map((z) => z.body)).toEqual([2, 4]);
  });

  it("the same bodies give the same zones, whatever order they come in", () => {
    const a = [far(3, 500, 10), far(1, 700, -40), far(2, 700, 40)];
    expect(strikeZones([...a].reverse(), jay, T)).toEqual(strikeZones(a, jay, T));
  });

  it("due when a body is new, or is about to leave the zone read for it; not while it is well inside", () => {
    const m = far(5, 600);
    expect(strikeZonesDue([m], jay, [], T)).toBe(true);
    const read = strikeZones([m], jay, T);
    expect(strikeZonesDue([m], jay, read, T)).toBe(false);
    // 0.1 s later it has moved 60 px: its next 0.1 s still lies inside.
    expect(strikeZonesDue([{ ...m, x: m.x + 60 }], jay, read, T)).toBe(false);
    // 0.25 s later its next 0.1 s reaches past the zone's far edge.
    expect(strikeZonesDue([{ ...m, x: m.x + 150 }], jay, read, T)).toBe(true);
  });

  it("the solver's capacity is his zone's cap and every strike zone's, never the page's", () => {
    expect(awakeCapacity(60, T)).toBe(60 + T.strikeZones * T.strikePieces);
    expect(awakeCapacity(60, { ...T, strikeZones: 0 })).toBe(60);
  });
});
