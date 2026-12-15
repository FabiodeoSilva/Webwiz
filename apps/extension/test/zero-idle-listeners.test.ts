// CI gate "zero idle cost", service-worker half (extension doc, Sections 1.2, 6.1 and 11.1).
// Chrome wakes the service worker for every event that has a listener. So the
// worker may only listen to events a player causes, or install and browser
// start: never to anything that fires while someone is just reading Wikipedia.
// (The page half, nothing injected without a summon, is e2e/zero-idle-cost.spec.ts.)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerListeners } from "../lib/sw/listeners";

const ALLOWED_EVENTS = new Set([
  "action.onClicked", // the toolbar button
  "commands.onCommand", // the keyboard shortcut
  "runtime.onInstalled", // install and update
  "runtime.onStartup", // browser start (telemetry batches)
  "runtime.onMessage", // our own game, which only exists after a summon
]);

/** A fake extension API that records the path of every addListener call. */
const recorder = () => {
  const registered: string[] = [];
  const node = (path: string[]): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) =>
        key === "addListener" ? () => registered.push(path.join(".")) : node([...path, String(key)]),
    });
  return { api: node([]), registered };
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

describe("zero idle cost: service-worker listeners", () => {
  it("registers only listeners for player actions, install and start-up", () => {
    const { api, registered } = recorder();
    registerListeners(api as Parameters<typeof registerListeners>[0], { toggleGame: () => {}, installed: async () => {}, startup: async () => {}, message: async () => null });
    expect(registered.length).toBeGreaterThan(0);
    expect(registered.filter((e) => !ALLOWED_EVENTS.has(e))).toEqual([]);
  });

  it("adds listeners nowhere but registerListeners", () => {
    const root = new URL("..", import.meta.url).pathname;
    const offenders = ["entrypoints", "lib"]
      .flatMap((d) => sourceFiles(join(root, d)))
      .filter((f) => !f.endsWith(join("lib", "sw", "listeners.ts")))
      .filter((f) => /\.addListener\s*\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
