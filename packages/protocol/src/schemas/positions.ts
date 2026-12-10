// ADR-001 layers 2 to 4: which block, where in it, and off the ground.
import {
  AIR_REANCHOR_LIMIT_EM,
  MAX_BLOCKS_PER_ARTICLE,
  MAX_BLOCK_UTF16_UNITS,
  MAX_HASH53,
  QUOTE_MAX_UTF16_UNITS,
  SPEED_CAP_EM_S,
} from "../limits.js";
import { utf16Max } from "./strings.js";
import { z } from "./zod.js";

const hash53 = z.int().min(0).max(MAX_HASH53);
const blockCount = z.int().min(0).max(MAX_BLOCKS_PER_ARTICLE);
const unitInterval = z.number().min(0).max(1);
// Content em and em/s; Zod rejects NaN and ±Infinity.
const airOffset = z.number().gt(-AIR_REANCHOR_LIMIT_EM).lt(AIR_REANCHOR_LIMIT_EM);
const airSpeed = z.number().min(-SPEED_CAP_EM_S).max(SPEED_CAP_EM_S);

/** Layer 2: a block, identified by content with backup clues. */
export const BlockRefSchema = z
  .strictObject({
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
  /**
   * How many blocks had this text when the ref was saved (M1 PR G): on every saved
   * ref, 1 included. Step 2 stays high only while the page has that many. A ref made
   * and resolved in one reading leaves it off.
   */
  copies: z.int().min(1).max(MAX_BLOCKS_PER_ARTICLE).optional(),
})
  .refine((r) => r.copies === undefined || r.occ < r.copies, { message: "occ must be below copies" });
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
    dx: airOffset,
    dy: airOffset,
    vx: airSpeed,
    vy: airSpeed,
  }),
]);
export type Pos = z.infer<typeof PosSchema>;
