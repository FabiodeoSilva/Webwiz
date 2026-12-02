import { describe, expect, it, vi } from "vitest";
import { createCoordinator, isWikipediaUrl, type CoordinatorApi } from "../lib/sw/coordinator";
import { GAME_INSTANCE_KEY } from "../lib/game-instance";

const fakeApi = (probeResult: unknown, fail = false) => {
  const executeScript = vi.fn(async (injection: Parameters<CoordinatorApi["scripting"]["executeScript"]>[0]) => {
    if (fail) throw new Error("Cannot access contents of the page");
    return injection.func ? [{ result: probeResult }] : [{}];
  });
  return { api: { scripting: { executeScript } } as CoordinatorApi, executeScript };
};

describe("coordinator: summon and dismiss without state in the worker", () => {
  it("injects game.js when no game is running", async () => {
    const { api, executeScript } = fakeApi("absent");
    expect(await createCoordinator(api).toggleGame(7)).toBe("summoned");
    expect(executeScript).toHaveBeenCalledTimes(2);
    expect(executeScript.mock.calls[0]?.[0]).toMatchObject({ target: { tabId: 7 }, args: [GAME_INSTANCE_KEY] });
    expect(executeScript.mock.calls[1]?.[0]).toEqual({ target: { tabId: 7 }, files: ["/game.js"] });
  });

  it("doesn't inject again when the probe dismissed a running game", async () => {
    const { api, executeScript } = fakeApi("dismissed");
    expect(await createCoordinator(api).toggleGame(7)).toBe("dismissed");
    expect(executeScript).toHaveBeenCalledTimes(1);
  });

  it("does nothing on tabs it can't script", async () => {
    const { api } = fakeApi(undefined, true);
    expect(await createCoordinator(api).toggleGame(7)).toBe("unavailable");
  });

  it("runs a self-contained probe that dismisses a running instance", () => {
    const { api, executeScript } = fakeApi("absent");
    void createCoordinator(api).toggleGame(1);
    const probe = executeScript.mock.calls[0]?.[0].func as unknown as (key: string) => string;
    const g = globalThis as unknown as Record<string, unknown>;
    const dismiss = vi.fn();
    g["__probeTest"] = { dismiss };
    expect(probe("__probeTest")).toBe("dismissed");
    expect(dismiss).toHaveBeenCalledOnce();
    delete g["__probeTest"];
    expect(probe("__probeTest")).toBe("absent");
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
