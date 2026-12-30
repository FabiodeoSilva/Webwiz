import type { Item, OpPayload } from "@webwiz/protocol";
import { describe, expect, it, vi } from "vitest";
import { createCoordinator, isWikipediaUrl, type CoordinatorHooks, type From, type TelemetryTarget } from "../lib/sw/coordinator";
import { fakeBrowser } from "./support/fake-browser";
import { RELAY_ID } from "../lib/sw/relay-registration";
import { GAME_INSTANCE_KEY } from "../lib/game-instance";

const page = (pageId: number) => ({ lang: "en", pageId, rev: 1000 + pageId });


/** Consent before the player answered the card: both switches off. */
const NOT_ASKED = { telemetry: false, crashReports: false, asked: false };

/** The game in the stored activeGame record ({ rev, game }), or null. */
const stored = (b: { session: Map<string, unknown> }): unknown => (b.session.get("activeGame") as { game?: unknown } | undefined)?.game ?? null;
/** The item in hand in the Store (M2 S1), or null. */
const hand = (b: { local: Map<string, unknown> }): unknown =>
  (b.local.get("inventory") as { items?: { held: boolean }[] } | undefined)?.items?.find((i) => i.held) ?? null;

/** A namespace as the worker mints it. */
const NS = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
/** game.ready's reply before consent was asked. */
const arrival = (held: unknown, keptInHand = false) => ({ held, consent: NOT_ASKED, ns: NS, keptInHand });
/** A namespace nobody holds. */
const NO_NS = "00000000-0000-4000-8000-000000000000";

const setup = (target?: TelemetryTarget, hooks?: CoordinatorHooks) => {
  const b = fakeBrowser();
  let clock = 1_000;
  const c0 = createCoordinator(b.api, () => clock, target, hooks);
  // The game in a document remembers the namespace it was handed, as the real one does
  // (the toolbar's probe reports it, R2).
  const heard = <T,>(documentId: string, a: T): T => {
    if (a && typeof a === "object" && "ns" in a) b.instanceNs.set(documentId, (a as { ns: string }).ns);
    return a;
  };
  const c: typeof c0 = {
    ...c0,
    gameReady: async (f, p) => heard(f.documentId, await c0.gameReady(f, p)),
    gameResume: async (f, p, at) => heard(f.documentId, await c0.gameResume(f, p, at)),
    gameClaim: async (f, confirm, p) => heard(f.documentId, await c0.gameClaim(f, confirm, p)),
  };
  const tick = (ms: number) => (clock += ms);
  /** A message from the tab's current document, top frame. */
  const from = (tabId: number, over: Partial<From> = {}): From => ({ tabId, documentId: b.doc(tabId), frameId: 0, ...over });
  /** The toolbar, then the game's game.ready. */
  const summon = async (tabId: number, p: ReturnType<typeof page> | null) => {
    await c.toggleGame(tabId);
    return c.gameReady(from(tabId), p);
  };
  /** A new document in the tab, reported by the relay a moment later. */
  const load = (tabId: number) => {
    b.navigate(tabId);
    tick(10);
    return c.relayPageLoaded(from(tabId), clock);
  };
  /** A link followed or a reload: the new page's claim, then its game's game.ready. */
  const travel = async (tabId: number, p: ReturnType<typeof page> | null) => {
    await load(tabId);
    return c.gameReady(from(tabId), p);
  };
  /**
   * A Store operation from `sender` (H1), numbered as the game numbers it: in the
   * stored holder's namespace, one past the worker's high-water mark.
   */
  const op = (sender: From, payload: OpPayload) => {
    const ns = (stored(b) as { ns?: string } | null)?.ns ?? NO_NS;
    const hw = (b.local.get("inventory") as { hw?: Record<string, number> } | undefined)?.hw?.[ns] ?? 0;
    return c.op(sender, { ns, seq: hw + 1, payload });
  };
  /** What's in hand, as the game confirms it: true when the worker wrote it. */
  const held = async (sender: From, it: Item | null) => (await op(sender, { kind: "hand", item: it })).status === "ok";
  return { b, c, tick, from, summon, load, travel, op, held, now: () => clock };
};

