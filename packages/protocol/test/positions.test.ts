import { describe, expect, expectTypeOf, it } from "vitest";
import {
  AIR_REANCHOR_LIMIT_EM,
  MAX_BLOCKS_PER_ARTICLE,
  MAX_BLOCK_UTF16_UNITS,
  MAX_HASH53,
  QUOTE_MAX_UTF16_UNITS,
  SPEED_CAP_EM_S,
  isAnchor,
  isPos,
  type Anchor,
  type BlockRef,
  type Pos,
} from "../src/index.js";
import {
  AnchorSchema,
  BlockRefSchema,
  PosSchema,
} from "../src/schemas/index.js";

// The shapes below are copied from ADR-001 (ADR doc v1.4). The inferred types
// must match them exactly, so the schemas can't drift from the docs.
type DocBlockRef = {
  fp: number;
  occ: number;
  sec: number;
  ord: number;
  quote: string;
  key?: string | undefined;
  copies?: number | undefined;
};
type DocAnchor =
  | { kind: "text"; block: DocBlockRef; offset: number }
  | { kind: "box"; block: DocBlockRef; u: number; v: number };
type DocPos =
  | { mode: "ground"; at: DocAnchor; facing: 1 | -1 }
  | { mode: "air"; ref: DocAnchor; dx: number; dy: number; vx: number; vy: number };

const block: BlockRef = {
  fp: 2 ** 52 + 12345,
  occ: 0,
  sec: 987654321,
  ord: 3,
  quote: "The toaster is a small e",
};

describe("types match ADR-001", () => {
  it("BlockRef, Anchor and Pos", () => {
    expectTypeOf<BlockRef>().toEqualTypeOf<DocBlockRef>();
    expectTypeOf<Anchor>().toEqualTypeOf<DocAnchor>();
    expectTypeOf<Pos>().toEqualTypeOf<DocPos>();
  });
});

describe("BlockRef", () => {
  it("accepts a valid reference, with and without a stable key", () => {
    expect(BlockRefSchema.parse(block)).toEqual(block);
    const withKey = { ...block, key: "file:Toaster.jpg" };
    expect(BlockRefSchema.parse(withKey)).toEqual(withKey);
  });

  it("accepts the full 53-bit range for fp and sec", () => {
    expect(BlockRefSchema.safeParse({ ...block, fp: MAX_HASH53, sec: MAX_HASH53 }).success).toBe(true);
    expect(BlockRefSchema.safeParse({ ...block, fp: 0, sec: 0 }).success).toBe(true);
  });

  it.each([
    ["fp above 53 bits", { fp: MAX_HASH53 + 1 }],
    ["fp negative", { fp: -1 }],
    ["fp fractional", { fp: 1.5 }],
    ["sec above 53 bits", { sec: 2 ** 53 }],
    ["occ negative", { occ: -1 }],
    ["occ above the block limit", { occ: MAX_BLOCKS_PER_ARTICLE + 1 }],
    ["ord above the block limit", { ord: MAX_BLOCKS_PER_ARTICLE + 1 }],
    ["ord fractional", { ord: 0.5 }],
    ["quote too long", { quote: "x".repeat(QUOTE_MAX_UTF16_UNITS + 1) }],
    ["empty key", { key: "" }],
  ])("rejects %s", (_name, patch) => {
    expect(BlockRefSchema.safeParse({ ...block, ...patch }).success).toBe(false);
  });

  it("measures the quote in UTF-16 code units", () => {
    // 12 emoji = 24 UTF-16 code units: at the limit
    expect(BlockRefSchema.safeParse({ ...block, quote: "🧙".repeat(12) }).success).toBe(true);
    expect(BlockRefSchema.safeParse({ ...block, quote: "🧙".repeat(12) + "a" }).success).toBe(false);
  });

  it("rejects unknown fields", () => {
    expect(BlockRefSchema.safeParse({ ...block, extra: 1 }).success).toBe(false);
  });
});

