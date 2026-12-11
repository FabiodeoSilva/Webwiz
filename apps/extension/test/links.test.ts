// F and V (ADR-024, decision 1): F follows a touched link, never the held prop; V
// travels through the held link prop. happy-dom lays nothing out: the page here has
// no links, so the only link the wizard touches is a prop.
import type { Item } from "@webwiz/protocol";
import type { Wizard } from "@webwiz/sim";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createLinkTravel } from "../lib/links";
import type { LinkProp } from "../lib/props";

const HELD: LinkProp = { obj: "local:p1", href: "/wiki/Kettle", text: "Kettle", box: { x: 100, y: 54, w: 40, h: 16 } };
const RESTING: LinkProp = { obj: "local:p2", href: "/wiki/Tea", text: "Tea", box: { x: 100, y: 120, w: 30, h: 16 } };
const WIZARD = { x: 100, y: 72, w: 18, h: 44, facing: 1 } as Wizard;

const setup = (touching: { held: boolean; resting: boolean }) => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/Toaster" });
  const doc = new win.DOMParser().parseFromString(`<!doctype html><body><div class="mw-parser-output"><p>No links here.</p></div></body>`, "text/html") as unknown as Document;
  const went: string[] = [];
  const links = createLinkTravel({
    win: win as unknown as globalThis.Window,
    root: doc.querySelector(".mw-parser-output")!,
    heldItem: (): Item | null => null,
    linksTouching: (_box, _slack, withHeld) => [...(touching.held && withHeld ? [HELD] : []), ...(touching.resting ? [RESTING] : [])],
    heldLink: () => HELD,
    linkUsed: () => Promise.resolve(true),
    notice: () => undefined,
    navigate: (path) => went.push(path),
  });
  return { links, went };
};

describe("F and V (ADR-024, decision 1)", () => {
  it("F never takes the held prop, even when it's the only link touched", () => {
    const { links } = setup({ held: true, resting: false });
    links.press(WIZARD);
    links.afterFrame();
    expect(links.status().last).toMatchObject({ touched: null, outcome: "nothing" });
  });

  it("F takes a link prop the wizard touches that isn't in his hands", async () => {
    const { links, went } = setup({ held: true, resting: true });
    links.press(WIZARD);
    links.afterFrame();
    expect(links.status().last).toMatchObject({ touched: "prop", outcome: "followed", path: "/wiki/Tea" });
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Tea"]);
  });

  it("V travels through the held link prop", async () => {
    const { links, went } = setup({ held: true, resting: true });
    links.travelHeld();
    expect(links.status().last).toMatchObject({ touched: "prop", outcome: "followed", path: "/wiki/Kettle" });
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Kettle"]);
  });
});

describe("back from the back/forward cache (M2 N1)", () => {
  it("a page that followed a link follows links again once resumed", async () => {
    const { links, went } = setup({ held: true, resting: true });
    links.travelHeld();
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Kettle"]);
    // The page went into the cache mid-travel; nothing follows until it resumes.
    links.press(WIZARD);
    links.afterFrame();
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Kettle"]);
    links.resumed();
    links.press(WIZARD);
    links.afterFrame();
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Kettle", "/wiki/Tea"]);
  });
});

describe("show/hide toggles (M2 A1)", () => {
  const withToggle = (body: string) => {
    const win = new Window({ url: "https://en.wikipedia.org/wiki/Toaster" });
    const doc = new win.DOMParser().parseFromString(`<!doctype html><body><div class="mw-parser-output">${body}</div></body>`, "text/html") as unknown as Document;
    const root = doc.querySelector(".mw-parser-output")!;
    const toggle = root.querySelector(".mw-collapsible-toggle") as HTMLElement;
    // happy-dom lays nothing out: the toggle sits at the wizard's hands.
    toggle.getBoundingClientRect = () => ({ left: 100, top: 80, right: 130, bottom: 96, width: 30, height: 16, x: 100, y: 80, toJSON: () => ({}) }) as DOMRect;
    let clicks = 0;
    toggle.addEventListener("click", () => clicks++);
    const notices: string[] = [];
    const went: string[] = [];
    const links = createLinkTravel({
      win: win as unknown as globalThis.Window,
      root,
      heldItem: () => null,
      linksTouching: () => [],
      heldLink: () => null,
      linkUsed: () => Promise.resolve(true),
      notice: (key) => notices.push(key),
      navigate: (path) => went.push(path),
    });
    return { links, clicks: () => clicks, notices, went };
  };

  it("F presses the toggle the wizard touches: one click, no travel, no worker", () => {
    const t = withToggle(`<table class="mw-collapsible"><caption><span class="mw-collapsible-toggle"><a role="button" tabindex="0">hide</a></span></caption><tr><td>Row</td></tr></table>`);
    t.links.press(WIZARD);
    t.links.afterFrame();
    expect(t.clicks()).toBe(1);
    expect(t.links.status()).toMatchObject({ last: { touched: "page", outcome: "toggled" }, travelling: false });
    expect(t.went).toEqual([]);
    expect(t.notices).toEqual([]);
  });

  it("a toggle that wraps a control isn't pressed: the sealed door", () => {
    const t = withToggle(`<div class="mw-collapsible"><span class="mw-collapsible-toggle"><input></span></div>`);
    t.links.press(WIZARD);
    t.links.afterFrame();
    expect(t.clicks()).toBe(0);
    expect(t.links.status().last).toMatchObject({ outcome: "blocked", reason: "not-allowlisted" });
    expect(t.notices).toEqual(["toastPortalSealed"]);
  });
});

describe("audio players (M2 A2)", () => {
  it("F plays the audio player the wizard touches, and pauses it on the next press; never travels", () => {
    const win = new Window({ url: "https://en.wikipedia.org/wiki/Kettle" });
    const doc = new win.DOMParser().parseFromString(`<!doctype html><body><div class="mw-parser-output"><figure><span><audio controls data-mw-tmh></audio></span></figure></div></body>`, "text/html") as unknown as Document;
    const root = doc.querySelector(".mw-parser-output")!;
    const audio = root.querySelector("audio") as HTMLMediaElement;
    audio.getBoundingClientRect = () => ({ left: 100, top: 80, right: 330, bottom: 112, width: 230, height: 32, x: 100, y: 80, toJSON: () => ({}) }) as DOMRect;
    let paused = true;
    const calls: string[] = [];
    Object.defineProperty(audio, "paused", { get: () => paused });
    audio.play = () => {
      calls.push("play");
      paused = false;
      return Promise.resolve();
    };
    audio.pause = () => {
      calls.push("pause");
      paused = true;
    };
    const went: string[] = [];
    const links = createLinkTravel({
      win: win as unknown as globalThis.Window,
      root,
      heldItem: () => null,
      linksTouching: () => [],
      heldLink: () => null,
      linkUsed: () => Promise.resolve(true),
      notice: () => undefined,
      navigate: (path) => went.push(path),
    });
    links.press(WIZARD);
    links.afterFrame();
    expect(links.status().last).toMatchObject({ touched: "page", outcome: "played" });
    links.press(WIZARD);
    links.afterFrame();
    expect(links.status().last).toMatchObject({ outcome: "paused" });
    expect(calls).toEqual(["play", "pause"]);
    expect(went).toEqual([]);
  });
});
