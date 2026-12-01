// ADR-001 layers 2 to 4: which block, where in it, and off the ground.
import {
  MAX_BLOCKS_PER_ARTICLE,
  MAX_BLOCK_UTF16_UNITS,
  MAX_HASH53,
  QUOTE_MAX_UTF16_UNITS,
} from "./limits.js";
import { z } from "./zod.js";

const hash53 = z.int().min(0).max(MAX_HASH53);
const blockCount = z.int().min(0).max(MAX_BLOCKS_PER_ARTICLE);
const unitInterval = z.number().min(0).max(1);
const em = z.number(); // content em; Zod rejects NaN and ±Infinity

// Zod's string .max() counts Unicode code points; ADR-001 counts UTF-16 code
// units (the unit of JS strings and DOM Ranges), so measure with .length.
const utf16Max = (max: number) =>
  z.string().refine((s) => s.length <= max, { message: `At most ${max} UTF-16 code units` });

/** Layer 2: a block, identified by content with backup clues. */
export const BlockRefSchema = z.strictObject({
  /** 53-bit hash of the block's normalized text. */
  fp: hash53,
  /** Which copy, if identical text appears twice. */
  occ: blockCount,
  /** Hash of the heading path, e.g. "History > Early life". */
  sec: hash53,
  /** Position within that section (backup clue only). */
  ord: blockCount,
  /** First ~24 normalized characters, for fuzzy matching. */
  quote: utf16Max(QUOTE_MAX_UTF16_UNITS),
  /** Stable name when one exists: "file:Toaster.jpg", "infobox:Inventor", "heading:History". */
  key: z.string().min(1).optional(),
});
export type BlockRef = z.infer<typeof BlockRefSchema>;

/** Layer 3: a spot inside a block. */
export const AnchorSchema = z.discriminatedUnion("kind", [
  /** Character position in normalized text, in UTF-16 code units. */
  z.strictObject({
    kind: z.literal("text"),
    block: BlockRefSchema,
    offset: z.int().min(0).max(MAX_BLOCK_UTF16_UNITS),
  }),
  /** 0..1 across the element's box (images, tables). */
  z.strictObject({
    kind: z.literal("box"),
    block: BlockRefSchema,
    u: unitInterval,
    v: unitInterval,
  }),
]);
export type Anchor = z.infer<typeof AnchorSchema>;

/** Layer 4: on the ground, or briefly in the air relative to an anchor (content em, em/s). */
export const PosSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("ground"),
    at: AnchorSchema,
    facing: z.union([z.literal(1), z.literal(-1)]),
  }),
  z.strictObject({
    mode: z.literal("air"),
    ref: AnchorSchema,
    dx: em,
    dy: em,
    vx: em,
    vy: em,
  }),
]);
export type Pos = z.infer<typeof PosSchema>;