describe("summon and dismiss", () => {
  it("injects game.js into the probed document and pins it as the holder; the relay waits for game.ready", async () => {
    const { b, c } = setup();
    b.openTab(1);
    expect(await c.toggleGame(1)).toBe("summoned");
    expect(b.injected).toEqual([1]);
    expect(b.relayRegistered()).toBe(false);
    expect(stored(b)).toMatchObject({ tabId: 1, documentId: b.doc(1), epoch: 1, ns: NS, activation: 1_000, state: "starting" });
  });

  it("withdraws the summon's claim when the game declines the page, and counts no summon", async () => {
    for (const declined of ["closed", "ineligible", "no-identity", "orphaned"]) {
      const { b, c } = setup();
      b.openTab(1);
      b.declines.set(1, declined);
      expect(await c.toggleGame(1)).toBe("summoned");
      expect(stored(b)).toBeNull();
      expect(b.relayInjected).toEqual([1]); // it reports once, hears stale and removes itself
      expect(b.local.get("telemetryBuffer")).toBeUndefined();
    }
  });

  it("withdraws the claim when the document left before game.js got in", async () => {
    const { b, c } = setup();
    b.openTab(1);
    const probe = b.api.scripting.executeScript;
    b.api.scripting.executeScript = async (injection) => {
      if (injection.files?.[0] === "/game.js") b.navigate(1); // a link followed between the probe and the injection
      return probe(injection);
    };
    expect(await c.toggleGame(1)).toBe("unavailable");
    expect(stored(b)).toBeNull();
  });

  it("does nothing on tabs it can't script", async () => {
    const { b, c } = setup();
    b.unscriptable.add(9);
    expect(await c.toggleGame(9)).toBe("unavailable");
  });

  it("ends the game on a second click: no record, no relay", async () => {
    const { b, c, summon } = setup();
    b.openTab(1);
    await summon(1, page(1));
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("ends the game when the player dismisses it from inside (Escape), but only from the holder", async () => {
    const { b, c, from, summon } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(1));
    await c.gameDismissed(from(2));
    await c.gameDismissed(from(1, { frameId: 4 }));
    expect(b.relayRegistered()).toBe(true);
    await c.gameDismissed(from(1));
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });
});

describe("game.ready", () => {
  it("makes the summoned document's game active and registers the relay", async () => {
    const { b, summon } = setup();
    b.openTab(1);
    expect(await summon(1, page(7))).toEqual(arrival(null));
    expect(stored(b)).toEqual({
      tabId: 1,
      startedAt: 1_000,
      hp: 100,
      spawn: { kind: "top" },
      lastPage: page(7),
      documentId: b.doc(1),
      epoch: 1,
      ns: NS,
      activation: 1_000,
      state: "active",
    });
    expect(b.relayRegistered()).toBe(true);
  });

  it("hands the game the namespace of its document's claim", async () => {
    const { b, summon, travel } = setup();
    b.openTab(1);
    const first = (await summon(1, page(7))) as { ns: string };
    expect(first.ns).toBe((stored(b) as { ns: string }).ns);
    const next = (await travel(1, page(8))) as { ns: string };
    expect(next.ns).toBe((stored(b) as { ns: string }).ns);
    expect(next.ns).not.toBe(first.ns);
  });

  it("on the next article in the same tab, updates the page and keeps the game", async () => {
    const { b, tick, summon, travel } = setup();
    b.openTab(1);
    await summon(1, page(7));
    tick(5_000);
    await travel(1, page(8));
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, lastPage: page(8), epoch: 2, state: "active" });
  });

  it("on a special page, records the game with no page, and keeps the item in hand (ADR-024, amendment 1)", async () => {
    const { b, summon, travel } = setup();
    b.openTab(1);
    await summon(1, null);
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, hp: 100, spawn: { kind: "top" }, lastPage: null });
    expect(b.relayRegistered()).toBe(true);
    await travel(1, page(7));
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, lastPage: page(7) });
  });

  it("tolerates a relay still registered from an earlier worker life", async () => {
    const { b, summon } = setup();
    b.openTab(1);
    await b.api.scripting.registerContentScripts([{ id: RELAY_ID } as never]);
    await expect(summon(1, page(1))).resolves.toEqual(arrival(null));
    expect(b.relayRegistered()).toBe(true);
  });

  it("from another tab, once the player brings him (M2 N3), moves the game there: the old tab gets game.stop", async () => {
    const { b, c, tick, from, summon } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(1));
    tick(1_000);
    await c.toggleGame(2);
    expect(await c.gameReady(from(2), page(2))).toEqual({ elsewhere: true });
    await c.gameClaim(from(2), true, page(2));
    expect(b.sent).toEqual([[1, { v: 1, t: "game.stop", reason: "moved" }]]);
    expect(b.running.has(1)).toBe(false);
    expect(stored(b)).toMatchObject({ tabId: 2, startedAt: 1_000, lastPage: page(2), documentId: b.doc(2), epoch: 2, activation: 2_000, state: "active" });
    expect(b.relayRegistered()).toBe(true);
  });

  it("tells the old tab to stop only once the move is in storage (Section 7.2)", async () => {
    const { b, c, from, summon } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(1));
    await c.toggleGame(2);
    let sentWhileWriting: number | undefined;
    await c.gameReady(from(2), page(2)); // "Bring him here?"
    b.hooks.afterSet = async () => {
      sentWhileWriting = b.sent.length; // storage.set hasn't resolved yet
    };
    await c.gameClaim(from(2), true, page(2));
    expect(sentWhileWriting).toBe(0);
    expect(b.sent).toEqual([[1, { v: 1, t: "game.stop", reason: "moved" }]]);
    expect(b.session.get("activeGame")).toMatchObject({ rev: 4, game: { tabId: 2 } }); // the summon, game.ready, the claim, its page
  });

  it("moves the game even when the old tab is already gone", async () => {
    const { b, summon } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(1));
    b.tabs.delete(1);
    b.unscriptable.add(1);
    await expect(summon(2, page(2))).resolves.toEqual(arrival(null));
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
    const { b, c, from, summon, travel } = setup();
    b.openTab(1);
    await summon(1, page(7));
    expect(await c.linkUsed(from(1), "Kettle", item("it-1"))).toBe(true);
    expect(stored(b)).toMatchObject({ spawn: { kind: "fromLink", linkText: "Kettle" } });
    expect(stored(b)).not.toHaveProperty("held"); // the hand is in the Store (M2 S1)
    expect(hand(b)).toEqual(item("it-1"));
    expect(await travel(1, page(8))).toEqual(arrival(item("it-1")));
    // Kept while held (ADR-024, decision 4): a reload or a Back brings it again.
    expect(hand(b)).toEqual(item("it-1"));
    expect(await travel(1, page(8))).toEqual(arrival(item("it-1")));
  });

  it("empty hands clear an item left from before", async () => {
    const { b, c, from, summon } = setup();
    b.openTab(1);
    await summon(1, page(7));
    await c.linkUsed(from(1), "Kettle", item("it-1"));
    expect(await c.linkUsed(from(1), "Toaster", null)).toBe(true);
    expect(hand(b)).toBeNull();
  });

  it("is refused from a document that doesn't hold the game, and with no game at all", async () => {
    const { b, c, from, summon, load } = setup();
    b.openTab(1);
    b.openTab(2);
    expect(await c.linkUsed(from(1), "Kettle", item("it-1"))).toBe(false);
    expect(stored(b)).toBeNull();
    await summon(1, page(7));
    const old = from(1);
    expect(await c.linkUsed(from(2), "Kettle", item("it-1"))).toBe(false);
    await load(1); // a later page in the same tab claims it
    expect(await c.linkUsed(old, "Kettle", item("it-1"))).toBe(false);
    expect(hand(b)).toBeNull();
    expect(stored(b)).toMatchObject({ spawn: { kind: "top" } });
  });
});

