// Messages between the game (content script) and the service worker
// (extension doc, Section 8). Every message is validated on arrival.
// Not defined yet, because the docs don't define its payload: progress.update
// (ProgressPatch). The
// game.ready reply is `null` until the Store lands (slice 4), when it carries
// activeGame, settings and consent.

import { GHOST_RUNS_PER_PAGE } from "../ghost.js";
import { HOLE_SELECTOR, MAX_HIDDEN_ELEMENTS } from "../holes.js";
import { isConsistentInventory, MAX_BAG_ITEMS, SCHEMA_VERSION } from "../inventory.js";
import { MAX_HW_NAMESPACES, MAX_OP_RECORDS } from "../store-ops.js";
import { LINK_TEXT_MAX, NOTICES, RES_ERRORS, MESSAGES_VERSION, SHORTCUT_MAX } from "../messages.js";
import { METRIC_NAMES } from "../metrics.js";
import { ScrubbedReportSchema } from "./crash.js";
import { GhostRunSchema } from "./ghost.js";
import { MetricSampleSchema } from "./metrics.js";
import { ItemSchema, NamespaceSchema, PageRefSchema } from "./saved.js";
import { token, utf16Max } from "./strings.js";
import { z } from "./zod.js";

const v = z.literal(MESSAGES_VERSION);
const rev = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
/** System-clock milliseconds: when a document became the page the player sees (H1, "Claims"). */
const activation = z.number().min(0).max(Number.MAX_SAFE_INTEGER);
const opSeq = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
/** What one Store operation asks for (H1, "Operations"); `expectedRev` where the outcome depends on the state read. */
export const OpPayloadSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("add"), item: ItemSchema, expectedRev: rev }),
  z.strictObject({ kind: z.literal("remove"), itemId: token(), expectedRev: rev }),
  z.strictObject({ kind: z.literal("take"), itemId: token(), expectedRev: rev }),
  z.strictObject({ kind: z.literal("stow"), expectedRev: rev }),
  z.strictObject({ kind: z.literal("rest"), itemId: token() }),
  z.strictObject({ kind: z.literal("hand"), item: ItemSchema.nullable() }),
]);
const hiddenList = z.array(z.string().max(512).regex(HOLE_SELECTOR)).max(MAX_HIDDEN_ELEMENTS);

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
  /** The game started on an eligible article: the worker records it as the active game (ADR-016). */
  // page is null on a special page: it has no page identity (ADR-024, amendment 1).
  z.strictObject({ v, t: z.literal("game.ready"), page: PageRefSchema.nullable() }),
  /**
   * The page came back from the back/forward cache with its game paused (Section 7.4):
   * the worker answers as for game.ready if the game is still this tab's, or null if
   * it ended or moved to another tab meanwhile. It never starts a game.
   */
  z.strictObject({ v, t: z.literal("game.resume"), page: PageRefSchema.nullable(), at: activation }),
  /**
   * A Store operation (H1): numbered 1, 2, 3… in the namespace game.ready handed out,
   * one in flight. A retry repeats the same seq and payload. Reply: OpReply.
   */
  z.strictObject({ v, t: z.literal("store.op"), ns: NamespaceSchema, seq: opSeq, payload: OpPayloadSchema }),
  z.strictObject({ v, t: z.literal("game.toggle") }),
  /** The pause menu's Controls: which shortcut summons and dismisses the game (chrome.commands is the worker's). */
  z.strictObject({ v, t: z.literal("game.shortcut") }),
  /**
   * The answer to "Bring him here?" (M2 N3), after game.ready found the game in another
   * tab: true moves it here as game.ready would (reply: Arrival); false changes nothing
   * (reply: null) and this tab's game tears down. `page` as in game.ready.
   */
  z.strictObject({ v, t: z.literal("game.claim"), confirm: z.boolean(), page: PageRefSchema.nullable() }),
  /** Whether to show a once-per-profile notice (M2 N3): the worker answers true the first time only. */
  z.strictObject({ v, t: z.literal("notice.once"), notice: z.enum(NOTICES) }),
  /** Before following a link (Section 7.3): the item in the wizard's hands goes with it, or null. */
  z.strictObject({ v, t: z.literal("game.linkUsed"), linkText: utf16Max(LINK_TEXT_MAX), held: ItemSchema.nullable() }),
  /** What's in the wizard's hands, on every confirmed grab and after a throw or put down (null): kept through any navigation (ADR-024, decision 4). */
  z.strictObject({ v, t: z.literal("game.held"), held: ItemSchema.nullable() }),
  z.strictObject({ v, t: z.literal("game.state"), hp: z.number().min(0).optional(), questStep: token().optional() }),
  z.strictObject({ v, t: z.literal("inventory.get") }),
  z.strictObject({ v, t: z.literal("inventory.add"), item: ItemSchema, expectedRev: rev }),
  z.strictObject({ v, t: z.literal("inventory.remove"), itemId: token(), expectedRev: rev }),
  /** A bagged item into the hand; what was in hand goes to the bag (M2 S1). */
  z.strictObject({ v, t: z.literal("inventory.take"), itemId: token(), expectedRev: rev }),
  /** The hand into the bag (M2 S1). */
  z.strictObject({ v, t: z.literal("inventory.stow"), expectedRev: rev }),
  /**
   * The item in hand, put down or thrown on a page it has no home on (M2 S3): it rests
   * there, back in the bag once the wizard leaves. Like game.held, a hand write from the
   * active game's confirmed state, with no rev; "full" when it would have no room to come back.
   */
  z.strictObject({ v, t: z.literal("inventory.rest"), itemId: token() }),
  /** A finished ghost run (S12): the worker keeps the last 3 per page in local storage; nothing is sent. */
  z.strictObject({ v, t: z.literal("ghost.save"), run: GhostRunSchema }),
  /** This page's ghost runs, newest first (reply: GhostRuns). */
  z.strictObject({ v, t: z.literal("ghost.list"), page: PageRefSchema }),
  /** Dropped by the service worker without consent. */
  TelemetryCountSchema,
  z.strictObject({ v, t: z.literal("consent.set"), telemetry: z.boolean(), crashReports: z.boolean() }),
  /** Dropped by the service worker without consent to crash reports (Section 10.3). */
  z.strictObject({ v, t: z.literal("crash.report"), report: ScrubbedReportSchema }),
  /**
   * Holes (ADR-023): the worker inserts our stylesheet for `hidden` (null: none) and
   * then removes the one it inserted for `previous` (null: none). Removing is always
   * allowed; inserting only for the active game's tab.
   */
  z.strictObject({ v, t: z.literal("page.style"), hidden: hiddenList.nullable(), previous: hiddenList.nullable() }),
  /**
   * From the relay, not the game: a Wikipedia page loaded while a game is active
   * (ADR-016), or came back from the back/forward cache. `at` is the page's
   * activation: its claim is ordered by it (H1, "Claims").
   */
  z.strictObject({ v, t: z.literal("relay.pageLoaded"), at: activation }),
]);
export type Req = z.infer<typeof ReqSchema>;

