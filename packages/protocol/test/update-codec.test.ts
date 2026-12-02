import { describe, expect, it } from "vitest";
import {
  AIR_OFFSET_STEPS_PER_EM,
  AIR_VELOCITY_STEPS_PER_EM_S,
  decodeUpdate,
  encodeUpdate,
  type WirePos,
} from "../src/index.js";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");

describe("ground updates", () => {
  it("are 5 bytes: block ID, character position (both big-endian u16), flags", () => {
    const pos: WirePos = { mode: "ground", block: 0x0102, at: { kind: "text", offset: 0x0304 }, facing: 1 };
    expect(hex(encodeUpdate(pos))).toBe("01 02 03 04 00");
    expect(decodeUpdate(encodeUpdate(pos))).toEqual(pos);
  });

  it("set flag bit 1 when facing left", () => {
    const pos: WirePos = { mode: "ground", block: 65_535, at: { kind: "text", offset: 65_535 }, facing: -1 };
    expect(hex(encodeUpdate(pos))).toBe("ff ff ff ff 02");
    expect(decodeUpdate(encodeUpdate(pos))).toEqual(pos);
  });

  it("add v for box anchors (flag bit 2), with u and v as 16-bit fractions", () => {
    const pos: WirePos = { mode: "ground", block: 5, at: { kind: "box", u: 1, v: 0 }, facing: 1 };
    expect(hex(encodeUpdate(pos))).toBe("00 05 ff ff 04 00 00");
    expect(decodeUpdate(encodeUpdate(pos))).toEqual(pos);
  });

  it("quantize box fractions to 1/65535", () => {
    const decoded = decodeUpdate(encodeUpdate({ mode: "ground", block: 1, at: { kind: "box", u: 0.3, v: 0.7 }, facing: 1 }));
    if (decoded.mode !== "ground" || decoded.at.kind !== "box") throw new Error("shape");
    expect(Math.abs(decoded.at.u - 0.3)).toBeLessThanOrEqual(0.5 / 65_535);
    expect(Math.abs(decoded.at.v - 0.7)).toBeLessThanOrEqual(0.5 / 65_535);
  });
});

describe("air updates", () => {
  it("add dx, dy, vx, vy as big-endian i16 (flag bit 0)", () => {
    const pos: WirePos = { mode: "air", block: 2, ref: { kind: "text", offset: 10 }, dx: 1, dy: -1, vx: 2, vy: -0.5 };
    // dx 1 em = 256 = 01 00; dy -256 = ff 00; vx 2 em/s = 128 = 00 80; vy -32 = ff e0
    expect(hex(encodeUpdate(pos))).toBe("00 02 00 0a 01 01 00 ff 00 00 80 ff e0");
    expect(decodeUpdate(encodeUpdate(pos))).toEqual(pos);
  });

  it("are 15 bytes with a box anchor", () => {
    const pos: WirePos = { mode: "air", block: 2, ref: { kind: "box", u: 0, v: 1 }, dx: 0, dy: 0, vx: 0, vy: 0 };
    expect(encodeUpdate(pos).length).toBe(15);
    expect(decodeUpdate(encodeUpdate(pos))).toEqual(pos);
  });

  it("quantize to the stated steps", () => {
    expect(AIR_OFFSET_STEPS_PER_EM).toBe(256);
    expect(AIR_VELOCITY_STEPS_PER_EM_S).toBe(64);
    const decoded = decodeUpdate(
      encodeUpdate({ mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 0.1234, dy: 3.3333, vx: -7.77, vy: 41.01 }),
    );
    if (decoded.mode !== "air") throw new Error("shape");
    expect(Math.abs(decoded.dx - 0.1234)).toBeLessThanOrEqual(0.5 / 256);
    expect(Math.abs(decoded.dy - 3.3333)).toBeLessThanOrEqual(0.5 / 256);
    expect(Math.abs(decoded.vx + 7.77)).toBeLessThanOrEqual(0.5 / 64);
    expect(Math.abs(decoded.vy - 41.01)).toBeLessThanOrEqual(0.5 / 64);
  });

  it("accept the largest offsets and speeds the rules allow", () => {
    const pos: WirePos = {
      mode: "air",
      block: 0,
      ref: { kind: "text", offset: 0 },
      dx: -16_383 / 256, // just inside -64 em
      dy: 16_383 / 256,
      vx: -511,
      vy: 511,
    };
    expect(decodeUpdate(encodeUpdate(pos))).toEqual(pos);
  });
});

describe("encodeUpdate rejects what the wire can't carry", () => {
  it.each([
    ["block above 65535", { mode: "ground", block: 65_536, at: { kind: "text", offset: 0 }, facing: 1 }],
    ["negative block", { mode: "ground", block: -1, at: { kind: "text", offset: 0 }, facing: 1 }],
    ["fractional offset", { mode: "ground", block: 0, at: { kind: "text", offset: 1.5 }, facing: 1 }],
    ["offset above 65535", { mode: "ground", block: 0, at: { kind: "text", offset: 65_536 }, facing: 1 }],
    ["u above 1", { mode: "ground", block: 0, at: { kind: "box", u: 1.1, v: 0 }, facing: 1 }],
    ["dx out of range", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 128, dy: 0, vx: 0, vy: 0 }],
    ["dx at the re-anchor limit", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 64, dy: 0, vx: 0, vy: 0 }],
    ["dy at the re-anchor limit", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 0, dy: -64, vx: 0, vy: 0 }],
    // Inside the rules, but it rounds onto the limit, which decodeUpdate would refuse.
    ["dx that rounds onto the re-anchor limit", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 63.999, dy: 0, vx: 0, vy: 0 }],
    ["vy out of range", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 0, dy: 0, vx: 0, vy: -513 }],
    ["vx above the speed cap", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 0, dy: 0, vx: 511.5, vy: 0 }],
    ["NaN velocity", { mode: "air", block: 0, ref: { kind: "text", offset: 0 }, dx: 0, dy: 0, vx: Number.NaN, vy: 0 }],
  ])("%s", (_name, pos) => {
    expect(() => encodeUpdate(pos as WirePos)).toThrow(RangeError);
  });
});

describe("decodeUpdate rejects malformed bytes", () => {
  it.each([
    ["too short", [0, 1, 0, 2]],
    ["ground with air length", [0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["air with ground length", [0, 1, 0, 2, 1]],
    ["box flag without v", [0, 1, 0, 2, 4]],
    ["reserved bits set", [0, 1, 0, 2, 8]],
    ["facing bit set while in the air", [0, 1, 0, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["trailing byte", [0, 1, 0, 2, 0, 0]],
    // Well-formed bytes that break the rules: dx = 64 em (0x4000), vy = 512 em/s (0x8000 as -512).
    ["dx at the re-anchor limit", [0, 1, 0, 2, 1, 0x40, 0x00, 0, 0, 0, 0, 0, 0]],
    ["vy beyond the speed cap", [0, 1, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0x80, 0x00]],
  ])("%s", (_name, bytes) => {
    expect(() => decodeUpdate(Uint8Array.from(bytes))).toThrow(RangeError);
  });
});
