// Ghost runs (spike S12; ADR-021, decision 8): a run recorded in the multiplayer
// format, kept on the device. Positions are ADR-001 wire updates at 10 Hz against
// the run's own block table; props are the ADR-002 room messages, timed from the
// run's start. The format's rules (size, frames that decode, block IDs inside the
// table) are in ../ghost.ts, shared with the hand-written guard.

import { checkGhostRun, ELEMENT_PATH, GHOST_VERSION, MAX_GHOST_BLOCKS, MAX_GHOST_EVENTS, MAX_GHOST_WIDTH_PX } from "../ghost.js";
import { BlockRefSchema } from "./positions.js";
import { GrabGrantedSchema, HealSchema, SettleSchema, ThrowSchema } from "./room.js";
import { PageRefSchema, PropSnapshotSchema } from "./saved.js";
import { z } from "./zod.js";

const t = z.number().min(0);

/** An element outside the article, by its structural path from `body` (version 2; ADR-024 amendment 1). */
export const ElementRefSchema = z.strictObject({ el: z.string().regex(ELEMENT_PATH) });

/** A prop event in a run: the room message as it was confirmed, `t` ms after the run started. */
export const GhostEventSchema = z.discriminatedUnion("kind", [
  /** A confirmed grab, with the snapshot viewers draw the object from (ADR-002). */
  z.strictObject({ t, kind: z.literal("grab"), grab: GrabGrantedSchema, snapshot: PropSnapshotSchema }),
  z.strictObject({ t, kind: z.literal("throw"), throw: ThrowSchema }),
  z.strictObject({ t, kind: z.literal("settle"), settle: SettleSchema }),
  z.strictObject({ t, kind: z.literal("heal"), heal: HealSchema }),
]);
export type GhostEvent = z.infer<typeof GhostEventSchema>;

export const GhostRunSchema = z
  .strictObject({
    v: z.literal(GHOST_VERSION),
    page: PageRefSchema,
    /** When recording started, ms since the epoch. */
    recordedAt: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
    /** The viewport width it was recorded at, CSS px. */
    widthPx: z.int().min(1).max(MAX_GHOST_WIDTH_PX),
    /** Every block or element a frame names, by its index here (the wire update's u16 block ID). */
    blocks: z.array(z.union([BlockRefSchema, ElementRefSchema])).max(MAX_GHOST_BLOCKS),
    /** Base64 of the wire updates back to back, one per 100 ms from the start. */
    frames: z.string(),
    events: z.array(GhostEventSchema).max(MAX_GHOST_EVENTS),
  })
  .superRefine((run, ctx) => {
    const broken = checkGhostRun(run);
    if (broken) ctx.addIssue({ code: "custom", message: broken });
  });
export type GhostRun = z.infer<typeof GhostRunSchema>;

/** How `ghostRuns` is stored in local storage (Section 7.1): newest page first, each page's runs newest first. */
export const GhostRunsRecordSchema = z.strictObject({
  rev: z.int().min(0),
  pages: z.array(z.strictObject({ lang: PageRefSchema.shape.lang, pageId: PageRefSchema.shape.pageId, runs: z.array(GhostRunSchema).min(1) })),
});