/** A reply: `{ ok: true, data }` or `{ ok: false, error }`. */
export const resSchema = <T extends z.ZodType>(data: T) =>
  z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), data }),
    z.strictObject({ ok: z.literal(false), error: z.enum(RES_ERRORS) }),
  ]);

/** Reply to ghost.list: the page's runs, newest first. */
export const GhostRunsSchema = z.strictObject({ runs: z.array(GhostRunSchema).max(GHOST_RUNS_PER_PAGE) });

/** Reply to inventory writes: the new revision. */
export const RevSchema = z.strictObject({ rev });
/** What the game knows of consent (M1 PR I): the two switches, and whether the player was asked yet. */
export const ConsentStateSchema = z.strictObject({ telemetry: z.boolean(), crashReports: z.boolean(), asked: z.boolean() });
/** Reply to game.ready (M1): the item in hand, or null, and the consent state. */
export const ArrivalSchema = z.strictObject({ held: ItemSchema.nullable(), consent: ConsentStateSchema, ns: NamespaceSchema });
/** Reply to game.ready while the game runs in another tab (M2 N3): nothing was written. */
export const ElsewhereSchema = z.strictObject({ elsewhere: z.literal(true) });
/** Reply to notice.once (M2 N3). */
export const NoticeShownSchema = z.strictObject({ show: z.boolean() });
/** The `notices` record in local storage (M2 N3): the notices already shown, each once. */
export const NoticesRecordSchema = z.strictObject({ rev, shown: z.array(z.enum(NOTICES)).max(NOTICES.length) });
/** Reply to game.shortcut. */
export const ShortcutSchema = z.strictObject({ shortcut: z.string().max(SHORTCUT_MAX) });
/** Reply to inventory.get, and the `inventory` record in storage (Section 7.1). */
export const InventorySchema = z
  .strictObject({ rev, items: z.array(ItemSchema).max(MAX_BAG_ITEMS + 1) })
  // One in hand at most, every id once, at most 40 in the bag (M2 S1): a record that breaks these is corrupt.
  .refine((inv) => isConsistentInventory(inv.items), { message: "one hand, unique ids, at most 40 in the bag" });

const seq = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
/** The record of one decided operation (H1, "Operations"). */
export const OpRecordSchema = z.strictObject({
  ns: NamespaceSchema,
  seq,
  payloadHash: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
  status: z.enum(["ok", "invalid", "full", "stale"]),
  committedRev: rev,
});
/** The `inventory` record in local storage from SCHEMA_VERSION 3: the state, the last decisions and each namespace's high-water mark. */
export const StoreRecordSchema = z
  .strictObject({
    rev,
    items: z.array(ItemSchema).max(MAX_BAG_ITEMS + 1),
    ops: z.array(OpRecordSchema).max(MAX_OP_RECORDS),
    hw: z.record(NamespaceSchema, seq).refine((hw) => Object.keys(hw).length <= MAX_HW_NAMESPACES, { message: "at most 8 namespaces" }),
  })
  .refine((inv) => isConsistentInventory(inv.items), { message: "one hand, unique ids, at most 40 in the bag" });

/** `meta` in local storage (Section 7.1): the saved data's format version. */
export const MetaSchema = z.strictObject({ schemaVersion: z.int().min(1).max(SCHEMA_VERSION) });
export type Inventory = z.infer<typeof InventorySchema>;

/** The `consent` record in storage (Section 7.1). */
export const ConsentSchema = z.strictObject({
  telemetry: z.boolean(),
  crashReports: z.boolean(),
  askedAt: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
});
export type Consent = z.infer<typeof ConsentSchema>;
/** How `consent` is stored (Section 7.2): `rev` rises on every write; null until the player answers the card. */
export const ConsentRecordSchema = z.strictObject({ rev, consent: ConsentSchema.nullable() });

/** Service worker → game. */
export const PushSchema = z.discriminatedUnion("t", [
  z.strictObject({ v, t: z.literal("game.stop"), reason: z.enum(["dismiss", "moved", "update"]) }),
  z.strictObject({ v, t: z.literal("game.claimRequest") }),
]);
export type Push = z.infer<typeof PushSchema>;