describe("Anchor", () => {
  it("accepts text anchors from 0 to the per-block limit", () => {
    expect(AnchorSchema.safeParse({ kind: "text", block, offset: 0 }).success).toBe(true);
    expect(
      AnchorSchema.safeParse({ kind: "text", block, offset: MAX_BLOCK_UTF16_UNITS }).success,
    ).toBe(true);
  });

  it("rejects text offsets outside 0..65535 or not integers", () => {
    for (const offset of [-1, MAX_BLOCK_UTF16_UNITS + 1, 2.5, Number.NaN]) {
      expect(AnchorSchema.safeParse({ kind: "text", block, offset }).success).toBe(false);
    }
  });

  it("accepts box anchors with u and v in 0..1", () => {
    for (const [u, v] of [
      [0, 0],
      [1, 1],
      [0.25, 0.75],
    ] as const) {
      expect(AnchorSchema.safeParse({ kind: "box", block, u, v }).success).toBe(true);
    }
  });

  it("rejects box anchors outside 0..1 or not finite", () => {
    for (const [u, v] of [
      [-0.01, 0.5],
      [0.5, 1.01],
      [Number.NaN, 0.5],
      [0.5, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(AnchorSchema.safeParse({ kind: "box", block, u, v }).success).toBe(false);
    }
  });

  it("rejects mixed shapes", () => {
    expect(AnchorSchema.safeParse({ kind: "text", block, u: 0, v: 0 }).success).toBe(false);
    expect(AnchorSchema.safeParse({ kind: "box", block, offset: 3 }).success).toBe(false);
    expect(AnchorSchema.safeParse({ kind: "pixel", block, x: 1, y: 2 }).success).toBe(false);
  });
});

describe("Pos", () => {
  const at: Anchor = { kind: "text", block, offset: 412 };

  it("accepts ground positions facing either way", () => {
    expect(PosSchema.safeParse({ mode: "ground", at, facing: 1 }).success).toBe(true);
    expect(PosSchema.safeParse({ mode: "ground", at, facing: -1 }).success).toBe(true);
  });

  it("rejects other facing values", () => {
    for (const facing of [0, 2, -2, 0.5]) {
      expect(PosSchema.safeParse({ mode: "ground", at, facing }).success).toBe(false);
    }
  });

  it("accepts air positions in content em, including negative offsets", () => {
    const air = { mode: "air", ref: at, dx: -1.5, dy: -3.25, vx: 12, vy: -40 };
    expect(PosSchema.parse(air)).toEqual(air);
  });

  it("rejects air positions with non-finite numbers", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(
        PosSchema.safeParse({ mode: "air", ref: at, dx: bad, dy: 0, vx: 0, vy: 0 }).success,
      ).toBe(false);
    }
  });

  it("keeps air offsets strictly inside ±64 em: the sender re-anchors before then (ADR-001 ruling)", () => {
    expect(AIR_REANCHOR_LIMIT_EM).toBe(64);
    const airAt = (dx: number, dy: number) => ({ mode: "air", ref: at, dx, dy, vx: 0, vy: 0 });
    expect(PosSchema.safeParse(airAt(63.99, -63.99)).success).toBe(true);
    for (const [dx, dy] of [[64, 0], [0, -64], [100, 0]] as const) {
      expect(PosSchema.safeParse(airAt(dx, dy)).success).toBe(false);
    }
  });

  it("caps air velocity at ±511 em/s, just inside the wire's ±512 (ADR-001 ruling)", () => {
    expect(SPEED_CAP_EM_S).toBe(511);
    const airV = (vx: number, vy: number) => ({ mode: "air", ref: at, dx: 0, dy: 0, vx, vy });
    expect(PosSchema.safeParse(airV(511, -511)).success).toBe(true);
    for (const [vx, vy] of [[511.5, 0], [0, -512], [600, 0]] as const) {
      expect(PosSchema.safeParse(airV(vx, vy)).success).toBe(false);
    }
  });

  it("rejects an air position missing a velocity", () => {
    expect(PosSchema.safeParse({ mode: "air", ref: at, dx: 0, dy: 0, vx: 0 }).success).toBe(false);
  });
});

// Ruling 2 on the week 2 report: a position that is stored or sent resolves by
// fp + occ, never by block number. Block numbers (the sim's GroundAnchor.blockId)
// are local: they shift when the text is read again after a content change.
describe("stored and sent positions carry no block number (ruling 2)", () => {
  const at: Anchor = { kind: "text", block, offset: 412 };

  it.each([
    ["an anchor with a block number beside its BlockRef", { ...at, blockId: 7 }],
    ["an anchor with a block number instead of a BlockRef", { kind: "text", blockId: 7, offset: 412 }],
    ["a BlockRef carrying a block number", { ...at, block: { ...block, index: 7 } }],
    ["a BlockRef without fp", { ...at, block: { occ: 0, sec: 1, ord: 3, quote: "x" } }],
    ["a BlockRef without occ", { ...at, block: { fp: 1, sec: 1, ord: 3, quote: "x" } }],
  ])("refuses %s, in the schema and the game's guard", (_name, anchor) => {
    expect(AnchorSchema.safeParse(anchor).success).toBe(false);
    expect(isAnchor(anchor)).toBe(false);
    expect(PosSchema.safeParse({ mode: "ground", at: anchor, facing: 1 }).success).toBe(false);
    expect(isPos({ mode: "ground", at: anchor, facing: 1 })).toBe(false);
  });

  it("accepts the same position resolved by fp + occ", () => {
    expect(isPos({ mode: "ground", at, facing: 1 })).toBe(true);
  });
});
