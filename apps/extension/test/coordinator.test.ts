import { describe, expect, it, vi } from "vitest";
import { createCoordinator, isWikipediaUrl, type CoordinatorApi } from "../lib/sw/coordinator";
import { RELAY_ID } from "../lib/sw/relay-registration";
import { GAME_INSTANCE_KEY } from "../lib/game-instance";

const page = (pageId: number) => ({ lang: "en", pageId, rev: 1000 + pageId });
const WIKI = "https://en.wikipedia.org/wiki/";

/** An in-memory browser: session storage, a content-script registry, tabs, and which tabs run a game. */
const fakeBrowser = () => {
  const session = new Map<string, unknown>();
  const local = new Map<string, unknown>();
  let registered: { id: string }[] = [];
  const tabs = new Map<number, { id: number; url?: string }>();
  const running = new Set<number>();
  /** Tabs whose page holds the mark a game leaves when it ends (dismissed, not navigated away). */
  const ended = new Set<number>();
  const unscriptable = new Set<number>();
  const injected: number[] = [];
  const relayInjected: number[] = [];
  const sent: [number, unknown][] = [];
  const styles: ["insert" | "remove", number, string][] = [];
  /** Runs just before the worker checks a tab's game state: a dismissal racing game.ready. */
  const hooks: { beforeStateCheck?: (tabId: number) => void; afterSet?: () => Promise<void> } = {};
  const dismiss = (tabId: number) => {
    running.delete(tabId);
    ended.add(tabId);
  };

  const commands: { name?: string; shortcut?: string }[] = [
    { name: "_execute_action", shortcut: "" },
    { name: "toggle-game", shortcut: "Ctrl+Shift+X" },
  ];
  const api: CoordinatorApi = {
    scripting: {
      executeScript: async (injection) => {
        const tabId = injection.target.tabId;
        if (unscriptable.has(tabId)) throw new Error("Cannot access contents of the page");
        switch (injection.func?.name) {
          case "dismissIfRunning":
            if (!running.has(tabId)) return [{ result: "absent" }];
            dismiss(tabId);
            return [{ result: "dismissed" }];
          case "gameState":
            hooks.beforeStateCheck?.(tabId);
            return [{ result: running.has(tabId) ? "running" : ended.has(tabId) ? "ended" : "absent" }];
          case undefined:
            break;
          default:
            throw new Error(`unexpected probe ${injection.func?.name}`);
        }
        if (injection.files?.[0] === "/relay.js") {
          relayInjected.push(tabId);
          return [{}];
        }
        injected.push(tabId);
        running.add(tabId);
        ended.delete(tabId);
        return [{}];
      },
      registerContentScripts: async (scripts) => {
        for (const s of scripts) {
          if (registered.some((r) => r.id === s.id)) throw new Error(`Duplicate script ID '${s.id}'`);
          registered.push({ id: s.id });
        }
      },
      unregisterContentScripts: async ({ ids }) => {
        if (!registered.some((r) => ids.includes(r.id))) throw new Error("Nonexistent script ID");
        registered = registered.filter((r) => !ids.includes(r.id));
      },
      getRegisteredContentScripts: async (filter) => registered.filter((r) => !filter || filter.ids.includes(r.id)),
      insertCSS: async ({ target, css }) => {
        styles.push(["insert", target.tabId, css]);
      },
      removeCSS: async ({ target, css }) => {
        styles.push(["remove", target.tabId, css]);
      },
    },
    storage: {
      local: {
        get: async (key) => (local.has(key) ? { [key]: local.get(key) } : {}),
        set: async (items) => {
          for (const [k, v] of Object.entries(items)) local.set(k, structuredClone(v));
        },
        remove: async (key) => {
          local.delete(key);
        },
      },
      session: {
        get: async (key) => (session.has(key) ? { [key]: session.get(key) } : {}),
        set: async (items) => {
          for (const [k, v] of Object.entries(items)) session.set(k, structuredClone(v));
          const after = hooks.afterSet;
          hooks.afterSet = undefined;
          await after?.();
        },
        remove: async (key) => {
          session.delete(key);
        },
      },
    },
    commands: {
      getAll: async () => commands.map((c) => ({ ...c })),
    },
    tabs: {
      get: async (tabId) => {
        const tab = tabs.get(tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}`);
        return tab;
      },
      sendMessage: async (tabId, message) => {
        if (!tabs.has(tabId)) throw new Error("Could not establish connection");
        sent.push([tabId, message]);
        if ((message as { t?: string }).t === "game.stop") running.delete(tabId);
      },
    },
  };
  const openTab = (id: number, url = WIKI + "Toaster") => tabs.set(id, { id, url });
  return {
    api,
    session,
    local,
    tabs,
    running,
    ended,
    dismiss,
    hooks,
    unscriptable,
    injected,
    relayInjected,
    sent,
    styles,
    commands,
    openTab,
    relayRegistered: () => registered.some((r) => r.id === RELAY_ID),
  };
};

/** Consent before the player answered the card: both switches off. */
const NOT_ASKED = { telemetry: false, crashReports: false, asked: false };

/** The game in the stored activeGame record ({ rev, game }), or null. */
const stored = (b: { session: Map<string, unknown> }): unknown => (b.session.get("activeGame") as { game?: unknown } | undefined)?.game ?? null;
/** The item in hand in the Store (M2 S1), or null. */
const hand = (b: { local: Map<string, unknown> }): unknown =>
  (b.local.get("inventory") as { items?: { held: boolean }[] } | undefined)?.items?.find((i) => i.held) ?? null;

const setup = () => {
  const b = fakeBrowser();
  let clock = 1_000;
  const c = createCoordinator(b.api, () => clock);
  return { b, c, tick: (ms: number) => (clock += ms) };
};

describe("summon and dismiss", () => {
  it("injects game.js when no game is running; the relay waits for game.ready", async () => {
    const { b, c } = setup();
    b.openTab(1);
    expect(await c.toggleGame(1)).toBe("summoned");
    expect(b.injected).toEqual([1]);
    expect(b.relayRegistered()).toBe(false);
  });

  it("does nothing on tabs it can't script", async () => {
    const { b, c } = setup();
    b.unscriptable.add(9);
    expect(await c.toggleGame(9)).toBe("unavailable");
  });

  it("ends the game on a second click: no record, no relay", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    await c.gameReady(1, page(1));
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("ends the game when the player dismisses it from inside (Escape), but only from the game tab", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(1));
    await c.gameDismissed(2);
    expect(b.relayRegistered()).toBe(true);
    await c.gameDismissed(1);
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });
});

describe("page.style: holes (ADR-023)", () => {
  const IMG = "body > *:nth-child(1) > *:nth-child(7)";
  it("inserts the new stylesheet before removing the old, for the active game's tab", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    expect(await c.pageStyle(1, [], null)).toBe(true);
    expect(await c.pageStyle(1, [IMG], [])).toBe(true);
    expect(b.styles.map(([op, tab, css]) => [op, tab, css.includes(IMG)])).toEqual([
      ["insert", 1, false],
      ["insert", 1, true],
      ["remove", 1, false],
    ]);
    expect(b.styles[0]![2]).toContain("::highlight(ww-hole)");
    expect(b.styles[1]![2]).toContain(`${IMG} { visibility: hidden !important; }`);
    expect(b.styles[1]![2]).not.toContain("display");
  });

  it("removes in any tab, but inserts only for the active game", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(7));
    expect(await c.pageStyle(2, [IMG], null)).toBe(false);
    expect(await c.pageStyle(2, null, [IMG])).toBe(true);
    expect(b.styles.map(([op, tab]) => [op, tab])).toEqual([["remove", 2]]);
  });
});

describe("game.ready", () => {
  it("records the active game and registers the relay", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    expect(stored(b)).toEqual({ tabId: 1, startedAt: 1_000, hp: 100, spawn: { kind: "top" }, lastPage: page(7) });
    expect(b.relayRegistered()).toBe(true);
  });

  it("on the next article in the same tab, updates the page and keeps the game", async () => {
    const { b, c, tick } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    tick(5_000);
    await c.gameReady(1, page(8));
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, lastPage: page(8) });
  });

  it("on a special page, records the game with no page, and keeps the item in hand (ADR-024, amendment 1)", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, null);
    expect(stored(b)).toEqual({ tabId: 1, startedAt: 1_000, hp: 100, spawn: { kind: "top" }, lastPage: null });
    expect(b.relayRegistered()).toBe(true);
    await c.gameReady(1, page(7));
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, lastPage: page(7) });
  });

  it("tolerates a relay still registered from an earlier worker life", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await b.api.scripting.registerContentScripts([{ id: RELAY_ID } as never]);
    await expect(c.gameReady(1, page(1))).resolves.toEqual({ held: null, consent: NOT_ASKED });
    expect(b.relayRegistered()).toBe(true);
  });

  it("from another tab, once the player brings him (M2 N3), moves the game there: the old tab gets game.stop", async () => {
    const { b, c, tick } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.toggleGame(1);
    await c.gameReady(1, page(1));
    tick(1_000);
    await c.toggleGame(2);
    expect(await c.gameReady(2, page(2))).toEqual({ elsewhere: true });
    await c.gameClaim(2, true, page(2));
    expect(b.sent).toEqual([[1, { v: 1, t: "game.stop", reason: "moved" }]]);
    expect(b.running.has(1)).toBe(false);
    expect(stored(b)).toMatchObject({ tabId: 2, startedAt: 1_000, lastPage: page(2) });
    expect(b.relayRegistered()).toBe(true);
  });

  it("tells the old tab to stop only once the move is in storage (Section 7.2)", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.toggleGame(1);
    await c.gameReady(1, page(1));
    await c.toggleGame(2);
    let sentWhileWriting: number | undefined;
    await c.gameReady(2, page(2)); // "Bring him here?"
    b.hooks.afterSet = async () => {
      sentWhileWriting = b.sent.length; // storage.set hasn't resolved yet
    };
    await c.gameClaim(2, true, page(2));
    expect(sentWhileWriting).toBe(0);
    expect(b.sent).toEqual([[1, { v: 1, t: "game.stop", reason: "moved" }]]);
    expect(b.session.get("activeGame")).toMatchObject({ rev: 2, game: { tabId: 2 } });
  });

  it("moves the game even when the old tab is already gone", async () => {
    const { b, c } = setup();
    b.openTab(2);
    await c.gameReady(1, page(1)); // tab 1 never existed as far as tabs.get knows
    await expect(c.gameReady(2, page(2))).resolves.toEqual({ held: null, consent: NOT_ASKED });
    expect(stored(b)).toMatchObject({ tabId: 2 });
  });
});

const item = (id: string) => ({
  id,
  snapshot: { kind: "heading" as const, text: "History", role: "h2" as const, w: 6, h: 1.5 },
  source: { ...page(7), normVersion: 2, anchor: { kind: "box" as const, block: { fp: 1, occ: 0, sec: 2, ord: 4, quote: "History", copies: 1 }, u: 0, v: 0 } },
  held: true,
  acquiredAt: 1_000,
  origin: "local" as const,
  season: "s0" as const,
});

describe("game.linkUsed: following a link with the item in hand (Section 7.3; M1 PR H)", () => {
  it("records where to appear and the item, then the next page's game.ready hands it over once", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    expect(await c.linkUsed(1, "Kettle", item("it-1"))).toBe(true);
    expect(stored(b)).toMatchObject({ spawn: { kind: "fromLink", linkText: "Kettle" } });
    expect(stored(b)).not.toHaveProperty("held"); // the hand is in the Store (M2 S1)
    expect(hand(b)).toEqual(item("it-1"));
    expect(await c.gameReady(1, page(8))).toEqual({ held: item("it-1"), consent: NOT_ASKED });
    // Kept while held (ADR-024, decision 4): a reload or a Back brings it again.
    expect(hand(b)).toEqual(item("it-1"));
    expect(await c.gameReady(1, page(8))).toEqual({ held: item("it-1"), consent: NOT_ASKED });
  });

  it("empty hands clear an item left from before", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    await c.linkUsed(1, "Kettle", item("it-1"));
    expect(await c.linkUsed(1, "Toaster", null)).toBe(true);
    expect(hand(b)).toBeNull();
  });

  it("is refused from a tab that doesn't hold the game, and with no game at all", async () => {
    const { b, c } = setup();
    expect(await c.linkUsed(1, "Kettle", item("it-1"))).toBe(false);
    expect(stored(b)).toBeNull();
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(7));
    expect(await c.linkUsed(2, "Kettle", item("it-1"))).toBe(false);
    expect(hand(b)).toBeNull();
  });
});

describe("game.held: what's in hand, kept through any navigation (ADR-024, decision 4)", () => {
  it("a grant writes it and the next page's game.ready returns it; a throw clears it", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    expect(await c.held(1, item("it-2"))).toBe(true);
    expect(stored(b)).toMatchObject({ spawn: { kind: "top" } });
    expect(hand(b)).toEqual(item("it-2"));
    expect(await c.gameReady(1, page(9))).toEqual({ held: item("it-2"), consent: NOT_ASKED }); // a mouse click on a link
    expect(await c.gameReady(1, page(7))).toEqual({ held: item("it-2"), consent: NOT_ASKED }); // and Back
    expect(await c.held(1, null)).toBe(true);
    expect(hand(b)).toBeNull();
    expect(await c.gameReady(1, page(9))).toEqual({ held: null, consent: NOT_ASKED });
  });

  it("is refused from a tab that doesn't hold the game, and with no game at all", async () => {
    const { b, c } = setup();
    expect(await c.held(1, item("it-2"))).toBe(false);
    expect(stored(b)).toBeNull();
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(7));
    expect(await c.held(2, item("it-2"))).toBe(false);
    expect(hand(b)).toBeNull();
  });
});

describe("game.ready racing a dismissal (no lock: the worker checks after recording)", () => {
  it("a second click during start-up, before game.ready arrives, leaves no game recorded", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    expect(await c.toggleGame(1)).toBe("dismissed"); // the game started, but game.ready is still on its way
    await c.gameReady(1, page(1));
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a dismissal landing while game.ready is being recorded leaves no game recorded", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => b.dismiss(tabId); // after the record is written, before the check
    await c.gameReady(1, page(1));
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a dismissal that ends the game before game.ready registers the relay leaves no relay behind", async () => {
    // Found by sweeping double-click gaps in Chromium: at 2–4 ms, the toolbar's endGame ran
    // between game.ready's write and its registration, so the relay outlived the record.
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    let dismissal: Promise<unknown> = Promise.resolve();
    b.hooks.afterSet = async () => {
      b.dismiss(1);
      // The second click's dismissal, arriving while the record is being written: it
      // queues behind that write, then runs beside game.ready's relay registration.
      dismissal = c.endGame();
    };
    await c.gameReady(1, page(1));
    await dismissal;
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("an ended page doesn't end a game that has moved to another tab meanwhile", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => {
      b.dismiss(tabId);
      // Written from outside this coordinator's queue, at a later revision.
      b.session.set("activeGame", { rev: 50, game: { tabId: 2, startedAt: 1, hp: 100, spawn: { kind: "top" }, lastPage: page(2) } });
    };
    await c.gameReady(1, page(1));
    expect(stored(b)).toMatchObject({ tabId: 2 });
    expect(b.relayRegistered()).toBe(true);
  });

  it("a dismissal after the check finds the record and ends the game itself", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    await c.gameReady(1, page(1));
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a page still loading in the game tab (no game yet, no ended mark) keeps the game", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => b.running.delete(tabId); // the player followed a link at once
    await c.gameReady(1, page(1));
    expect(stored(b)).toMatchObject({ tabId: 1 });
    expect(b.relayRegistered()).toBe(true);
  });
});

describe("the relay in the summon page (back/forward cache, ADR-016)", () => {
  it("is injected right behind game.js at the summon, before game.ready can arrive", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.toggleGame(1);
    expect(b.injected).toEqual([1]);
    expect(b.relayInjected).toEqual([1]); // already there if the player follows a link at once
    await c.gameReady(1, page(1));
    await c.gameReady(1, page(2));
    expect(b.relayInjected).toEqual([1]); // game.ready never injects it; later pages have the registered relay
    await c.toggleGame(2);
    expect(b.relayInjected).toEqual([1, 2]); // a summon in another tab gives that page its relay too
  });

  it("isn't injected when the summon finds a game to dismiss, or a page it can't script", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    await c.toggleGame(1); // dismissed
    b.unscriptable.add(9);
    await c.toggleGame(9);
    expect(b.relayInjected).toEqual([1]);
  });

  it("a page the worker can no longer script doesn't fail game.ready", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => b.unscriptable.add(tabId);
    await expect(c.gameReady(1, page(1))).resolves.toEqual({ held: null, consent: NOT_ASKED });
    expect(stored(b)).toMatchObject({ tabId: 1 });
  });
});

describe("relay.pageLoaded (ADR-016)", () => {
  const playing = async () => {
    const s = setup();
    s.b.openTab(1);
    s.b.openTab(2);
    await s.c.toggleGame(1);
    await s.c.gameReady(1, page(1));
    s.b.injected.length = 0;
    return s;
  };

  it("re-injects the game in the game tab's top frame", async () => {
    const { b, c } = await playing();
    await c.relayPageLoaded({ tab: { id: 1 }, frameId: 0 });
    expect(b.injected).toEqual([1]);
  });

  it("ignores frames inside the game tab", async () => {
    const { b, c } = await playing();
    await c.relayPageLoaded({ tab: { id: 1 }, frameId: 3 });
    expect(b.injected).toEqual([]);
  });

  it("ignores other tabs while the game tab is still on Wikipedia", async () => {
    const { b, c } = await playing();
    await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 });
    expect(b.injected).toEqual([]);
    expect(b.relayRegistered()).toBe(true);
  });

  it("ends the game when the game tab has closed", async () => {
    const { b, c } = await playing();
    b.tabs.delete(1);
    await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 });
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("ends the game when the game tab has left Wikipedia (its URL is no longer visible to us)", async () => {
    const { b, c } = await playing();
    b.tabs.set(1, { id: 1 });
    await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 });
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("removes a stale registration when no game is active", async () => {
    const { b, c } = setup();
    await b.api.scripting.registerContentScripts([{ id: RELAY_ID } as never]);
    await c.relayPageLoaded({ tab: { id: 5 }, frameId: 0 });
    expect(b.relayRegistered()).toBe(false);
  });

  it("says whether a game is still active, so a relay in a page from a finished game removes itself", async () => {
    const { b, c } = await playing();
    expect(await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 })).toBe(true);
    b.tabs.delete(1);
    expect(await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 })).toBe(false); // that load ended it
    expect(await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 })).toBe(false); // nothing active
  });

  it("counts every relay message, for the one-wake-per-load check", async () => {
    const { c } = await playing();
    await c.relayPageLoaded({ tab: { id: 2 }, frameId: 0 });
    await c.relayPageLoaded({ tab: { id: 1 }, frameId: 0 });
    expect(c.stats.relayMessages).toBe(2);
  });
});

describe("robustness", () => {
  it("cleans up on install or update: no record, no relay", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(1));
    await c.installed();
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("treats a corrupt activeGame record as none, and removes it", async () => {
    const { b, c } = setup();
    b.session.set("activeGame", { tabId: "one" });
    await c.relayPageLoaded({ tab: { id: 1 }, frameId: 0 });
    expect(b.session.has("activeGame")).toBe(false);
  });

  it("runs a self-contained probe that dismisses a running instance", async () => {
    const executeScript = vi.fn(async () => [{ result: "absent" }]);
    const c = createCoordinator({ ...fakeBrowser().api, scripting: { ...fakeBrowser().api.scripting, executeScript } });
    await c.toggleGame(1);
    const probe = (executeScript.mock.calls[0] as unknown as [{ func: (key: string) => string; args: string[] }])[0];
    expect(probe.args).toEqual([GAME_INSTANCE_KEY]);
    const g = globalThis as unknown as Record<string, unknown>;
    const dismiss = vi.fn();
    g["__probeTest"] = { dismiss };
    expect(probe.func("__probeTest")).toBe("dismissed");
    expect(dismiss).toHaveBeenCalledOnce();
    delete g["__probeTest"];
    expect(probe.func("__probeTest")).toBe("absent");
  });
});

describe("shortcut (the pause menu's Controls)", () => {
  it("reports the toggle command's shortcut, and empty when Chrome assigned none", async () => {
    const b = fakeBrowser();
    const c = createCoordinator(b.api);
    expect(await c.shortcut()).toBe("Ctrl+Shift+X");
    b.commands[1]!.shortcut = "";
    expect(await c.shortcut()).toBe("");
    b.commands.splice(1, 1);
    expect(await c.shortcut()).toBe("");
  });
});

describe("isWikipediaUrl", () => {
  it.each(["https://en.wikipedia.org/wiki/Toaster", "https://en.m.wikipedia.org/wiki/Toaster"])("accepts %s", (url) => {
    expect(isWikipediaUrl(url)).toBe(true);
  });
  it.each([undefined, "", "http://en.wikipedia.org/wiki/X", "https://en.wikipedia.org.evil.example/", "chrome://extensions", "https://wikipedia.org/"])(
    "rejects %s",
    (url) => {
      expect(isWikipediaUrl(url)).toBe(false);
    },
  );
});

describe("stats the worker counts itself (M1 PR I)", () => {
  const withSink = () => {
    const b = fakeBrowser();
    let clock = 1_000;
    const posts: { samples: { metric: string; value: number }[] }[] = [];
    const c = createCoordinator(b.api, () => clock, {
      endpoint: "http://127.0.0.1:9/telemetry",
      fetch: async (_url, init) => {
        posts.push(JSON.parse(String(init.body)));
        return { ok: true };
      },
    });
    return { b, c, posts, tick: (ms: number) => (clock += ms) };
  };

  it("a summon, an item carried to another page and the session's length, in one batch when the game ends", async () => {
    const { b, c, posts, tick } = withSink();
    b.openTab(1);
    await c.setConsent(true, false);
    await c.toggleGame(1);
    await c.gameReady(1, page(7));
    await c.held(1, item("it-1"));
    await c.gameReady(1, page(7)); // a reload: not carried anywhere
    await c.linkUsed(1, "Kettle", item("it-1"));
    await c.gameReady(1, page(8));
    tick(90_500);
    await c.endGame(1);
    expect(posts).toEqual([
      {
        v: 1,
        samples: [
          { metric: "summons", value: 1 },
          { metric: "items_carried", value: 1 },
          { metric: "session_length_s", value: 90 },
        ],
        crashes: [],
      },
    ]);
  });

  it("counts nothing without consent, and the arrival says the player wasn't asked", async () => {
    const { b, c, posts } = withSink();
    b.openTab(1);
    await c.toggleGame(1);
    expect(await c.gameReady(1, page(7))).toEqual({ held: null, consent: NOT_ASKED });
    await c.endGame(1);
    expect(posts).toEqual([]);
    expect(b.local.get("telemetryBuffer")).toBeUndefined();
  });
});

describe("the Store's requests (M2 S1): writes from the active game's tab only", () => {
  it("answers stale to another tab and to no game; reads from any tab", async () => {
    const { b, c } = setup();
    const bagged = { ...item("it-5"), held: false };
    expect(await c.inventory.add(1, bagged, 0)).toEqual({ ok: false, error: "stale" }); // no game
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(7));
    expect(await c.inventory.add(2, bagged, 0)).toEqual({ ok: false, error: "stale" });
    expect(await c.inventory.add(1, bagged, 0)).toEqual({ ok: true, data: { rev: 1 } });
    expect(await c.inventory.take(2, "it-5", 1)).toEqual({ ok: false, error: "stale" });
    expect(await c.inventory.take(1, "it-5", 1)).toEqual({ ok: true, data: { rev: 2 } });
    expect(hand(b)).toEqual(item("it-5"));
    expect(await c.inventory.get()).toMatchObject({ rev: 2, items: [item("it-5")] });
    // The hand outlives the game: the next summon arrives holding it (M2 S1).
    await c.endGame();
    expect(await c.gameReady(1, page(9))).toMatchObject({ held: item("it-5") });
  });
});

describe("where items live (M2 S3): resting items come back to the bag when the wizard leaves", () => {
  const rested = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  it("on the next game.ready (a link, a reload, another page) and when the game ends; rest from the active tab only", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(7));
    expect(await c.held(1, item("it-5"))).toBe(true);
    expect(await c.inventory.rest(2, "it-5")).toEqual({ ok: false, error: "stale" });
    expect(await c.inventory.rest(1, "it-5")).toMatchObject({ ok: true });
    expect(await rested(b)).toEqual([{ ...item("it-5"), held: false, resting: true }]);
    // The next page: back in the bag, and nothing arrives in hand.
    expect(await c.gameReady(1, page(8))).toMatchObject({ held: null });
    expect(await rested(b)).toEqual([{ ...item("it-5"), held: false }]);
    // Grabbed again from the bag, left resting, then the game ends: back in the bag.
    expect(await c.held(1, item("it-5"))).toBe(true);
    expect(await c.inventory.rest(1, "it-5")).toMatchObject({ ok: true });
    await c.endGame();
    expect(await rested(b)).toEqual([{ ...item("it-5"), held: false }]);
  });
});

describe("game.resume (M2 N1): a page back from the back/forward cache", () => {
  const items = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  it("resumes this tab's game: the page is the game's again, what rested elsewhere is back in the bag, the hand comes back", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    expect(await c.held(1, item("it-5"))).toBe(true);
    await c.gameReady(1, page(8)); // a link, the item in hand
    expect(await c.inventory.rest(1, "it-5")).toMatchObject({ ok: true }); // put down on page 8
    // Back: page 7 comes from the cache.
    expect(await c.gameResume(1, page(7))).toMatchObject({ held: null });
    expect(await items(b)).toEqual([{ ...item("it-5"), held: false }]);
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, lastPage: page(7) });
    // Taken in hand again, then Forward: page 8 resumes holding it.
    expect(await c.held(1, item("it-5"))).toBe(true);
    expect(await c.gameResume(1, page(8))).toMatchObject({ held: { id: "it-5" } });
  });

  it("answers null after the game ended, and starts nothing", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    await c.endGame();
    expect(await c.gameResume(1, page(7))).toBeNull();
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("answers null when the game moved to another tab meanwhile, and leaves it there", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.gameReady(1, page(7));
    await c.gameReady(2, page(9));
    expect(await c.gameResume(1, page(7))).toBeNull();
    expect(stored(b)).toMatchObject({ tabId: 2, lastPage: page(9) });
  });
});

describe("an update (M2 N2): the hand goes back to the bag, then the game ends", () => {
  const items = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  it("stows the item in hand, clears the game and the relay", async () => {
    const { b, c } = setup();
    b.openTab(1);
    await c.gameReady(1, page(7));
    expect(await c.held(1, item("it-5"))).toBe(true);
    await c.installed();
    expect(await items(b)).toEqual([{ ...item("it-5"), held: false }]);
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("with the bag full, the item stays in hand: kept, and back in hand at the next summon", async () => {
    const { b, c } = setup();
    b.openTab(1);
    const full = Array.from({ length: 40 }, (_, n) => ({ ...item(`it-b${n}`), held: false }));
    b.local.set("inventory", { rev: 1, items: [...full, item("it-5")] });
    await c.installed();
    expect((await items(b)).filter((i) => (i as { held: boolean }).held)).toEqual([item("it-5")]);
    expect(await c.gameReady(1, page(7))).toMatchObject({ held: { id: "it-5" } });
  });
});

describe("where's my wizard (M2 N3): one game across tabs", () => {
  const items = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  const twoGames = async () => {
    const s = setup();
    s.b.openTab(1);
    s.b.openTab(2);
    await s.c.toggleGame(1);
    await s.c.gameReady(1, page(1));
    expect(await s.c.held(1, item("it-5"))).toBe(true);
    await s.c.toggleGame(2);
    return s;
  };

  it("game.ready while the game runs in another tab changes nothing and answers elsewhere", async () => {
    const { b, c } = await twoGames();
    const before = structuredClone(b.session.get("activeGame"));
    expect(await c.gameReady(2, page(2))).toEqual({ elsewhere: true });
    expect(b.session.get("activeGame")).toEqual(before);
    expect(b.sent).toEqual([]);
    expect(b.running.has(1)).toBe(true);
    expect(hand(b)).toEqual(item("it-5"));
  });

  it("yes: the game moves here holding the item; the old tab stops; one item, in hand", async () => {
    const { b, c } = await twoGames();
    await c.gameReady(2, page(2));
    expect(await c.gameClaim(2, true, page(2))).toMatchObject({ held: { id: "it-5" } });
    expect(b.sent).toEqual([[1, { v: 1, t: "game.stop", reason: "moved" }]]);
    expect(stored(b)).toMatchObject({ tabId: 2, lastPage: page(2) });
    expect(await items(b)).toEqual([item("it-5")]);
  });

  it("no: nothing changes, the first tab keeps the wizard", async () => {
    const { b, c } = await twoGames();
    await c.gameReady(2, page(2));
    const before = structuredClone(b.session.get("activeGame"));
    expect(await c.gameClaim(2, false, page(2))).toBeNull();
    expect(b.session.get("activeGame")).toEqual(before);
    expect(b.sent).toEqual([]);
    expect(b.running.has(1)).toBe(true);
  });

  it("moves without asking when the old tab's game no longer runs (ended, closed, or on another page)", async () => {
    for (const leave of ["dismissed", "closed", "navigated"] as const) {
      const { b, c } = await twoGames();
      if (leave === "dismissed") b.dismiss(1);
      if (leave === "closed") b.unscriptable.add(1);
      if (leave === "navigated") b.running.delete(1);
      expect(await c.gameReady(2, page(2))).toMatchObject({ held: { id: "it-5" } });
      expect(stored(b)).toMatchObject({ tabId: 2 });
    }
  });

  it("the badges notice: shown once per profile, whichever tab asks", async () => {
    const { c } = setup();
    const [first, second] = await Promise.all([c.noticeOnce("badges"), c.noticeOnce("badges")]);
    expect([first, second].sort()).toEqual([false, true]);
    expect(await c.noticeOnce("badges")).toBe(false);
  });
});
