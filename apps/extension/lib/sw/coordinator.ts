// Game coordinator, slice 1 (extension doc, Section 6.2): summon and dismiss.
// The service worker keeps no state: it asks the tab's isolated world whether a
// game is running, dismisses it if so, and otherwise injects game.js.
// The activeGame record and re-injection on link travel come with slice 4.
import { GAME_INSTANCE_KEY, type GameStatus } from "../game-instance";

type ScriptResult = { result?: unknown };
export type CoordinatorApi = {
  scripting: {
    executeScript(injection: {
      target: { tabId: number };
      files?: string[];
      func?: (...args: never[]) => unknown;
      args?: unknown[];
    }): Promise<ScriptResult[]>;
  };
};

// Runs inside the tab, so it must be self-contained.
function dismissIfRunning(key: string): "dismissed" | "absent" {
  const game = (globalThis as unknown as Record<string, { dismiss(): void } | undefined>)[key];
  if (!game) return "absent";
  game.dismiss();
  return "dismissed";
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

export const createCoordinator = (api: CoordinatorApi) => {
  /** Summon in the tab, or dismiss the game running there. */
  const toggleGame = async (tabId: number): Promise<"summoned" | "dismissed" | "unavailable"> => {
    try {
      const [probe] = await api.scripting.executeScript({
        target: { tabId },
        func: dismissIfRunning as (...args: never[]) => unknown,
        args: [GAME_INSTANCE_KEY],
      });
      if (probe?.result === "dismissed") return "dismissed";
      await api.scripting.executeScript({ target: { tabId }, files: ["/game.js"] });
      return "summoned";
    } catch {
      // A tab we can't script (not Wikipedia, a browser page, closed meanwhile).
      return "unavailable";
    }
  };

  /** The running game's status, or null (end-to-end tests). */
  const gameStatus = async (tabId: number): Promise<GameStatus | null> => {
    const [res] = await api.scripting.executeScript({
      target: { tabId },
      func: readStatus as (...args: never[]) => unknown,
      args: [GAME_INSTANCE_KEY],
    });
    return (res?.result as GameStatus | null | undefined) ?? null;
  };

  /** Inject game.js without the toggle (end-to-end tests of idempotent injection). */
  const inject = async (tabId: number): Promise<void> => {
    await api.scripting.executeScript({ target: { tabId }, files: ["/game.js"] });
  };

  return { toggleGame, gameStatus, inject };
};
