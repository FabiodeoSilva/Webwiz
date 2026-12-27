import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY } from "../lib/game-instance";
import { readActiveGame } from "../lib/sw/active-game";
import { createCoordinator, type CoordinatorApi } from "../lib/sw/coordinator";
import { telemetryEndpoint } from "../lib/sw/endpoint";
import { registerListeners, type ListenerApi } from "../lib/sw/listeners";
import { handleMessage } from "../lib/sw/router";

export default defineBackground({
  type: "module",
  main() {
    const api = browser as unknown as CoordinatorApi;
    const coordinator = createCoordinator(api, Date.now, { endpoint: telemetryEndpoint(), fetch: (url, init) => fetch(url, init) });
    // Synchronous, at the top of start-up: an event that wakes the worker is
    // missed if its listener is added later (extension doc, Section 6.1).
    registerListeners(browser as unknown as ListenerApi, {
      toggleGame: coordinator.toggleGame,
      installed: coordinator.installed,
      startup: coordinator.startup,
      message: (message, sender) => handleMessage(message, sender, browser.runtime.id, coordinator),
      // Playtest builds carry the lab (wxt.config.ts): the button opens it off Wikipedia.
      ...(import.meta.env.MODE === "playtest" ? { openLab: () => void browser.runtime.openOptionsPage() } : {}),
    });

    // End-to-end builds only (`wxt build --mode e2e`): Playwright can't click the
    // toolbar, so the tests call the same toggle the button does, and read the
    // worker's state. The latency build also reports the delay the local
    // authority will inject (ADR-011).
    // A direct read, so the build replaces it and drops the hooks from every other build.
    if (import.meta.env.MODE === "e2e" || (import.meta.env.MODE === "playtest" && import.meta.env.WXT_E2E_HOOKS === "1")) {
      const latencyMs = Number((import.meta.env as Record<string, string | undefined>)["WXT_LATENCY_MS"] ?? 0);
      (globalThis as { __webwizE2E?: unknown }).__webwizE2E = {
        ...coordinator,
        latencyMs,
        registeredScripts: () => api.scripting.getRegisteredContentScripts(),
        activeGame: () => readActiveGame(api.storage.session),
        inventory: () => coordinator.inventory.get(),
        // What the extension's isolated world in a tab holds: the relay, a game, the ended mark.
        worldFlags: async (tabId: number) => {
          const [res] = await api.scripting.executeScript({
            target: { tabId },
            func: ((keys: string[]) => {
              const world = globalThis as unknown as Record<string, unknown>;
              return Object.fromEntries(keys.map((k) => [k, Boolean(world[k])]));
            }) as (...args: never[]) => unknown,
            args: [["__webwizRelay", GAME_INSTANCE_KEY, GAME_ENDED_KEY]],
          });
          return res?.result ?? null;
        },
        // Calls a method on the game instance in a tab (level(), setDensity()).
        gameCall: async (tabId: number, method: string, arg?: unknown) => {
          const [res] = await api.scripting.executeScript({
            target: { tabId },
            func: ((key: string, name: string, value: unknown) => {
              const game = (globalThis as unknown as Record<string, Record<string, (v: unknown) => unknown> | undefined>)[key];
              const fn = game?.[name];
              return typeof fn === "function" ? (fn(value) ?? null) : null;
            }) as (...args: never[]) => unknown,
            args: [GAME_INSTANCE_KEY, method, arg ?? null],
          });
          return res?.result ?? null;
        },
      };
    }
  },
});
