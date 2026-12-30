// Game coordinator (extension doc, Section 6.2; ADR-016). The service worker keeps
// no state in variables: the active game lives in storage.session, the relay's
// registration in the browser.
//
// - Summon: a toolbar click probes the tab's isolated world; a running game is
//   dismissed (and the game ends), otherwise game.js is injected.
// - The game sends game.ready with its page identity once it has started on an
//   eligible article: the worker records the active game and registers the relay.
//   game.ready from another tab while the game still runs in the first changes
//   nothing and answers "elsewhere": the game asks the player "Bring him here?",
//   and game.claim with yes moves it (the old tab gets game.stop) (M2 N3, Section
//   6.3). Where the first tab's game no longer runs, game.ready moves it at once.
// - The relay reports page loads while a game is active: the game tab's top frame
//   gets game.js again; a load anywhere else checks that the game tab still exists
//   and is still on Wikipedia, and ends the game if not.
// - Every path that ends the game clears activeGame and unregisters the relay.
//
// Every change to activeGame goes through the write queue (Section 7.2), and since
// H1b every state-changing task runs in one queue (serial.ts): claims, Store
// operations, the hand, link travel and ending the game never interleave. Only the
// holder may change state (docs/plans/H1.md): the document whose claim is current,
// identified by Chrome's documentId from frame 0. Claims are ordered by activation
// time (claims.ts); each committed claim raises the epoch and mints a namespace.
// A summon pins its document with the probe injection and commits at the click.
// The toolbar's probe still dismisses a running game outside the queue, so
// game.ready records first and checks afterwards that the game still runs.
import { MAX_SESSION_S, type ActiveGame, type Arrival, type Elsewhere, type Item, type Notice, type Op, type OpReply, type PageRef } from "@webwiz/protocol";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY, type GameStatus } from "../game-instance";
import { createActiveGameStore, type SessionArea } from "./active-game";
import { decideClaim, type Claim } from "./claims";
import { createSerial } from "./serial";
import { UNCHANGED } from "./record-queue";
import { ensureRelay, removeRelay, type ScriptingRegistry } from "./relay-registration";
import { createGhosts } from "./ghosts";
import { createInventory } from "./inventory";
import { createNotices } from "./notices";
import { createTelemetry, type TelemetryApi } from "./telemetry";

/** What executeScript reports per frame; `documentId` from Chrome 106. */
type ScriptResult = { result?: unknown; documentId?: string; frameId?: number };
export type CoordinatorApi = {
  scripting: ScriptingRegistry & {
    executeScript(injection: {
      target: { tabId: number; documentIds?: string[] };
      files?: string[];
      func?: (...args: never[]) => unknown;
      args?: unknown[];
    }): Promise<ScriptResult[]>;
  };
  storage: { session: SessionArea; local: SessionArea };
  /** The shortcuts Chrome assigned; no permission needed (the manifest declares the command). */
  commands: { getAll(): Promise<{ name?: string; shortcut?: string }[]> };
  tabs: {
    get(tabId: number): Promise<{ id?: number; url?: string }>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
  };
};

/** Who sent a message, as chrome.runtime.onMessage reports it. */
export type Sender = {
  id?: string;
  url?: string;
  frameId?: number;
  /** Chrome 106: which document sent it. */
  documentId?: string;
  /** When it was sent; it can change afterwards, so only a refusal filter (H1, "The boundary"). */
  documentLifecycle?: string;
  tab?: { id?: number; url?: string };
};

/** The sending document: its tab, Chrome's documentId, its frame and lifecycle at sending. */
export type From = { tabId: number; documentId: string; frameId: number; lifecycle?: string | undefined };

/** The router's view of a sender: no documentId reads as "" and no frame as -1, which never hold the game. */
export const fromSender = (sender: Sender, tabId: number): From => ({
  tabId,
  documentId: sender.documentId ?? "",
  frameId: sender.frameId ?? -1,
  lifecycle: sender.documentLifecycle,
});

/** Messages marked cached or prerender at sending are refused (H1); `active` and unknown pass. */
const refusedLifecycle = (lifecycle: string | undefined): boolean => lifecycle === "cached" || lifecycle === "prerender";

