// The lab in every playtest build (owner, 2026-12-26: "you make a better app"): the toolbar
// button opens it on any tab that isn't Wikipedia, and the player build shows only the rooms
// whose matter is in it.
import { describe, expect, it } from "vitest";
import { registerListeners } from "../lib/sw/listeners";
import { chambersFor } from "../lib/lab-chambers";

type Tab = { id?: number; url?: string };
const fake = () => {
  let clicked: ((tab: Tab) => void) | null = null;
  const api = {
    action: { onClicked: { addListener: (cb: (tab: Tab) => void) => { clicked = cb; } } },
    commands: { onCommand: { addListener: () => {} } },
    runtime: { onInstalled: { addListener: () => {} }, onStartup: { addListener: () => {} }, onMessage: { addListener: () => {} } },
  };
  return { api, click: (tab: Tab) => clicked!(tab) };
};
const handlers = (calls: string[], lab: boolean) => ({
  toggleGame: (id: number) => { calls.push(`toggle ${id}`); },
  installed: async () => {}, startup: async () => {}, message: async () => null,
  ...(lab ? { openLab: () => { calls.push("lab"); } } : {}),
});

describe("the lab from the toolbar", () => {
  it("opens on a tab that isn't Wikipedia, and summons the game on one that is", () => {
    const calls: string[] = [];
    const { api, click } = fake();
    registerListeners(api, handlers(calls, true));
    click({ id: 1, url: "https://en.wikipedia.org/wiki/Toaster" });
    click({ id: 2 }); // another site: its URL is hidden from us
    click({ id: 3, url: "https://example.com/" });
    expect(calls).toEqual(["toggle 1", "lab", "lab"]);
  });
  it("does nothing off Wikipedia in a build without the lab", () => {
    const calls: string[] = [];
    const { api, click } = fake();
    registerListeners(api, handlers(calls, false));
    click({ id: 2 });
    expect(calls).toEqual([]);
  });
});

describe("the lab's rooms", () => {
  it("shows every section in a preview build, movement first, and only the player build's matter in a p1 build", () => {
    expect(chambersFor(true).map((c) => c.id)).toEqual(["moves", "walls", "words", "text", "hinges", "letgo", "impact", "strain", "heavy", "stress", "scripts", "dormant", "images", "open", "closed", "rules", "panels", "frames"]);
    expect(chambersFor(false).map((c) => c.id)).toEqual(["moves", "walls", "words", "text", "hinges", "letgo", "impact", "strain", "heavy", "stress", "scripts", "dormant"]);
  });
});