describe("hand operations: what's in hand, kept through any navigation (ADR-024, decision 4; H1c)", () => {
  it("a grant writes it and the next page's game.ready returns it; a throw clears it", async () => {
    const { b, from, summon, travel, held } = setup();
    b.openTab(1);
    await summon(1, page(7));
    expect(await held(from(1), item("it-2"))).toBe(true);
    expect(stored(b)).toMatchObject({ spawn: { kind: "top" } });
    expect(hand(b)).toEqual(item("it-2"));
    expect(await travel(1, page(9))).toEqual(arrival(item("it-2"))); // a mouse click on a link
    expect(await travel(1, page(7))).toEqual(arrival(item("it-2"))); // and another
    expect(await held(from(1), null)).toBe(true);
    expect(hand(b)).toBeNull();
    expect(await travel(1, page(9))).toEqual(arrival(null));
  });

  it("is refused from a document that doesn't hold the game, and with no game at all", async () => {
    const { b, from, summon, held } = setup();
    b.openTab(1);
    b.openTab(2);
    expect(await held(from(1), item("it-2"))).toBe(false);
    expect(stored(b)).toBeNull();
    await summon(1, page(7));
    expect(await held(from(2), item("it-2"))).toBe(false);
    expect(await held(from(1, { frameId: 2 }), item("it-2"))).toBe(false);
    expect(hand(b)).toBeNull();
  });
});