/** True when `from` is the holder: its document, from frame 0, not cached or prerendering. */
export const isHolder = (from: From, game: ActiveGame | null): boolean =>
  game !== null && from.frameId === 0 && from.documentId !== "" && from.documentId === game.documentId && !refusedLifecycle(from.lifecycle);

/** Test hooks: a pause between a request's arrival and its queued task (T14). */
export type CoordinatorHooks = { beforeQueue?: () => Promise<void> };

/** The manifest's command that summons and dismisses the game. */
export const TOGGLE_COMMAND = "toggle-game";

/** startGame's results where no game started (lib/game.ts), and "gone" for a document that left first. */
const DECLINED: ReadonlySet<string> = new Set(["ineligible", "closed", "no-identity", "orphaned", "gone"]);

/** Health a new game starts with, until tuning lives in content (M3). */
const STARTING_HP = 100;

/** What the toolbar's probe found: a game it dismissed, with the namespace that game last heard (null before game.ready). */
export type ProbeResult = { state: "dismissed" | "absent"; ns: string | null };

// Runs inside the tab, so it must be self-contained.
function dismissIfRunning(key: string): ProbeResult {
  const game = (globalThis as unknown as Record<string, { dismiss(): void; namespace?: () => string | null } | undefined>)[key];
  if (!game) return { state: "absent", ns: null };
  const ns = typeof game.namespace === "function" ? game.namespace() : null;
  game.dismiss();
  return { state: "dismissed", ns };
}

const isProbeResult = (x: unknown): x is ProbeResult =>
  typeof x === "object" && x !== null && ((x as ProbeResult).state === "dismissed" || (x as ProbeResult).state === "absent") && (typeof (x as ProbeResult).ns === "string" || (x as ProbeResult).ns === null);

/**
 * The claim a step started from (R2): its tab, its document, and its namespace, or a
 * claim on that document made by `at`, the moment the step began. The second covers a
 * game whose namespace is behind (before game.ready, its reply lost, or a restore the
 * relay claimed for it): same document, before the step, so the same game. A successor
 * is a claim made after the step began under another namespace: a later document, a
 * new summon on the same one (the page had no game left), or another tab.
 */
export type Owner = { tabId: number; documentId: string; ns: string | null; at: number };
/** True when `game` is the claim `owner` started from. */
export const owns = (owner: Owner, game: ActiveGame | null): game is ActiveGame =>
  game !== null && game.tabId === owner.tabId && game.documentId === owner.documentId && ((owner.ns !== null && game.ns === owner.ns) || game.activation <= owner.at);

/** "running"; "ended" (dismissed or crashed in this page); or "absent" (no game yet: a page still loading). */
function gameState(key: string, endedKey: string): "running" | "ended" | "absent" {
  const world = globalThis as unknown as Record<string, unknown>;
  if (world[key]) return "running";
  return world[endedKey] ? "ended" : "absent";
}

function readStatus(key: string): unknown {
  const game = (globalThis as unknown as Record<string, { status(): unknown } | undefined>)[key];
  return game ? game.status() : null;
}

export const isWikipediaUrl = (url: string | undefined): boolean => {
  if (!url) return false;
  try {
    const { protocol, host } = new URL(url);
    return protocol === "https:" && /^([a-z0-9-]+\.)+wikipedia\.org$/.test(host);
  } catch {
    return false;
  }
};

/** Where batches go: production ships the endpoint empty (M1 PR I), so nothing is sent. */
export type TelemetryTarget = Pick<TelemetryApi, "endpoint" | "fetch">;
const NOWHERE: TelemetryTarget = { endpoint: "", fetch: () => Promise.resolve({ ok: false }) };

