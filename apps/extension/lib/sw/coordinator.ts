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
// Every change to activeGame goes through the write queue (Section 7.2): each
// update is computed from the record as it stands and written at the next
// revision, and a handler acts on the record only after the write resolved.
// Between those writes, handlers still interleave at every await (tab probes,
// messages, the relay registration). game.ready therefore records the game (and
// registers the relay alongside) first, and checks afterwards that it still runs. A dismissal that came
// before the check is caught by the check (the page carries the mark a game
// leaves when it ends); one that comes after finds the record and ends the game
// itself.
import { holeStylesheet, MAX_SESSION_S, type ActiveGame, type Arrival, type Elsewhere, type Item, type Notice, type PageRef } from "@webwiz/protocol";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY, type GameStatus } from "../game-instance";
import { createActiveGameStore, type SessionArea } from "./active-game";
import { UNCHANGED } from "./record-queue";
import { ensureRelay, removeRelay, type ScriptingRegistry } from "./relay-registration";
import { createGhosts } from "./ghosts";
import { createInventory } from "./inventory";
import { createNotices } from "./notices";
import { createTelemetry, type TelemetryApi } from "./telemetry";

type ScriptResult = { result?: unknown };
export type CoordinatorApi = {
  scripting: ScriptingRegistry & {
    executeScript(injection: {
      target: { tabId: number };
      files?: string[];
      func?: (...args: never[]) => unknown;
      args?: unknown[];
    }): Promise<ScriptResult[]>;
    insertCSS(injection: { target: { tabId: number }; css: string }): Promise<void>;
    removeCSS(injection: { target: { tabId: number }; css: string }): Promise<void>;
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
export type Sender = { id?: string; url?: string; frameId?: number; tab?: { id?: number; url?: string } };

/** The manifest's command that summons and dismisses the game. */
export const TOGGLE_COMMAND = "toggle-game";

/** Another tab's Store request: it doesn't hold the game. */
const STALE = { ok: false, error: "stale" } as const;

/** Health a new game starts with, until tuning lives in content (M3). */
const STARTING_HP = 100;

// Runs inside the tab, so it must be self-contained.
function dismissIfRunning(key: string): "dismissed" | "absent" {
  const game = (globalThis as unknown as Record<string, { dismiss(): void } | undefined>)[key];
  if (!game) return "absent";
  game.dismiss();
  return "dismissed";
}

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

export const createCoordinator = (api: CoordinatorApi, now: () => number = Date.now, target: TelemetryTarget = NOWHERE) => {
  // The write queues live in this instance (Section 7.2), never in a module variable.
  const store = createActiveGameStore(api.storage.session);
  const telemetry = createTelemetry({ local: api.storage.local, ...target }, now);
  const ghosts = createGhosts(api.storage.local);
  // The Store (M2 S1): the hand and the bag, in local storage.
  const inventory = createInventory(api.storage.local, now);
  const notices = createNotices(api.storage.local);
  const readActive = async () => (await store.current()).value;
  /** Counters for the end-to-end suite (ADR-016 action item 3: one wake per page load at most). */
  const stats = { relayMessages: 0 };

  const inject = async (tabId: number): Promise<void> => {
    await api.scripting.executeScript({ target: { tabId }, files: ["/game.js"] });
  };

  /**
   * Ends the active game, or only the one held by `tabId`: no record, no relay.
   * Safe to call when nothing is active. Returns false when another tab holds the game.
   */
  const endGame = async (tabId?: number): Promise<boolean> => {
    const res = await store.write((game) => (game === null || (tabId !== undefined && game.tabId !== tabId) ? UNCHANGED : null));
    if (!res.ok) throw new Error("activeGame: stale after retries"); // nothing else writes it; see record-queue.ts
    if (res.value !== null) return false;
    await inventory.returnResting(); // the wizard left: what rested on the page is back in the bag (M2 S3)
    await removeRelay(api.scripting);
    if (res.previous !== null) {
      // A game ended: its length, and a batch (M1 PR I).
      const seconds = Math.min(MAX_SESSION_S, Math.max(0, Math.floor((now() - res.previous.startedAt) / 1000)));
      await telemetry.count({ metric: "session_length_s", value: seconds });
      await telemetry.flush();
    }
    return true;
  };

  /** Summon in the tab, or dismiss the game running there (which ends it). */
  const toggleGame = async (tabId: number): Promise<"summoned" | "dismissed" | "unavailable"> => {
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
    if (probe?.result === "dismissed") {
      await endGame(tabId); // unless another tab holds the game now
      return "dismissed";
    }
    try {
      await inject(tabId);
    } catch {
      return "unavailable";
    }
    // The summon page loaded before any relay registration, so it gets the relay
    // now, right behind game.js: without it, coming back to this page from the
    // back/forward cache wouldn't bring the game back (ADR-016, amendment 5).
    // Injected here and not after game.ready, so a link followed at once can't
    // beat it. Where the game started, the relay only listens for restores; on an
    // ineligible page it reports once, hears "stale" and removes itself.
    await api.scripting.executeScript({ target: { tabId }, files: ["/relay.js"] }).catch(() => undefined);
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
   * The game started on an eligible article in the sender's tab. Returns the item
   * in hand and keeps it (ADR-024, decision 4): whatever brought the page here (a
   * link followed with F or V, a mouse click, Back, a reload), it arrives held.
   * `page` is null on a special page, which has no identity (ADR-024, amendment 1).
   */
  const gameReady = async (tabId: number, page: PageRef | null): Promise<Arrival | Elsewhere> => {
    // One game at a time (M2 N3): while it still runs in another tab, the player
    // chooses (game.claim). A closed tab, an ended game or a tab gone to another
    // page doesn't hold it: the game moves without asking, as before.
    const current = await readActive();
    if (current && current.tabId !== tabId && (await stateIn(current.tabId)) === "running") return { elsewhere: true };
    return arrive(tabId, page, false) as Promise<Arrival>;
  };

  /**
   * The answer to "Bring him here?" (M2 N3): yes moves the game here as game.ready
   * does, the item in hand with it, and the old tab gets game.stop; no changes
   * nothing (the asking tab's game tears down by itself).
   */
  const gameClaim = async (tabId: number, confirm: boolean, page: PageRef | null): Promise<Arrival | null> =>
    confirm ? ((await arrive(tabId, page, false)) as Arrival) : null;

  /**
   * A page came back from the back/forward cache with its game paused (M2 N1,
   * Section 7.4): the same as game.ready while the game is still this tab's; null,
   * changing nothing, if it ended or moved to another tab while the page was away.
   */
  const gameResume = (tabId: number, page: PageRef | null): Promise<Arrival | null> => arrive(tabId, page, true);

  const arrive = async (tabId: number, page: PageRef | null, resume: boolean): Promise<Arrival | null> => {
    const written = store.write((current): ActiveGame | typeof UNCHANGED => {
      if (resume && current?.tabId !== tabId) return UNCHANGED; // never starts a game, nor takes one back
      if (!current) return { tabId, startedAt: now(), hp: STARTING_HP, spawn: { kind: "top" }, lastPage: page };
      return { ...current, tabId, lastPage: page };
    });
    if (resume) {
      const res = await written;
      if (!res.ok) throw new Error("activeGame: stale after retries");
      if (res.value?.tabId !== tabId) return null;
    }
    // The relay registers alongside the write, not after it: a link followed now
    // would otherwise load its page before the registration and lose the game
    // (relay.spec, "a link followed before the worker has handled game.ready").
    // That's safe because the write is already queued: a relay message from the
    // next page reads the record only after it (record-queue, `current`).
    const [res] = await Promise.all([written, ensureRelay(api.scripting)]);
    if (!res.ok) throw new Error("activeGame: stale after retries"); // a relay left registered finds no game and removes itself
    // A game starting anywhere means the wizard left the page he was on (a link, a
    // reload, another tab): what rested there is back in the bag (M2 S3).
    await inventory.returnResting();
    // The hand is in the Store (M2 S1): it outlives the game and the browser session.
    const hand = await inventory.held();
    if (res.previous === null) {
      // A summon (link travel and reloads keep the record): what waited goes first.
      await telemetry.flush();
      await telemetry.count({ metric: "summons", value: 1 });
    } else if (hand && !samePage(res.previous.lastPage, page)) {
      await telemetry.count({ metric: "items_carried", value: 1 }); // arrived on another page holding it
    }
    const arrival: Arrival = { held: hand, consent: await telemetry.state() };
    // Only once the move is in storage: the wizard moves here, the old tab's game
    // stops. A closed old tab is fine.
    if (res.previous && res.previous.tabId !== tabId) {
      await api.tabs.sendMessage(res.previous.tabId, { v: 1, t: "game.stop", reason: "moved" }).catch(() => undefined);
    }

    // Recorded first, checked second (see the top of this file).
    const state = await stateIn(tabId);
    if (state === "ended") {
      // Ended here: forget it, unless another tab holds the game now. With no record
      // at all, a dismissal already cleared it, possibly before ensureRelay above
      // registered the relay again, so the relay still has to go.
      await endGame(tabId);
      return { held: null, consent: arrival.consent };
    }
    return arrival;
  };

  /**
   * The player follows a link from the active game's tab (Section 7.3): where to
   * appear next goes into activeGame and the item in hand into the Store, and only
   * once both writes resolved does the game navigate. False from any other tab: it
   * doesn't hold the game, so it doesn't follow the link.
   */
  const linkUsed = async (tabId: number, linkText: string, held: Item | null): Promise<boolean> => {
    let recorded = false;
    const res = await store.write((current) => {
      if (current?.tabId !== tabId) return UNCHANGED;
      recorded = true;
      return { ...current, spawn: { kind: "fromLink", linkText } };
    });
    if (!res.ok || !recorded) return false;
    return (await inventory.setHand(held)).ok;
  };

  /** True when `tabId` holds the active game: only it may change the Store. */
  const holdsGame = async (tabId: number): Promise<boolean> => (await readActive())?.tabId === tabId;

  /**
   * What's in hand (ADR-024, decision 4), in the Store since M2 S1: written on every
   * confirmed grab, cleared (null) after a throw or put down. False from any other tab.
   */
  const held = async (tabId: number, item: Item | null): Promise<boolean> =>
    (await holdsGame(tabId)) && (await inventory.setHand(item)).ok;

  /** The game's Store requests (M2 S1): from the active game's tab only; reads from any. */
  const bag = {
    get: () => inventory.get(),
    add: async (tabId: number, item: Item, expectedRev: number) => ((await holdsGame(tabId)) ? inventory.add(item, expectedRev) : STALE),
    remove: async (tabId: number, itemId: string, expectedRev: number) => ((await holdsGame(tabId)) ? inventory.remove(itemId, expectedRev) : STALE),
    take: async (tabId: number, itemId: string, expectedRev: number) => ((await holdsGame(tabId)) ? inventory.take(itemId, expectedRev) : STALE),
    stow: async (tabId: number, expectedRev: number) => ((await holdsGame(tabId)) ? inventory.stow(expectedRev) : STALE),
    rest: async (tabId: number, itemId: string) => ((await holdsGame(tabId)) ? inventory.rest(itemId) : STALE),
  };

  /**
   * Holes (ADR-023): our stylesheet in the tab, swapped whole. The new one goes in
   * before the old one comes out, so nothing flashes back. Inserting needs the
   * active game's tab; removing never does (a game tearing down after it ended).
   */
  const pageStyle = async (tabId: number, hidden: readonly string[] | null, previous: readonly string[] | null): Promise<boolean> => {
    if (hidden !== null) {
      if ((await readActive())?.tabId !== tabId) return false;
      await api.scripting.insertCSS({ target: { tabId }, css: holeStylesheet(hidden) });
    }
    if (previous !== null) await api.scripting.removeCSS({ target: { tabId }, css: holeStylesheet(previous) });
    return true;
  };

  /** The player dismissed the game from inside it (Escape). */
  const gameDismissed = async (tabId: number): Promise<void> => {
    const current = await readActive();
    if (current?.tabId === tabId) await endGame(tabId);
  };

  /**
   * The relay saw a Wikipedia page load (or a page come back from the
   * back/forward cache). Answers whether a game is still active: when not, the
   * relay in that page stops listening, so pages from a finished game wake the
   * worker once at most.
   */
  const relayPageLoaded = async (sender: Sender): Promise<boolean> => {
    stats.relayMessages++;
    const tabId = sender.tab?.id;
    const current = await readActive();
    if (!current) {
      await removeRelay(api.scripting); // a stale registration: nothing is active
      return false;
    }
    if (tabId === current.tabId) {
      if (sender.frameId === 0) await inject(tabId); // idempotent: a running game just stays
      return true;
    }
    // Another tab: does the game tab still exist, still on Wikipedia? (Off our
    // hosts, its URL isn't visible to us, so it reads as not Wikipedia.)
    const gameTab = await api.tabs.get(current.tabId).catch(() => undefined);
    if (gameTab && isWikipediaUrl(gameTab.url)) return true;
    await endGame();
    return false;
  };

  /** The extension was installed or updated: a running game is orphaned anyway (Section 7.4). */
  const installed = async (): Promise<void> => {
    await inventory.ready(); // migrations run on install (Section 7.2), and before the Store's first use
    await inventory.stowOnUpdate(); // the hand goes back to the bag first, so an update loses nothing (M2 N2)
    await endGame();
  };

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
    held,
    gameDismissed,
    pageStyle,
    relayPageLoaded,
    installed,
    endGame,
    inject,
    gameStatus,
    shortcut,
    stats,
    setConsent: telemetry.setConsent,
    /** A sample from the game: only frame buckets come from there (the worker counts the rest). */
    gameSample: telemetry.count,
    crash: telemetry.crash,
    /** Ghost runs (S12): kept on the device, the last 3 per page. */
    saveGhost: ghosts.save,
    ghostRuns: ghosts.list,
    inventory: bag,
  };
};

export type Coordinator = ReturnType<typeof createCoordinator>;