describe("game.ready racing a dismissal (the toolbar's probe runs outside the queue: the worker checks after recording)", () => {
  it("a second click during start-up, before game.ready arrives, leaves no game recorded, and that game.ready is refused", async () => {
    const { b, c, from } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    expect(await c.toggleGame(1)).toBe("dismissed"); // the game started, but game.ready is still on its way
    expect(await c.gameReady(from(1), page(1))).toBeNull();
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a dismissal landing while game.ready is being recorded leaves no game recorded", async () => {
    const { b, c, from } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => b.dismiss(tabId); // after the record is written, before the check
    await c.gameReady(from(1), page(1));
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a dismissal that ends the game while game.ready is recording it leaves no relay behind", async () => {
    // Found by sweeping double-click gaps in Chromium: at 2–4 ms, the toolbar's endGame ran
    // between game.ready's write and its registration, so the relay outlived the record.
    // Since H1b the dismissal queues behind game.ready's whole task.
    const { b, c, from } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    let dismissal: Promise<unknown> = Promise.resolve();
    b.hooks.afterSet = async () => {
      b.dismiss(1);
      dismissal = c.endGame();
    };
    await c.gameReady(from(1), page(1));
    await dismissal;
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("an ended page doesn't end a game that has moved to another tab meanwhile", async () => {
    const { b, c, from } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => {
      b.dismiss(tabId);
      // Written from outside this coordinator's queue, at a later revision.
      b.session.set("activeGame", {
        rev: 50,
        game: { tabId: 2, startedAt: 1, hp: 100, spawn: { kind: "top" }, lastPage: page(2), documentId: b.doc(2), epoch: 9, ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", activation: 5, state: "active" },
      });
    };
    await c.gameReady(from(1), page(1));
    expect(stored(b)).toMatchObject({ tabId: 2 });
    expect(b.relayRegistered()).toBe(true);
  });

  it("a dismissal after the check finds the record and ends the game itself", async () => {
    const { b, c, summon } = setup();
    b.openTab(1);
    await summon(1, page(1));
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a page still loading in the game tab (no game yet, no ended mark) keeps the game", async () => {
    const { b, c, from } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => b.running.delete(tabId); // the player followed a link at once
    await c.gameReady(from(1), page(1));
    expect(stored(b)).toMatchObject({ tabId: 1 });
    expect(b.relayRegistered()).toBe(true);
  });
});

describe("the relay in the summon page (back/forward cache, ADR-016)", () => {
  it("is injected right behind game.js at the summon, before game.ready can arrive", async () => {
    const { b, c, from, travel } = setup();
    b.openTab(1);
    b.openTab(2);
    await c.toggleGame(1);
    expect(b.injected).toEqual([1]);
    expect(b.relayInjected).toEqual([1]); // already there if the player follows a link at once
    await c.gameReady(from(1), page(1));
    await travel(1, page(2));
    expect(b.relayInjected).toEqual([1]); // later pages have the registered relay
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
    const { b, c, from } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    b.hooks.beforeStateCheck = (tabId) => b.unscriptable.add(tabId);
    await expect(c.gameReady(from(1), page(1))).resolves.toEqual(arrival(null));
    expect(stored(b)).toMatchObject({ tabId: 1 });
  });
});

describe("relay.pageLoaded (ADR-016; claims, H1)", () => {
  const playing = async () => {
    const s = setup();
    s.b.openTab(1);
    s.b.openTab(2);
    await s.summon(1, page(1));
    s.b.injected.length = 0;
    return s;
  };

  it("a later page in the game tab's top frame claims the game and gets game.js", async () => {
    const { b, load } = await playing();
    await load(1);
    expect(b.injected).toEqual([1]);
    expect(stored(b)).toMatchObject({ tabId: 1, documentId: b.doc(1), epoch: 2, activation: 1_010, state: "transferring" });
  });

  it("T19: ignores frames inside the game tab", async () => {
    const { b, c, from, now } = await playing();
    const before = structuredClone(b.session.get("activeGame"));
    expect(await c.relayPageLoaded(from(1, { frameId: 3 }), now() + 50)).toBe(true);
    expect(b.injected).toEqual([]);
    expect(b.session.get("activeGame")).toEqual(before);
  });

  it("ignores other tabs while the game tab is still on Wikipedia", async () => {
    const { b, c, from, now } = await playing();
    await c.relayPageLoaded(from(2), now() + 50);
    expect(b.injected).toEqual([]);
    expect(b.relayRegistered()).toBe(true);
    expect(stored(b)).toMatchObject({ tabId: 1, epoch: 1 });
  });

  it("ends the game when the game tab has closed", async () => {
    const { b, c, from, now } = await playing();
    b.tabs.delete(1);
    await c.relayPageLoaded(from(2), now());
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("ends the game when the game tab has left Wikipedia (its URL is no longer visible to us)", async () => {
    const { b, c, from, now } = await playing();
    b.tabs.set(1, { id: 1 });
    await c.relayPageLoaded(from(2), now());
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("removes a stale registration when no game is active", async () => {
    const { b, c, from } = setup();
    await b.api.scripting.registerContentScripts([{ id: RELAY_ID } as never]);
    await c.relayPageLoaded(from(5), 1);
    expect(b.relayRegistered()).toBe(false);
  });

  it("says whether a game is still active, so a relay in a page from a finished game removes itself", async () => {
    const { b, c, from, now } = await playing();
    expect(await c.relayPageLoaded(from(2), now())).toBe(true);
    b.tabs.delete(1);
    expect(await c.relayPageLoaded(from(2), now())).toBe(false); // that load ended it
    expect(await c.relayPageLoaded(from(2), now())).toBe(false); // nothing active
  });

  it("counts every relay message, for the one-wake-per-load check", async () => {
    const { c, from, now } = await playing();
    await c.relayPageLoaded(from(2), now());
    await c.relayPageLoaded(from(1), now() + 1);
    expect(c.stats.relayMessages).toBe(2);
  });
});

describe("robustness", () => {
  it("cleans up on install or update: no record, no relay", async () => {
    const { b, c, summon } = setup();
    b.openTab(1);
    await summon(1, page(1));
    await c.installed();
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("treats a corrupt activeGame record as none, and removes it", async () => {
    const { b, c, from } = setup();
    b.session.set("activeGame", { tabId: "one" });
    await c.relayPageLoaded(from(1), 1);
    expect(b.session.has("activeGame")).toBe(false);
  });

  it("runs a self-contained probe that dismisses a running instance", async () => {
    const executeScript = vi.fn(async () => [{ result: "absent" }]);
    const c = createCoordinator({ ...fakeBrowser().api, scripting: { ...fakeBrowser().api.scripting, executeScript } });
    await c.toggleGame(1);
    const probe = (executeScript.mock.calls[0] as unknown as [{ func: (key: string) => unknown; args: string[] }])[0];
    expect(probe.args).toEqual([GAME_INSTANCE_KEY]);
    const g = globalThis as unknown as Record<string, unknown>;
    const dismiss = vi.fn();
    // It reports the namespace the game last heard (R2), read before the dismissal.
    g["__probeTest"] = { dismiss, namespace: () => NO_NS };
    expect(probe.func("__probeTest")).toEqual({ state: "dismissed", ns: NO_NS });
    expect(dismiss).toHaveBeenCalledOnce();
    g["__probeTest"] = { dismiss, namespace: () => null };
    expect(probe.func("__probeTest")).toEqual({ state: "dismissed", ns: null });
    delete g["__probeTest"];
    expect(probe.func("__probeTest")).toEqual({ state: "absent", ns: null });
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
    const posts: { samples: { metric: string; value: number }[] }[] = [];
    const s = setup({
      endpoint: "http://127.0.0.1:9/telemetry",
      fetch: async (_url, init) => {
        posts.push(JSON.parse(String(init.body)));
        return { ok: true };
      },
    });
    return { ...s, posts };
  };

  it("an endpoint that never answers holds up nothing: the game ends, and the next summon starts (R3, finding 8)", async () => {
    let asked = 0;
    const s = setup({
      endpoint: "http://127.0.0.1:9/telemetry",
      fetch: () => {
        asked++;
        return new Promise<{ ok: boolean }>(() => undefined); // never answers, never aborts (the deadline is the real one)
      },
    });
    s.b.openTab(1);
    await s.c.setConsent({ telemetry: true, crashReports: false });
    await s.summon(1, page(7));
    expect(asked).toBe(1); // the summon's batch is on its way, and stays there
    expect(await s.c.endGame(1)).toBe(true);
    s.b.openTab(2);
    expect(await s.summon(2, page(8))).toMatchObject({ ns: expect.any(String) });
    expect(await s.c.endGame(2)).toBe(true);
  });

  it("a summon, an item carried to another page and the session's length, in one batch when the game ends", async () => {
    const { b, c, posts, tick, from, summon, travel, held } = withSink();
    b.openTab(1);
    await c.setConsent({ telemetry: true, crashReports: false });
    await summon(1, page(7));
    // The summon's batch goes outside the queue (R3), with its own count in it.
    await c.telemetryIdle();
    expect(posts).toEqual([{ v: 1, samples: [{ metric: "summons", value: 1 }], crashes: [] }]);
    await held(from(1), item("it-1"));
    await travel(1, page(7)); // a reload: not carried anywhere
    await c.linkUsed(from(1), "Kettle", item("it-1"));
    await travel(1, page(8));
    tick(90_500);
    await c.endGame(1);
    await c.telemetryIdle();
    expect(posts.slice(1)).toEqual([
      {
        v: 1,
        samples: [
          { metric: "items_carried", value: 1 },
          { metric: "session_length_s", value: 90 },
        ],
        crashes: [],
      },
    ]);
  });

  it("counts nothing without consent, and the arrival says the player wasn't asked", async () => {
    const { b, c, posts, summon } = withSink();
    b.openTab(1);
    expect(await summon(1, page(7))).toEqual(arrival(null));
    await c.endGame(1);
    expect(posts).toEqual([]);
    expect(b.local.get("telemetryBuffer")).toBeUndefined();
  });
});

describe("the Store's operations (H1): from the holder only, reads from any", () => {
  it("expires an operation from another document and with no game; the holder's commit", async () => {
    const { b, c, from, summon, op } = setup();
    const bagged = { ...item("it-5"), held: false };
    b.openTab(1);
    b.openTab(2);
    expect(await op(from(1), { kind: "add", item: bagged, expectedRev: 0 })).toMatchObject({ status: "expired", currentRev: 0 }); // no game
    await summon(1, page(7));
    expect(await op(from(2), { kind: "add", item: bagged, expectedRev: 0 })).toMatchObject({ status: "expired" });
    expect(await op(from(1), { kind: "add", item: bagged, expectedRev: 0 })).toMatchObject({ status: "ok", committedRev: 1 });
    expect(await op(from(2), { kind: "take", itemId: "it-5", expectedRev: 1 })).toMatchObject({ status: "expired" });
    expect(await op(from(1), { kind: "take", itemId: "it-5", expectedRev: 1 })).toMatchObject({ status: "ok", committedRev: 2 });
    expect(hand(b)).toEqual(item("it-5"));
    expect(await c.inventory.get()).toMatchObject({ rev: 2, items: [item("it-5")] });
  });

  it("recovery (H1): a summon with no live game puts what's in hand into the bag", async () => {
    const { b, c, from, summon, held } = setup();
    b.openTab(1);
    await summon(1, page(7));
    expect(await held(from(1), item("it-5"))).toBe(true);
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(await summon(1, page(9))).toEqual(arrival(null));
    expect(await c.inventory.get()).toMatchObject({ items: [{ ...item("it-5"), held: false }] });
  });

  it("recovery with the bag full (H1, R3-07): the item stays in hand, and the game is told why", async () => {
    const { b, c, from, summon, travel, held } = setup();
    b.openTab(1);
    const full = Array.from({ length: 40 }, (_, n) => ({ ...item(`it-b${n}`), held: false }));
    b.local.set("inventory", { rev: 1, items: full, ops: [], hw: {} });
    b.local.set("meta", { schemaVersion: 3 });
    await summon(1, page(7));
    expect(await held(from(1), item("it-5"))).toBe(true);
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(await summon(1, page(9))).toEqual(arrival(item("it-5"), true));
    // A link from there carries it as ever: no recovery, nothing to say.
    expect(await c.linkUsed(from(1), "Kettle", item("it-5"))).toBe(true);
    expect(await travel(1, page(8))).toEqual(arrival(item("it-5")));
  });

  it("recovery at browser start: an item left in hand goes to the bag, unless a game is recorded", async () => {
    const { b, c } = setup();
    b.local.set("inventory", { rev: 3, items: [item("it-5")], ops: [], hw: {} });
    b.local.set("meta", { schemaVersion: 3 });
    await c.startup();
    expect(hand(b)).toBeNull();
    expect(await c.inventory.get()).toMatchObject({ items: [{ ...item("it-5"), held: false }] });
  });
});

describe("where items live (M2 S3): resting items come back to the bag when the wizard leaves", () => {
  const rested = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  it("on the next game.ready (a link, a reload, another page) and when the game ends; rest from the holder only", async () => {
    const { b, c, from, summon, travel, held, op } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(7));
    expect(await held(from(1), item("it-5"))).toBe(true);
    expect(await op(from(2), { kind: "rest", itemId: "it-5" })).toMatchObject({ status: "expired" });
    expect(await op(from(1), { kind: "rest", itemId: "it-5" })).toMatchObject({ status: "ok" });
    expect(await rested(b)).toEqual([{ ...item("it-5"), held: false, resting: true }]);
    // The next page: back in the bag, and nothing arrives in hand.
    expect(await travel(1, page(8))).toMatchObject({ held: null });
    expect(await rested(b)).toEqual([{ ...item("it-5"), held: false }]);
    // Grabbed again from the bag, left resting, then the game ends: back in the bag.
    expect(await held(from(1), item("it-5"))).toBe(true);
    expect(await op(from(1), { kind: "rest", itemId: "it-5" })).toMatchObject({ status: "ok" });
    await c.endGame();
    expect(await rested(b)).toEqual([{ ...item("it-5"), held: false }]);
  });
});

describe("game.resume (M2 N1): a page back from the back/forward cache", () => {
  const items = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  it("resumes this tab's game: the page is the game's again, what rested elsewhere is back in the bag, the hand comes back", async () => {
    const { b, c, tick, from, summon, travel, now, held, op } = setup();
    b.openTab(1);
    await summon(1, page(7));
    const seven = b.doc(1);
    expect(await held(from(1), item("it-5"))).toBe(true);
    await travel(1, page(8)); // a link, the item in hand
    const eight = b.doc(1);
    expect(await op(from(1), { kind: "rest", itemId: "it-5" })).toMatchObject({ status: "ok" }); // put down on page 8
    // Back: page 7 comes from the cache.
    b.restore(1, seven);
    tick(10);
    expect(await c.gameResume(from(1), page(7), now())).toMatchObject({ held: null, ns: NS });
    expect(await items(b)).toEqual([{ ...item("it-5"), held: false }]);
    expect(stored(b)).toMatchObject({ tabId: 1, startedAt: 1_000, lastPage: page(7), documentId: seven, epoch: 3, state: "active" });
    // Taken in hand again, then Forward: page 8 resumes holding it.
    expect(await held(from(1), item("it-5"))).toBe(true);
    b.restore(1, eight);
    tick(10);
    expect(await c.gameResume(from(1), page(8), now())).toMatchObject({ held: { id: "it-5" } });
  });

  it("answers null after the game ended, and starts nothing", async () => {
    const { b, c, from, summon, now } = setup();
    b.openTab(1);
    await summon(1, page(7));
    await c.endGame();
    expect(await c.gameResume(from(1), page(7), now() + 5)).toBeNull();
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("answers null when the game moved to another tab meanwhile, and leaves it there", async () => {
    const { b, c, from, summon, now } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(7));
    await c.toggleGame(2);
    await c.gameReady(from(2), page(9));
    await c.gameClaim(from(2), true, page(9));
    expect(await c.gameResume(from(1), page(7), now() + 5)).toBeNull();
    expect(stored(b)).toMatchObject({ tabId: 2, lastPage: page(9) });
  });
});

describe("an update (M2 N2): the hand goes back to the bag, then the game ends", () => {
  const items = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  it("stows the item in hand, clears the game and the relay", async () => {
    const { b, c, from, summon, held } = setup();
    b.openTab(1);
    await summon(1, page(7));
    expect(await held(from(1), item("it-5"))).toBe(true);
    await c.installed();
    expect(await items(b)).toEqual([{ ...item("it-5"), held: false }]);
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("with the bag full, the item stays in hand: kept, and back in hand at the next summon", async () => {
    const { b, c, summon } = setup();
    b.openTab(1);
    const full = Array.from({ length: 40 }, (_, n) => ({ ...item(`it-b${n}`), held: false }));
    b.local.set("inventory", { rev: 1, items: [...full, item("it-5")] });
    await c.installed();
    expect((await items(b)).filter((i) => (i as { held: boolean }).held)).toEqual([item("it-5")]);
    expect(await summon(1, page(7))).toMatchObject({ held: { id: "it-5" }, keptInHand: true });
  });
});

describe("where's my wizard (M2 N3): one game across tabs", () => {
  const items = async (b: ReturnType<typeof setup>["b"]) => ((b.local.get("inventory") as { items: unknown[] } | undefined)?.items ?? []);
  const twoGames = async () => {
    const s = setup();
    s.b.openTab(1);
    s.b.openTab(2);
    await s.summon(1, page(1));
    expect(await s.held(s.from(1), item("it-5"))).toBe(true);
    await s.c.toggleGame(2);
    return s;
  };

  it("T10: a summon while the game runs in another tab commits nothing; its game.ready answers elsewhere", async () => {
    const { b, c, from } = await twoGames();
    const before = structuredClone(b.session.get("activeGame"));
    expect(await c.gameReady(from(2), page(2))).toEqual({ elsewhere: true });
    expect(b.session.get("activeGame")).toEqual(before);
    expect(b.sent).toEqual([]);
    expect(b.running.has(1)).toBe(true);
    expect(hand(b)).toEqual(item("it-5"));
  });

  it("yes: the game moves here holding the item; the old tab stops; one item, in hand", async () => {
    const { b, c, from } = await twoGames();
    await c.gameReady(from(2), page(2));
    expect(await c.gameClaim(from(2), true, page(2))).toMatchObject({ held: { id: "it-5" }, ns: NS });
    expect(b.sent).toEqual([[1, { v: 1, t: "game.stop", reason: "moved" }]]);
    expect(stored(b)).toMatchObject({ tabId: 2, lastPage: page(2), documentId: b.doc(2), epoch: 2, state: "active" });
    expect(await items(b)).toEqual([item("it-5")]);
  });

  it("no: nothing changes, the first tab keeps the wizard", async () => {
    const { b, c, from } = await twoGames();
    await c.gameReady(from(2), page(2));
    const before = structuredClone(b.session.get("activeGame"));
    expect(await c.gameClaim(from(2), false, page(2))).toBeNull();
    expect(b.session.get("activeGame")).toEqual(before);
    expect(b.sent).toEqual([]);
    expect(b.running.has(1)).toBe(true);
  });

  it("moves without asking when the old tab's game no longer runs (ended, closed, or on another page); its hand is recovered (H1)", async () => {
    for (const leave of ["dismissed", "closed", "navigated"] as const) {
      const { b, c, from } = await twoGames();
      if (leave === "dismissed") b.dismiss(1);
      if (leave === "closed") b.unscriptable.add(1);
      if (leave === "navigated") b.running.delete(1);
      // No live game held the item: it went to the bag, and the new game starts empty-handed.
      expect(await c.gameReady(from(2), page(2))).toEqual(arrival(null));
      expect(await items(b)).toEqual([{ ...item("it-5"), held: false }]);
      expect(stored(b)).toMatchObject({ tabId: 2, documentId: b.doc(2), epoch: 2 });
    }
  });

  it("the badges notice: shown once per profile, whichever tab asks", async () => {
    const { c } = setup();
    const [first, second] = await Promise.all([c.noticeOnce("badges"), c.noticeOnce("badges")]);
    expect([first, second].sort()).toEqual([false, true]);
    expect(await c.noticeOnce("badges")).toBe(false);
  });
});

describe("session binding (H1b, docs/plans/H1.md \"Claims\" and \"The boundary\")", () => {
  const bagged = (id: string) => ({ ...item(id), held: false });
  const add = (ns: string, seq: number, id: string, expectedRev: number) => ({ ns, seq, payload: { kind: "add" as const, item: bagged(id), expectedRev } });
  const inv = (b: ReturnType<typeof setup>["b"]) => b.local.get("inventory") as { rev: number; items: { id: string }[] } | undefined;
  const ns = (b: ReturnType<typeof setup>["b"]) => (stored(b) as { ns: string }).ns;

  it("T8: A → B; A's delayed game.ready after B claimed is refused; B holds", async () => {
    const { b, c, from, summon, load } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    const a = from(1);
    await load(1); // B claims before A's game.ready arrives
    expect(await c.gameReady(a, page(1))).toBeNull();
    expect(stored(b)).toMatchObject({ documentId: b.doc(1), state: "transferring" });
    expect(await c.gameReady(from(1), page(2))).toEqual(arrival(null));
    expect(stored(b)).toMatchObject({ documentId: b.doc(1), lastPage: page(2), state: "active" });
    void summon;
  });

  it("T9: an add from A while cached is refused; A's restore claim commits; a fresh add commits", async () => {
    const { b, c, tick, from, summon, travel, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    const a = b.doc(1);
    const nsA = ns(b);
    await travel(1, page(2));
    const cached = { tabId: 1, documentId: a, frameId: 0, lifecycle: "cached" };
    expect(await c.op(cached, add(nsA, 1, "it-1", 0))).toMatchObject({ status: "expired" });
    expect(inv(b)?.items ?? []).toEqual([]);
    b.restore(1, a);
    tick(10);
    const back = (await c.gameResume(from(1), page(1), now())) as { ns: string };
    expect(back.ns).not.toBe(nsA);
    expect(stored(b)).toMatchObject({ documentId: a, state: "active" });
    expect(await c.op(from(1), add(back.ns, 1, "it-1", 0))).toMatchObject({ status: "ok", committedRev: 1 });
    expect(inv(b)?.items.map((i) => i.id)).toEqual(["it-1"]);
  });

  it("T9: a report marked prerender at sending never claims", async () => {
    const { b, c, from, summon, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    b.navigate(1);
    expect(await c.relayPageLoaded(from(1, { lifecycle: "prerender" }), now() + 10)).toBe(true);
    expect(stored(b)).toMatchObject({ epoch: 1 });
  });

  it("T11: the worker restarts between pageLoaded and game.ready: one claim, one holder", async () => {
    const { b, c, from, summon, load, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    await load(1);
    const restarted = createCoordinator(b.api, now); // a new worker: storage is all that's left
    expect(await restarted.gameReady(from(1), page(2))).toEqual(arrival(null));
    expect(stored(b)).toMatchObject({ documentId: b.doc(1), epoch: 2, state: "active" });
    void c;
  });

  it("T12: A → B → C quickly, an add from A outstanding: admitted before B's claim, refused after, never twice", async () => {
    const { b, c, from, summon, load } = setup();
    b.openTab(1);
    await summon(1, page(1));
    const a = from(1);
    const nsA = ns(b);
    // Queued before B's claim: admitted, and C will show it.
    const first = c.op(a, add(nsA, 1, "it-1", 0));
    const toB = load(1);
    // A's retry and its next operation, after B's claim: never admitted.
    await toB;
    const retry = c.op(a, add(nsA, 1, "it-1", 0));
    const next = c.op(a, add(nsA, 2, "it-2", 1));
    await load(1); // C
    expect(await first).toMatchObject({ status: "ok" });
    expect(await retry).toMatchObject({ status: "ok", committedRev: 1 }); // its record answers; nothing runs again
    expect(await next).toMatchObject({ status: "expired" });
    expect(inv(b)?.items.map((i) => i.id)).toEqual(["it-1"]);
    expect(await c.gameReady(from(1), page(3))).toEqual(arrival(null));
    expect(await c.inventory.get()).toMatchObject({ items: [{ id: "it-1" }] });
  });

  it("T14: a claim landing between a request's arrival and its queued task: refused, nothing written", async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let arrived = () => {};
    const atGate = new Promise<void>((r) => (arrived = r));
    const s = setup(undefined, {
      beforeQueue: async () => {
        arrived();
        await gate;
      },
    });
    const { b, c, from, summon, load } = s;
    b.openTab(1);
    await summon(1, page(1));
    const a = from(1);
    const pending = c.op(a, add(ns(b), 1, "it-1", 0));
    await atGate;
    await load(1); // the claim commits while the request waits
    release();
    expect(await pending).toMatchObject({ status: "expired" });
    expect(inv(b)?.items ?? []).toEqual([]);
  });

  it("T16: A → B → C with B's pageLoaded processed after C's: B is superseded; C holds", async () => {
    const { b, c, from, summon, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    const t = now();
    const bDoc = { ...from(1), documentId: "DOC-B" };
    const cDoc = { ...from(1), documentId: "DOC-C" };
    expect(await c.relayPageLoaded(cDoc, t + 20)).toBe(true);
    expect(await c.relayPageLoaded(bDoc, t + 10)).toBe(true);
    expect(stored(b)).toMatchObject({ documentId: "DOC-C", epoch: 2, activation: t + 20 });
  });

  it("T17: a duplicate pageLoaded from the holder: no new epoch or namespace", async () => {
    const { b, c, from, summon, load, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    await load(1);
    const before = stored(b);
    expect(await c.relayPageLoaded(from(1), now())).toBe(true);
    expect(stored(b)).toEqual(before);
  });

  it("T18: Back to A after C; A's original-load pageLoaded arriving late is superseded", async () => {
    const { b, c, tick, from, summon, travel, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    tick(10);
    b.navigate(1);
    const a = b.doc(1);
    const aLoad = now(); // A's own load report, delayed below
    await c.gameReady(from(1), page(1)).catch(() => null);
    await travel(1, page(2)); // B
    await travel(1, page(3)); // C
    b.restore(1, a);
    tick(10);
    expect(await c.gameResume(from(1), page(1), now())).toMatchObject({ ns: NS });
    const restored = stored(b);
    expect(restored).toMatchObject({ documentId: a, state: "active" });
    expect(await c.relayPageLoaded(from(1), aLoad)).toBe(true);
    expect(stored(b)).toEqual(restored);
  });

  it("the relay's report and game.resume of one restore: whichever comes first commits, the other is a duplicate", async () => {
    const { b, c, tick, from, summon, travel, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    const a = b.doc(1);
    await travel(1, page(2));
    b.restore(1, a);
    tick(10);
    const at = now();
    expect(await c.relayPageLoaded(from(1), at)).toBe(true);
    expect(stored(b)).toMatchObject({ documentId: a, epoch: 3, state: "transferring" });
    expect(await c.gameResume(from(1), page(1), at)).toMatchObject({ ns: NS });
    expect(stored(b)).toMatchObject({ documentId: a, epoch: 3, state: "active" });
  });

  it("a summon always commits: a new epoch and namespace, even with the system clock moved back", async () => {
    const { b, c, tick, from, summon, load } = setup();
    b.openTab(1);
    await summon(1, page(1));
    await load(1);
    tick(-500); // the clock moved back, before the holder's activation: later loads would be superseded
    b.navigate(1); // a page whose own report is refused as superseded, so the player summons
    expect(await c.toggleGame(1)).toBe("summoned");
    expect(stored(b)).toMatchObject({ documentId: b.doc(1), epoch: 3, state: "starting" });
    expect(await c.gameReady(from(1), page(2))).toEqual(arrival(null));
  });

  it("operations: only the holder's, from frame 0, in the current namespace; anything else is never admitted", async () => {
    const { b, c, from, summon, load } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(1));
    const current = ns(b);
    expect(await c.op(from(2), add(current, 1, "it-1", 0))).toMatchObject({ status: "expired" });
    expect(await c.op(from(1, { frameId: 5 }), add(current, 1, "it-1", 0))).toMatchObject({ status: "expired" });
    expect(await c.op(from(1, { lifecycle: "prerender" }), add(current, 1, "it-1", 0))).toMatchObject({ status: "expired" });
    expect(await c.op(from(1), add("4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", 1, "it-1", 0))).toMatchObject({ status: "expired" });
    expect(inv(b)?.items ?? []).toEqual([]);
    expect(await c.op(from(1), add(current, 1, "it-1", 0))).toMatchObject({ status: "ok", currentRev: 1 });
    await load(1);
    expect(await c.op(from(1), add(current, 2, "it-2", 1))).toMatchObject({ status: "expired" }); // the old namespace
    expect(inv(b)?.items.map((i) => i.id)).toEqual(["it-1"]);
  });

  it("one queue: a claim and an operation never interleave, whatever their awaits", async () => {
    const { b, c, from, summon, now } = setup();
    b.openTab(1);
    await summon(1, page(1));
    const nsA = ns(b);
    const a = from(1);
    // The claim's write is slow; the operation, sent right after, still waits for it.
    b.hooks.afterSet = () => new Promise((r) => setTimeout(r, 5));
    b.navigate(1);
    const claim = c.relayPageLoaded(from(1), now() + 10);
    const operation = c.op(a, add(nsA, 1, "it-1", 0));
    await claim;
    expect(await operation).toMatchObject({ status: "expired" });
  });
});

/** A promise the test resolves when it chooses: holds a reply in flight. */
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
};

describe("R2: cleanup only for the claim it started from (external review findings 2 and 3)", () => {
  it("control: an undelayed second click ends the game once: no record, no relay", async () => {
    const { b, c, summon } = setup();
    b.openTab(1);
    await summon(1, page(1));
    expect(await c.toggleGame(1)).toBe("dismissed");
    expect(stored(b)).toBeNull();
    expect(b.relayRegistered()).toBe(false);
  });

  it("a dismissal whose reply arrives after the tab moved to another document leaves that document's game alone", async () => {
    const { b, c, summon, travel } = setup();
    b.openTab(1);
    await summon(1, page(1));
    const held = deferred();
    const probing = deferred();
    b.hooks.holdProbe = () => (probing.release(), held.promise);
    const dismissal = c.toggleGame(1);
    await probing.promise; // A's game is dismissed in its page; the reply waits
    await travel(1, page(2)); // a new document claims the game (the relay brings it)
    const successor = stored(b);
    expect(successor).toMatchObject({ documentId: b.doc(1), state: "active" });
    held.release();
    expect(await dismissal).toBe("dismissed");
    expect(stored(b)).toEqual(successor);
    expect(b.relayRegistered()).toBe(true);
  });

  it("a dismissal whose reply arrives after a new summon on the same document leaves the new game alone", async () => {
    const { b, c, from, tick } = setup();
    b.openTab(1);
    await c.toggleGame(1);
    await c.gameReady(from(1), page(1));
    const held = deferred();
    const probing = deferred();
    b.hooks.holdProbe = () => (probing.release(), held.promise);
    const dismissal = c.toggleGame(1);
    await probing.promise; // dismissed in its page; the reply waits
    tick(5);
    expect(await c.toggleGame(1)).toBe("summoned"); // the page has no game now: a new summon, a new claim
    expect(await c.gameReady(from(1), page(1))).toMatchObject({ ns: NS });
    const successor = stored(b);
    held.release();
    await dismissal;
    expect(stored(b)).toEqual(successor);
    expect(b.relayRegistered()).toBe(true);
  });

  it("a dismissal whose reply arrives after the wizard moved to another tab leaves that tab's game alone", async () => {
    const { b, c, from, summon } = setup();
    b.openTab(1);
    b.openTab(2);
    await summon(1, page(1));
    const held = deferred();
    const probing = deferred();
    b.hooks.holdProbe = () => (probing.release(), held.promise);
    const dismissal = c.toggleGame(1);
    await probing.promise; // dismissed in its page; the reply waits
    expect(await c.gameClaim(from(2), true, page(2))).toMatchObject({ ns: NS }); // "Bring him here?" yes
    const successor = stored(b);
    expect(successor).toMatchObject({ tabId: 2 });
    held.release();
    await dismissal;
    expect(stored(b)).toEqual(successor);
  });

  it("control: a sole summon whose page declines releases its own claim", async () => {
    const { b, c } = setup();
    b.openTab(1);
    b.declines.set(1, "ineligible");
    expect(await c.toggleGame(1)).toBe("summoned");
    expect(stored(b)).toBeNull();
  });

  it("a declined start-up never withdraws a newer claim on the same document", async () => {
    const { b, c, from } = setup();
    b.openTab(1);
    const held = deferred();
    const injecting = deferred();
    b.hooks.holdInject = () => (injecting.release(), held.promise);
    const first = c.toggleGame(1);
    await injecting.promise;
    // A newer claim on the same document meanwhile: the player says yes to "Bring him here?".
    expect(await c.gameClaim(from(1), true, page(1))).toMatchObject({ ns: NS });
    const successor = stored(b);
    b.declines.set(1, "ineligible"); // the first injection's game declines after all
    held.release();
    await first;
    expect(stored(b)).toEqual(successor);
  });

  it("repeated clicks on one document before its game starts coalesce into one summon: one claim, one count", async () => {
    const { b, c, from } = setup();
    b.openTab(1);
    await c.setConsent({ telemetry: true, crashReports: false });
    const held = deferred();
    const injecting = deferred();
    b.hooks.holdInject = () => (injecting.release(), held.promise);
    const first = c.toggleGame(1);
    await injecting.promise; // claimed, game.js on its way
    const claim = stored(b) as { ns: string; epoch: number };
    const second = c.toggleGame(1); // game.js hasn't run yet: the probe finds no game
    const third = c.toggleGame(1);
    held.release();
    expect(await Promise.all([first, second, third])).toEqual(["summoned", "summoned", "summoned"]);
    expect(stored(b)).toMatchObject({ ns: claim.ns, epoch: 1, state: "starting" });
    expect(await c.gameReady(from(1), page(1))).toMatchObject({ ns: claim.ns });
    expect(await c.toggleGame(1)).toBe("dismissed"); // and the next click dismisses it
    const counted = JSON.stringify(b.local.get("telemetryBuffer") ?? null);
    expect(counted.match(/"summons"/g)?.length ?? 0).toBe(1);
  });
});

describe("R2: following a link writes the hand first (external review finding 6)", () => {
  it("control: both written, travel goes ahead", async () => {
    const { b, c, from, summon } = setup();
    b.openTab(1);
    await summon(1, page(7));
    expect(await c.linkUsed(from(1), "Kettle", item("it-1"))).toBe(true);
    expect(hand(b)).toEqual(item("it-1"));
    expect(stored(b)).toMatchObject({ spawn: { kind: "fromLink", linkText: "Kettle" } });
  });

  it("a hand the Store refuses (the bag full) leaves where to appear untouched, and travel stops", async () => {
    const { b, c, from, summon, held } = setup();
    b.openTab(1);
    const full = Array.from({ length: 40 }, (_, n) => ({ ...item(`it-b${n}`), held: false }));
    b.local.set("inventory", { rev: 1, items: full, ops: [], hw: {} });
    b.local.set("meta", { schemaVersion: 3 });
    await summon(1, page(7));
    expect(await held(from(1), item("it-5"))).toBe(true);
    // Another item in hand, and no room in the bag for the one held now.
    expect(await c.linkUsed(from(1), "Kettle", item("it-6"))).toBe(false);
    expect(stored(b)).toMatchObject({ spawn: { kind: "top" } });
    expect(hand(b)).toEqual(item("it-5"));
  });
});