export const createCoordinator = (api: CoordinatorApi, now: () => number = Date.now, target: TelemetryTarget = NOWHERE, hooks: CoordinatorHooks = {}) => {
  // The write queues live in this instance (Section 7.2), never in a module variable.
  const store = createActiveGameStore(api.storage.session);
  const telemetry = createTelemetry({ local: api.storage.local, ...target }, now);
  const ghosts = createGhosts(api.storage.local);
  // The Store (M2 S1): the hand and the bag, in local storage.
  const inventory = createInventory(api.storage.local, now);
  const notices = createNotices(api.storage.local);
  const readActive = async () => (await store.current()).value;
  /** The one queue for state-changing tasks (H1b). Nothing queued may queue again. */
  const queue = createSerial();
  const mint = () => crypto.randomUUID();
  /** Counters for the end-to-end suite (ADR-016 action item 3: one wake per page load at most). */
  const stats = { relayMessages: 0 };

  /**
   * game.js into one document: a document that's gone by then gets nothing (Chrome
   * 106's documentIds). Resolves with what startGame returned there.
   */
  const inject = async (tabId: number, documentId?: string): Promise<unknown> => {
    const [res] = await api.scripting.executeScript({ target: documentId ? { tabId, documentIds: [documentId] } : { tabId }, files: ["/game.js"] });
    return res?.result;
  };

  /**
   * Ends the active game, or only the one `match` accepts: no record, no relay.
   * Safe to call when nothing is active. Returns false when the record isn't a match.
   * Runs inside the queue; `endGame` below queues it.
   */
  const endGameNow = async (match?: (game: ActiveGame) => boolean): Promise<boolean> => {
    const res = await store.write((game) => (game === null || (match !== undefined && !match(game)) ? UNCHANGED : null));
    if (!res.ok) throw new Error("activeGame: stale after retries"); // nothing else writes it; see record-queue.ts
    if (res.value !== null) return false;
    await inventory.returnResting(); // the wizard left: what rested on the page is back in the bag (M2 S3)
    await removeRelay(api.scripting);
    if (res.previous !== null) {
      // A game ended: its length, and a batch (M1 PR I). Stored here; delivered
      // outside the queue, so a slow endpoint never holds up the next step (R3).
      const seconds = Math.min(MAX_SESSION_S, Math.max(0, Math.floor((now() - res.previous.startedAt) / 1000)));
      await telemetry.count({ metric: "session_length_s", value: seconds });
      void telemetry.flush();
    }
    return true;
  };
  /** The game held by `tabId`, or any (global reset). */
  const inTab = (tabId?: number) => (tabId === undefined ? undefined : (game: ActiveGame) => game.tabId === tabId);
  const endGame = (tabId?: number): Promise<boolean> => queue(() => endGameNow(inTab(tabId)));
  /**
   * The one cleanup for a step that started from a claim (R2, external review 2 and 3):
   * `end` ends the game and `withdraw` drops a summon whose game never started, each
   * only while the record is still that claim, in the same queued task. A later
   * document, a new summon on the same one, or a move to another tab are left alone.
   */
  const endIfOwner = (owner: Owner, how: "end" | "withdraw"): Promise<boolean> =>
    queue(async () => {
      if (how === "end") return endGameNow((game) => owns(owner, game));
      const res = await store.write((game) => (owns(owner, game) ? null : UNCHANGED));
      return res.ok && res.value === null && res.previous !== null;
    });

  type Committed = { kind: "commit" | "duplicate"; game: ActiveGame; previous: ActiveGame | null };
  /**
   * A claim, decided and written in the current queued task (claims.ts). A commit
   * keeps the rest of the record (where to appear, health, when the game started),
   * or starts one. `state` forces the new state (game.claim and game.resume are
   * the claim and the game's readiness at once). Superseded writes nothing.
   */
  const commitClaim = async (claim: Claim, state?: ActiveGame["state"]): Promise<Committed | "superseded"> => {
    let kind: Committed["kind"] | "superseded" = "superseded";
    const res = await store.write((current): ActiveGame | typeof UNCHANGED => {
      const decision = decideClaim(current, claim, mint);
      kind = decision.kind;
      if (decision.kind === "superseded") return UNCHANGED;
      if (decision.kind === "duplicate") return current && state && current.state !== state ? { ...current, state } : UNCHANGED;
      const rest = current ?? { startedAt: now(), hp: STARTING_HP, spawn: { kind: "top" as const }, lastPage: null };
      return { ...rest, ...decision.holder, ...(state ? { state } : {}) };
    });
    if (!res.ok) throw new Error("activeGame: stale after retries");
    if (kind === "superseded" || res.value === null) return "superseded";
    if (kind === "commit" && res.previous && res.previous.tabId !== claim.tabId) {
      // The wizard moves here: the old tab's game stops, once the move is in storage. A closed old tab is fine.
      await api.tabs.sendMessage(res.previous.tabId, { v: 1, t: "game.stop", reason: "moved" }).catch(() => undefined);
    }
    return { kind, game: res.value, previous: res.previous };
  };

  /** Summon in the tab, or dismiss the game running there (which ends it). */
  const toggleGame = async (tabId: number): Promise<"summoned" | "dismissed" | "unavailable"> => {
    const probedAt = now();
    let probe: ScriptResult | undefined;
    try {
      [probe] = await api.scripting.executeScript({
        target: { tabId },
        func: dismissIfRunning as (...args: never[]) => unknown,
        args: [GAME_INSTANCE_KEY],
      });
    } catch {
      return "unavailable"; // a tab we can't script (not Wikipedia, a browser page, closed meanwhile)
    }
    const documentId = probe?.documentId;
    const found = isProbeResult(probe?.result) ? probe.result : null;
    if (found?.state === "dismissed") {
      // Ends the claim of the game it dismissed, not whatever holds the tab when the reply lands (R2).
      if (documentId) await endIfOwner({ tabId, documentId, ns: found.ns, at: probedAt }, "end");
      return "dismissed";
    }
    // The probe pinned the document (H1, "Claims"): the summon claims it at the click.
    if (!documentId) return "unavailable";
    const committed = await queue(async (): Promise<{ kind: "new" | "claimed" | "coalesced"; ns: string } | false> => {
      const current = await readActive();
      // While the game runs in another tab, the player chooses here (M2 N3, T10): the
      // answer "yes" (game.claim) is this summon's commit.
      if (current && current.tabId !== tabId && (await stateIn(current.tabId)) === "running") return false;
      // Clicks on a document whose summon hasn't started its game yet are that summon
      // (R2): no second claim. game.js is injected again, which is idempotent.
      if (current && current.tabId === tabId && current.documentId === documentId && current.state === "starting") return { kind: "coalesced", ns: current.ns };
      // No live game holds the hand here: what it holds is abandoned (H1, "Recovery").
      await inventory.recoverHand();
      const res = await commitClaim({ kind: "summon", tabId, documentId, activation: now() });
      if (res === "superseded") return false; // a summon always commits; kept for the types
      return { kind: res.previous === null ? "new" : "claimed", ns: res.game.ns };
    });
    let started: unknown;
    try {
      started = await inject(tabId, documentId);
    } catch {
      started = "gone"; // the document left before the game got in: nothing runs
    }
    if (committed && DECLINED.has(String(started))) {
      // The game didn't start there (a closed or ineligible page, no identity): the
      // summon's own claim is withdrawn, never a later one (R2).
      await endIfOwner({ tabId, documentId, ns: committed.ns, at: -Infinity }, "withdraw"); // its own namespace only
      if (started === "gone") return "unavailable";
    } else if (committed && committed.kind === "new") {
      // A summon that starts a game: counted, then a batch with what waited,
      // delivered outside the queue (R3).
      await queue(() => telemetry.count({ metric: "summons", value: 1 }));
      void telemetry.flush();
    }
    // The summon page loaded before any relay registration, so it gets the relay
    // now, right behind game.js: without it, coming back to this page from the
    // back/forward cache wouldn't bring the game back (ADR-016, amendment 5).
    // Injected here and not after game.ready, so a link followed at once can't
    // beat it. Where the game started, the relay only listens for restores; on an
    // ineligible page it reports once, hears "stale" and removes itself.
    await api.scripting.executeScript({ target: { tabId, documentIds: [documentId] }, files: ["/relay.js"] }).catch(() => undefined);
    return "summoned";
  };

  const stateIn = async (tabId: number): Promise<"running" | "ended" | "absent" | "unreachable"> => {
    try {
      const [res] = await api.scripting.executeScript({
        target: { tabId },
        func: gameState as (...args: never[]) => unknown,
        args: [GAME_INSTANCE_KEY, GAME_ENDED_KEY],
      });
      const state = res?.result;
      return state === "running" || state === "ended" ? state : "absent";
    } catch {
      return "unreachable"; // closed, or gone off Wikipedia: the relay paths handle those
    }
  };

  /** Two pages are the same only with an identity each: special pages never match. */
  const samePage = (a: PageRef | null, b: PageRef | null): boolean => a !== null && b !== null && a.lang === b.lang && a.pageId === b.pageId;

  /**
   * The holder's game is ready (inside the queue): the record takes its page and
   * becomes active, and the game gets the item in hand (ADR-024, decision 4) and the
   * namespace for its Store operations. `carriedFrom` is the page the wizard came
   * from when he travelled here (a link, a reload, Back, another tab), undefined
   * for a new game: the item in hand counts as carried when the page differs.
   */
  const welcome = async (from: From, page: PageRef | null, carriedFrom: PageRef | null | undefined, recovered = false): Promise<Arrival> => {
    // The relay registers alongside the write, not after it: a link followed now
    // would otherwise load its page before the registration and lose the game
    // (relay.spec, "a link followed before the worker has handled game.ready").
    // The next page's claim queues behind this task anyway.
    const written = store.write((current): ActiveGame | typeof UNCHANGED =>
      current && isHolder(from, current) ? { ...current, lastPage: page, state: "active" } : UNCHANGED,
    );
    const [res] = await Promise.all([written, ensureRelay(api.scripting)]);
    if (!res.ok) throw new Error("activeGame: stale after retries"); // a relay left registered finds no game and removes itself
    const game = res.value as ActiveGame; // the holder, checked by the caller in this task
    // A game starting anywhere means the wizard left the page he was on (a link, a
    // reload, another tab): what rested there is back in the bag (M2 S3).
    await inventory.returnResting();
    // The hand is in the Store (M2 S1): it outlives the game and the browser session.
    const hand = await inventory.held();
    if (hand && carriedFrom !== undefined && !samePage(carriedFrom, page)) {
      await telemetry.count({ metric: "items_carried", value: 1 }); // arrived on another page holding it
    }
    // After a recovery, a hand still holding something means the bag was full (H1, R3-07): the game says so.
    const arrival: Arrival = { held: hand, consent: await telemetry.state(), ns: game.ns, keptInHand: recovered && hand !== null };
    // Recorded first, checked second (see the top of this file).
    if ((await stateIn(from.tabId)) === "ended") {
      // Ended here: forget it, unless another tab holds the game now. With no record
      // at all, a dismissal already cleared it, possibly before ensureRelay above
      // registered the relay again, so the relay still has to go.
      await endGameNow(inTab(from.tabId));
      return { ...arrival, held: null };
    }
    return arrival;
  };

  /**
   * The game started on an eligible article (`page` null on a special page, ADR-024
   * amendment 1). Only the holder's document is welcomed (H1, T8): a game the worker
   * injected after that document's claim. While the game runs in another tab, the
   * player chooses (M2 N3, game.claim). Null: refused, and that game tears down.
   */
  const gameReady = (from: From, page: PageRef | null): Promise<Arrival | Elsewhere | null> =>
    queue(async () => {
      const current = await readActive();
      // A summon's game (starting) follows a recovery at the click; a transfer carries the hand.
      if (current && isHolder(from, current)) {
        return welcome(from, page, current.state === "transferring" ? current.lastPage : undefined, current.state === "starting");
      }
      if (current && current.tabId !== from.tabId && (await stateIn(current.tabId)) === "running") return { elsewhere: true } as const;
      if (from.frameId !== 0 || refusedLifecycle(from.lifecycle) || from.documentId === "") return null;
      // A summon in another tab found the game running and didn't commit; that game
      // has stopped since, so this summon takes it, as at the click (M2 N3: it moves
      // without asking). A game in the holder's own tab never claims this way (T8).
      if (current && current.tabId === from.tabId) return null;
      if (!current) return null; // a dismissal ended it before this game was ready
      // The game it takes isn't running: what its hand holds is abandoned (H1, "Recovery").
      await inventory.recoverHand();
      const res = await commitClaim({ kind: "summon", tabId: from.tabId, documentId: from.documentId, activation: now() });
      return res === "superseded" ? null : welcome(from, page, res.previous?.lastPage, true);
    });

  /**
   * The answer to "Bring him here?" (M2 N3): yes is a summon here (it always
   * commits), with the item in hand, and the old tab gets game.stop; no changes
   * nothing (the asking tab's game tears down by itself).
   */
  const gameClaim = async (from: From, confirm: boolean, page: PageRef | null): Promise<Arrival | null> => {
    if (!confirm || from.frameId !== 0 || refusedLifecycle(from.lifecycle) || from.documentId === "") return null;
    return queue(async () => {
      const res = await commitClaim({ kind: "summon", tabId: from.tabId, documentId: from.documentId, activation: now() }, "active");
      return res === "superseded" ? null : welcome(from, page, res.previous?.lastPage);
    });
  };

  /**
   * A page came back from the back/forward cache with its game paused (M2 N1,
   * Section 7.4): a claim at `at`, its pageshow time, like the relay's report of the
   * same restore (whichever arrives first commits; the other is a duplicate). Null,
   * changing nothing, if the game ended, moved to another tab, or a later page holds it.
   */
  const gameResume = (from: From, page: PageRef | null, at: number): Promise<Arrival | null> =>
    queue(async () => {
      const current = await readActive();
      if (!current || current.tabId !== from.tabId || from.frameId !== 0 || from.documentId === "" || refusedLifecycle(from.lifecycle)) return null;
      const res = await commitClaim({ kind: "load", tabId: from.tabId, documentId: from.documentId, activation: at }, "active");
      return res === "superseded" ? null : welcome(from, page, current.lastPage);
    });

  /**
   * The player follows a link from the holder (Section 7.3): the item in hand goes
   * into the Store first (it's true whether or not the travel happens), then where to
   * appear next into activeGame, and only once both succeeded does the game navigate. False from any other document: it
   * doesn't hold the game, so it doesn't follow the link.
   */
  const linkUsed = (from: From, linkText: string, held: Item | null): Promise<boolean> =>
    queue(async () => {
      if (!isHolder(from, await readActive())) return false;
      // The hand first (R2, external review 6): true whether or not the travel happens.
      if (!(await inventory.setHand(held)).ok) return false;
      const res = await store.write((current) => (current && isHolder(from, current) ? { ...current, spawn: { kind: "fromLink" as const, linkText } } : UNCHANGED));
      return res.ok && isHolder(from, res.value) && res.previous !== res.value;
    });

  /** Runs `task` in the queue when `from` holds the game; `refused` otherwise. */
  const asHolder = <T>(from: From, refused: T, task: () => Promise<T>): Promise<T> =>
    queue(async () => (isHolder(from, await readActive()) ? task() : refused));

  /** The Store as read by any document (M2 S2); every change is an operation (H1, `op`). */
  const bag = {
    get: () => inventory.get(),
  };

  /**
   * A Store operation (H1, "Operations"): admitted only in a task where the sender
   * is the holder and `op.ns` is the current namespace; decided by its sequence
   * number (store-ops.ts). From anyone else nothing is admitted: a recorded
   * operation answers with its status, any other with `expired`.
   */
  const op = async (from: From, operation: Op): Promise<OpReply> => {
    if (hooks.beforeQueue) await hooks.beforeQueue(); // only in tests: a request queues in arrival order
    return queue(async () => {
      const current = await readActive();
      return inventory.apply(operation, current && isHolder(from, current) ? current.ns : null);
    });
  };

  /** The player dismissed the game from inside it (Escape): only the holder's game ends it. */
  const gameDismissed = (from: From): Promise<void> =>
    asHolder(from, undefined, async () => {
      await endGameNow(inTab(from.tabId));
    });

  /**
   * The relay saw a Wikipedia page load (or a page come back from the back/forward
   * cache), at activation `at`. In the game tab's top frame that's a claim (H1,
   * "Claims"): a later page commits and gets game.js; the holder again is a
   * duplicate (game.js again, which finds its instance); an earlier one is
   * superseded. Answers whether a game is still active: when not, the relay in that
   * page stops listening, so pages from a finished game wake the worker once at most.
   */
  const relayPageLoaded = async (from: From, at: number): Promise<boolean> => {
    stats.relayMessages++;
    const result = await queue(async (): Promise<{ active: boolean; inject?: string }> => {
      const current = await readActive();
      if (!current) {
        await removeRelay(api.scripting); // a stale registration: nothing is active
        return { active: false };
      }
      // Frames other than the top one never claim (T19); nor does a page reported while cached or prerendering.
      if (from.frameId !== 0 || refusedLifecycle(from.lifecycle) || from.documentId === "") return { active: true };
      if (from.tabId === current.tabId) {
        const res = await commitClaim({ kind: "load", tabId: from.tabId, documentId: from.documentId, activation: at });
        return res === "superseded" ? { active: true } : { active: true, inject: from.documentId };
      }
      // Another tab: does the game tab still exist, still on Wikipedia? (Off our
      // hosts, its URL isn't visible to us, so it reads as not Wikipedia.)
      const gameTab = await api.tabs.get(current.tabId).catch(() => undefined);
      if (gameTab && isWikipediaUrl(gameTab.url)) return { active: true };
      await endGameNow();
      return { active: false };
    });
    // Outside the queue: the game it injects queues its game.ready behind nothing of ours.
    if (result.inject) await inject(from.tabId, result.inject).catch(() => undefined); // idempotent: a running game just stays
    return result.active;
  };

  /** The extension was installed or updated: a running game is orphaned anyway (Section 7.4). */
  const installed = (): Promise<void> =>
    queue(async () => {
      await inventory.ready(); // migrations run on install (Section 7.2), and before the Store's first use
      await inventory.recoverHand(); // the hand goes back to the bag first, so an update loses nothing (M2 N2)
      await endGameNow();
    });

  /**
   * The browser started (H1, "Recovery"): no game survives a browser restart, so an
   * item left in hand is abandoned. It goes to the bag, or stays in hand if the bag is full.
   */
  const startup = (): Promise<void> =>
    queue(async () => {
      if ((await readActive()) !== null) return; // a game the worker still knows of keeps its hand
      await inventory.recoverHand();
    });

  /**
   * The shortcut that summons and dismisses the game, as Chrome reports it: "" when
   * none is assigned (Chrome drops a suggested key that clashes with another one).
   * The pause menu's Controls shows it (M1 PR F).
   */
  const shortcut = async (): Promise<string> =>
    (await api.commands.getAll()).find((c) => c.name === TOGGLE_COMMAND)?.shortcut ?? "";

  /** The running game's status in a tab, or null (end-to-end tests). */
  const gameStatus = async (tabId: number): Promise<GameStatus | null> => {
    const [res] = await api.scripting.executeScript({
      target: { tabId },
      func: readStatus as (...args: never[]) => unknown,
      args: [GAME_INSTANCE_KEY],
    });
    return (res?.result as GameStatus | null | undefined) ?? null;
  };

  return {
    toggleGame,
    gameReady,
    gameResume,
    gameClaim,
    /** Whether to show a once-per-profile notice: true the first time only (M2 N3). */
    noticeOnce: (notice: Notice): Promise<boolean> => notices.once(notice),
    linkUsed,
    gameDismissed,
    relayPageLoaded,
    installed,
    startup,
    endGame,
    inject,
    gameStatus,
    shortcut,
    stats,
    setConsent: telemetry.setConsent,
    consent: telemetry.state,
    telemetryIdle: telemetry.idle,
    /** A sample from the game: only frame buckets come from there (the worker counts the rest). */
    gameSample: telemetry.count,
    crash: telemetry.crash,
    /** Ghost runs (S12): kept on the device, the last 3 per page. */
    saveGhost: ghosts.save,
    ghostRuns: ghosts.list,
    inventory: bag,
    /** A Store operation (H1): admitted from the holder only. */
    op,
  };
};

export type Coordinator = ReturnType<typeof createCoordinator>;
