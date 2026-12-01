// Messages between the game (content script) and the service worker
// (extension doc, Section 8). Every message is validated on arrival.
// Not defined yet, because the docs don't define their payloads:
// progress.update (ProgressPatch), crash.report (ScrubbedReport) and the
// game.ready reply (it carries settings, whose shape isn't specified).

import { METRIC_NAMES, MetricSampleSchema } from "./metrics.js";
import { ItemSchema } from "./saved.js";
import { token, utf16Max } from "./strings.js";
import { z } from "./zod.js";

export const MESSAGES_VERSION = 1;

const v = z.literal(MESSAGES_VERSION);
const rev = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const LINK_TEXT_MAX = 200;

const TelemetryCountSchema = z
  .strictObject({ v, t: z.literal("telemetry.count"), metric: z.enum(METRIC_NAMES), value: z.number() })
  .superRefine((m, ctx) => {
    // Each metric has its own value range (metrics.ts); reuse those rules.
    if (!MetricSampleSchema.safeParse({ metric: m.metric, value: m.value }).success) {
      ctx.addIssue({ code: "custom", message: `value out of range for ${m.metric}` });
    }
  });

/** Game → service worker. */
export const ReqSchema = z.discriminatedUnion("t", [
  /** Reply: activeGame, settings and consent. */
  z.strictObject({ v, t: z.literal("game.ready") }),
  z.strictObject({ v, t: z.literal("game.toggle") }),
  /** "Move the wizard here?" */
  z.strictObject({ v, t: z.literal("game.claim"), confirm: z.boolean() }),
  z.strictObject({ v, t: z.literal("game.linkUsed"), linkText: utf16Max(LINK_TEXT_MAX) }),
  z.strictObject({ v, t: z.literal("game.state"), hp: z.number().min(0).optional(), questStep: token().optional() }),
  z.strictObject({ v, t: z.literal("inventory.get") }),
  z.strictObject({ v, t: z.literal("inventory.add"), item: ItemSchema, expectedRev: rev }),
  z.strictObject({ v, t: z.literal("inventory.remove"), itemId: token(), expectedRev: rev }),
  z.strictObject({ v, t: z.literal("inventory.setHeld"), itemId: token().nullable(), expectedRev: rev }),
  /** Dropped by the service worker without consent. */
  TelemetryCountSchema,
  z.strictObject({ v, t: z.literal("consent.set"), telemetry: z.boolean(), crashReports: z.boolean() }),
]);
export type Req = z.infer<typeof ReqSchema>;

export const RES_ERRORS = ["stale", "invalid", "locked", "internal"] as const;
export type ResError = (typeof RES_ERRORS)[number];

/** A reply: `{ ok: true, data }` or `{ ok: false, error }`. */
export const resSchema = <T extends z.ZodType>(data: T) =>
  z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), data }),
    z.strictObject({ ok: z.literal(false), error: z.enum(RES_ERRORS) }),
  ]);
export type Res<T> = { ok: true; data: T } | { ok: false; error: ResError };

/** Reply to inventory writes: the new revision. */
export const RevSchema = z.strictObject({ rev });
/** Reply to inventory.get, and the `inventory` record in storage (Section 7.1). */
export const InventorySchema = z.strictObject({ rev, items: z.array(ItemSchema) });
export type Inventory = z.infer<typeof InventorySchema>;

/** The `consent` record in storage (Section 7.1). */
export const ConsentSchema = z.strictObject({
  telemetry: z.boolean(),
  crashReports: z.boolean(),
  askedAt: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
});
export type Consent = z.infer<typeof ConsentSchema>;

/** Service worker → game. */
export const PushSchema = z.discriminatedUnion("t", [
  z.strictObject({ v, t: z.literal("game.stop"), reason: z.enum(["dismiss", "moved", "update"]) }),
  z.strictObject({ v, t: z.literal("game.claimRequest") }),
]);
export type Push = z.infer<typeof PushSchema>;
