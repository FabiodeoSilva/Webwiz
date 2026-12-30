// An in-memory browser for the worker's tests (coordinator.test, the H1 harness):
// session and local storage, a content-script registry, tabs with Chrome 106
// document IDs, and which tabs run a game.
import type { CoordinatorApi } from "../../lib/sw/coordinator";
import { RELAY_ID } from "../../lib/sw/relay-registration";

export const WIKI = "https://en.wikipedia.org/wiki/";

/** An in-memory browser: session storage, a content-script registry, tabs, and which tabs run a game. */
export const fakeBrowser = () => {
  const session = new Map<string, unknown>();
  const local = new Map<string, unknown>();
  let registered: { id: string }[] = [];
  const tabs = new Map<number, { id: number; url?: string }>();
  /** Each tab's current document (Chrome's documentId): a navigation makes a new one, a restore brings one back. */
  const docs = new Map<number, string>();
  let docSeq = 0;
  const newDoc = (tabId: number) => {
    const id = `DOC${++docSeq}`;
    docs.set(tabId, id);
    return id;
  };
  const running = new Set<number>();
  /** Tabs whose page holds the mark a game leaves when it ends (dismissed, not navigated away). */
  const ended = new Set<number>();
  const unscriptable = new Set<number>();
  /** Tabs whose page the game declines: startGame's result there (a closed special page, an ineligible page). */
  const declines = new Map<number, string>();
  const injected: number[] = [];
  const relayInjected: number[] = [];
  const sent: [number, unknown][] = [];
  /** Runs just before the worker checks a tab's game state: a dismissal racing game.ready. */
  /**
   * `holdProbe`: the toolbar probe has run in the page (a game there is dismissed) and
   * its reply waits for this; `holdInject`: game.js has run and its result waits (R2).
   */
  const hooks: { beforeStateCheck?: (tabId: number) => void; afterSet?: () => Promise<void>; holdProbe?: () => Promise<void>; holdInject?: () => Promise<void> } = {};
  /** The namespace each document's game last heard (game.ready, game.resume, game.claim): the probe reports it. */
  const instanceNs = new Map<string, string>();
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
        const documentId = docs.get(tabId) ?? "DOC0";
        // Chrome 106's documentIds: a document that's gone by then gets nothing.
        if (injection.target.documentIds && !injection.target.documentIds.includes(documentId)) throw new Error(`No document with id ${injection.target.documentIds[0]}`);
        const one = (result?: unknown) => [{ result, documentId, frameId: 0 }];
        switch (injection.func?.name) {
          case "dismissIfRunning": {
            if (!running.has(tabId)) return one({ state: "absent", ns: null });
            const ns = instanceNs.get(documentId) ?? null;
            dismiss(tabId);
            const hold = hooks.holdProbe;
            hooks.holdProbe = undefined;
            await hold?.();
            return one({ state: "dismissed", ns });
          }
          case "gameState":
            hooks.beforeStateCheck?.(tabId);
            return one(running.has(tabId) ? "running" : ended.has(tabId) ? "ended" : "absent");
          case undefined:
            break;
          default:
            throw new Error(`unexpected probe ${injection.func?.name}`);
        }
        if (injection.files?.[0] === "/relay.js") {
          relayInjected.push(tabId);
          return one();
        }
        injected.push(tabId);
        const declined = declines.get(tabId);
        if (declined) return one(declined);
        // Held before game.js runs: a click meanwhile finds no game in the page yet.
        const hold = hooks.holdInject;
        hooks.holdInject = undefined;
        await hold?.();
        if (declines.get(tabId)) return one(declines.get(tabId));
        // A new game in this document has heard no namespace yet; one already running stays.
        if (!running.has(tabId)) instanceNs.delete(documentId);
        running.add(tabId);
        ended.delete(tabId);
        return one("started");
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
  const openTab = (id: number, url = WIKI + "Toaster") => {
    tabs.set(id, { id, url });
    newDoc(id);
  };
  /** A link followed or a reload: a new document, no game in it yet. */
  const navigate = (tabId: number) => {
    running.delete(tabId);
    ended.delete(tabId);
    return newDoc(tabId);
  };
  /** Back or Forward: a document comes back from the back/forward cache with its game paused. */
  const restore = (tabId: number, documentId: string) => {
    docs.set(tabId, documentId);
    running.add(tabId);
    ended.delete(tabId);
  };
  /** Back or Forward to a document that ran no game: it shows, and nothing runs. */
  const show = (tabId: number, documentId: string) => {
    docs.set(tabId, documentId);
    running.delete(tabId);
    ended.delete(tabId);
  };
  /** The tab closes: it can't be scripted or found any more. */
  const close = (tabId: number) => {
    tabs.delete(tabId);
    running.delete(tabId);
    unscriptable.add(tabId);
  };
  /** A browser restart: tabs come back as new documents with nothing running, the registry empty. */
  const restartBrowser = () => {
    session.clear();
    running.clear();
    ended.clear();
    registered = [];
    for (const id of tabs.keys()) newDoc(id);
  };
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
    declines,
    injected,
    relayInjected,
    sent,
    instanceNs,
    commands,
    openTab,
    navigate,
    restore,
    show,
    close,
    restartBrowser,
    doc: (tabId: number) => docs.get(tabId) ?? "",
    relayRegistered: () => registered.some((r) => r.id === RELAY_ID),
  };
};
export type FakeBrowser = ReturnType<typeof fakeBrowser>;
