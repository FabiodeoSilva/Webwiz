// Message constants and shapes between the game and the service worker
// (extension doc, Section 8). The Zod schemas, which the service worker uses to
// validate every message, are in schemas/messages.ts.

import type { GhostRun } from "./schemas/ghost.js";
import type { Item } from "./schemas/saved.js";

export const MESSAGES_VERSION = 1;

/** `full`: the bag already holds MAX_BAG_ITEMS (M2 S1). */
export const RES_ERRORS = ["stale", "invalid", "locked", "full", "internal"] as const;
export type ResError = (typeof RES_ERRORS)[number];

/** A reply: `{ ok: true, data }` or `{ ok: false, error }`. */
export type Res<T> = { ok: true; data: T } | { ok: false; error: ResError };

/** The longest shortcut text Chrome reports (it names a few keys). */
export const SHORTCUT_MAX = 64;
/** Reply to game.shortcut: the shortcut assigned to summon or dismiss, "" if none (Chrome drops a clashing one). */
export type Shortcut = { shortcut: string };

/** The longest link text sent with game.linkUsed. */
export const LINK_TEXT_MAX = 200;
/**
 * Reply to game.ready (M1, Section 7.3): the item in the wizard's hands, or null.
 * The worker keeps it while it's held (ADR-024, decision 4), so a reload or Back
 * brings it again; game.held with null clears it after a throw or put down.
 * Since M2 S1 the hand lives in the `inventory` record, in local storage, so it
 * also survives closing the browser and ending the game.
 * It also carries the consent state, for the consent card and the pause menu's Privacy,
 * and the namespace of this document's claim, which numbers its Store operations (H1).
 */
/**
 * Reply to game.ready, game.claim and game.resume. `ns` numbers this document's
 * operations (H1); `keptInHand`: an item left in hand by a game that ended stays in
 * hand because the bag was full (H1, recovery), and the game says so.
 */
export type Arrival = { held: Item | null; consent: ConsentState; ns: string; keptInHand: boolean };
/**
 * Reply to game.ready when the game runs in another tab (M2 N3, Section 6.3): the
 * worker changed nothing, and the game asks "Bring him here?" before game.claim.
 */
export type Elsewhere = { elsewhere: true };
/** Notices shown once per profile (M2 N3); the closed list the worker keeps answers for. */
export const NOTICES = ["badges"] as const;
export type Notice = (typeof NOTICES)[number];
/** Reply to notice.once: true the first time only. */
export type NoticeShown = { show: boolean };
/** Consent as the game sees it (M1 PR I): both switches off until the player turns them on; `asked` once the card was answered. */
export type ConsentState = { telemetry: boolean; crashReports: boolean; asked: boolean };
/** What consent.set carries (R3): the switches that changed, at least one. */
export type ConsentChange = { telemetry?: boolean; crashReports?: boolean };

/** Reply to ghost.list (S12): this page's runs, newest first. */
export type GhostRuns = { runs: GhostRun[] };
