// F and V (ADR-024, decision 1): F follows a touched link, never the held prop; V
// travels through the held link prop. happy-dom lays nothing out: the page here has
// no links, so the only link the wizard touches is a prop.
import type { Item } from "@webwiz/protocol";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { KICK_TIMING, type Wizard } from "@webwiz/sim";
import { PORTAL_KICK } from "@webwiz/render";
import { createLinkTravel, PORTAL_KICK_COMMIT_MS } from "../lib/links";
import type { LinkProp } from "../lib/props";

const HELD: LinkProp = { obj: "local:p1", href: "/wiki/Kettle", text: "Kettle", box: { x: 100, y: 54, w: 40, h: 16 } };
const RESTING: LinkProp = { obj: "local:p2", href: "/wiki/Tea", text: "Tea", box: { x: 100, y: 120, w: 30, h: 16 } };
const WIZARD = { x: 100, y: 72, w: 18, h: 44, facing: 1 } as Wizard;

const STANDING = { ...WIZARD, contact: { kind: "ground", surface: { kind: "floor" } }, posture: "stand", locomotion: "walk", vx: 0 } as Wizard;
const setup = (touching: { held: boolean; resting: boolean; href?: string }, options: { clock?: () => number; acknowledge?: () => Promise<boolean> } = {}) => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/Toaster" });
  const doc = new win.DOMParser().parseFromString(`<!doctype html><body><div class="mw-parser-output"><p>No links here.</p></div></body>`, "text/html") as unknown as Document;
  const went: string[] = [];
  const links = createLinkTravel({
    win: win as unknown as globalThis.Window,
    root: doc.querySelector(".mw-parser-output")!,
    heldItem: (): Item | null => null,
    linksTouching: (_box, _slack, withHeld) => [...(touching.held && withHeld ? [HELD] : []), ...(touching.resting ? [{ ...RESTING, href: touching.href ?? RESTING.href }] : [])],
    heldLink: () => HELD,
    linkUsed: options.acknowledge ?? (() => Promise.resolve(true)),
    ...(options.clock ? { kickClock: options.clock } : {}),
    notice: () => undefined,
    navigate: (path) => went.push(path),
  });
  return { links, went };
};

describe("the kick's timing", () => {
  it("is one timing: the drawing's portal kick and the sim's melee pose", () => {
    expect(PORTAL_KICK).toEqual(KICK_TIMING);
  });
});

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
    expect(links.status().last).toMatchObject({ touched: "prop", outcome: "authorizing", path: "/wiki/Tea" });
    await Promise.resolve();
    expect(links.status().last).toMatchObject({ outcome: "followed" });
    expect(went).toEqual(["/wiki/Tea"]);
  });

  it("V travels through the held link prop", async () => {
    const { links, went } = setup({ held: true, resting: true });
    links.travelHeld();
    expect(links.status().last).toMatchObject({ touched: "prop", outcome: "authorizing", path: "/wiki/Kettle" });
    await Promise.resolve();
    expect(links.status().last).toMatchObject({ outcome: "followed" });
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

describe("F portal kick — the same allowlisted target at contact", () => {
  it("waits for contact and authority, coalesces repeated presses, and navigates exactly once", async () => {
    let now = 0;
    let sent = 0;
    let answer!: (ok: boolean) => void;
    const { links, went } = setup({ held: true, resting: true }, {
      clock: () => now,
      acknowledge: () => { sent++; return new Promise<boolean>((resolve) => { answer = resolve; }); },
    });
    links.press(STANDING);
    links.afterFrame(STANDING);
    expect(links.kickFrame(STANDING)).not.toBeNull();
    links.press(STANDING); // repeats cannot restart the windup
    now = PORTAL_KICK_COMMIT_MS - 1;
    expect(links.hasPending()).toBe(false);
    expect(sent).toBe(0);
    now++;
    expect(links.hasPending()).toBe(true);
    links.afterFrame(STANDING);
    expect(sent).toBe(1);
    expect(went).toEqual([]);
    links.afterFrame(STANDING);
    expect(sent).toBe(1);
    answer(true);
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Tea"]);
  });

  it.each(["removed", "changed-href", "interrupted", "paused"] as const)("never follows a stale target (%s)", async (reason) => {
    let now = 0;
    let sent = 0;
    const touching = { held: false, resting: true, href: "/wiki/Tea" };
    const { links, went } = setup(touching, { clock: () => now, acknowledge: async () => { sent++; return true; } });
    links.press(STANDING);
    links.afterFrame(STANDING);
    if (reason === "removed") touching.resting = false;
    if (reason === "changed-href") touching.href = "/wiki/Kettle";
    if (reason === "paused") links.cancelKick();
    now = PORTAL_KICK_COMMIT_MS;
    links.afterFrame(reason === "interrupted" ? { ...STANDING, contact: { kind: "air" } } : STANDING);
    await Promise.resolve();
    expect(sent).toBe(0);
    expect(went).toEqual([]);
    expect(links.kickFrame(STANDING)).toBeNull();
  });

  it("rechecks the original page anchor against the allowlist, not a replacement or changed href", async () => {
    const win = new Window({ url: "https://en.wikipedia.org/wiki/Toaster" });
    const doc = win.document as unknown as Document;
    const root = doc.createElement("div");
    root.className = "mw-parser-output";
    const a = doc.createElement("a");
    a.setAttribute("href", "/wiki/Tea");
    a.textContent = "Tea";
    root.append(a);
    doc.body.append(root);
    const rect = { left: 100, top: 100, right: 130, bottom: 115, width: 30, height: 15, x: 100, y: 100, toJSON: () => ({}) } as DOMRect;
    a.getBoundingClientRect = () => rect;
    const createRange = doc.createRange.bind(doc);
    doc.createRange = () => {
      const r = createRange();
      r.getClientRects = () => [rect] as unknown as DOMRectList;
      return r;
    };
    let now = 0;
    let sent = 0;
    const notices: string[] = [];
    const went: string[] = [];
    const links = createLinkTravel({
      win: win as unknown as globalThis.Window, root, heldItem: () => null,
      linksTouching: () => [], heldLink: () => null, kickClock: () => now,
      linkUsed: async () => { sent++; return true; }, notice: (key) => notices.push(key),
      navigate: (path) => went.push(path),
    });
    links.press(STANDING);
    links.afterFrame(STANDING);
    expect(links.kickFrame(STANDING)).not.toBeNull();
    a.setAttribute("href", "https://example.org/");
    now = PORTAL_KICK_COMMIT_MS;
    links.afterFrame(STANDING);
    await Promise.resolve();
    expect(sent).toBe(0);
    expect(went).toEqual([]);
    expect(links.kickFrame(STANDING)).toBeNull();
    // The next press on that blocked address keeps the ordinary blocked feedback.
    links.press(STANDING);
    links.afterFrame(STANDING);
    expect(notices).toEqual(["toastPortalOutside"]);
  });

  // R5 (rule 8): the link F follows is frozen when F lands (its element, resolved address,
  // visibility and connection) and checked again after the worker's reply, just before
  // navigating. Any change aborts.
  const pageLink = (opts: { covered?: boolean; hidden?: boolean; offscreen?: boolean } = {}) => {
    const win = new Window({ url: "https://en.wikipedia.org/wiki/Toaster" });
    const doc = win.document as unknown as Document;
    const root = doc.createElement("div");
    root.className = "mw-parser-output";
    const a = doc.createElement("a");
    a.setAttribute("href", "/wiki/Tea");
    const span = doc.createElement("span");
    span.textContent = "Tea";
    a.append(span);
    root.append(a);
    const cover = doc.createElement("div");
    doc.body.append(root, cover);
    const top = opts.offscreen ? win.innerHeight + 40 : 100;
    const rect = { left: 100, top, right: 130, bottom: top + 15, width: 30, height: 15, x: 100, y: top, toJSON: () => ({}) } as DOMRect;
    a.getBoundingClientRect = () => rect;
    const createRange = doc.createRange.bind(doc);
    doc.createRange = () => {
      const r = createRange();
      r.getClientRects = () => [rect] as unknown as DOMRectList;
      return r;
    };
    const state = { covered: opts.covered ?? false, hidden: opts.hidden ?? false };
    (a as unknown as { checkVisibility: () => boolean }).checkVisibility = () => !state.hidden;
    let answer!: (ok: boolean) => void;
    const went: string[] = [];
    const links = createLinkTravel({
      win: win as unknown as globalThis.Window, root, heldItem: () => null,
      linksTouching: () => [], heldLink: () => null,
      linkUsed: () => new Promise<boolean>((resolve) => { answer = resolve; }), notice: () => undefined,
      navigate: (path) => went.push(path),
      hitAt: () => (!a.isConnected ? null : state.covered ? cover : a.firstElementChild),
    });
    const at = { ...STANDING, x: 100, y: top - 28 };
    return { a, doc, links, went, state, at, ack: async (ok = true) => { answer(ok); await Promise.resolve(); await Promise.resolve(); } };
  };

  it("follows a visible, uncovered page link after the worker's reply (the control case)", async () => {
    const t = pageLink();
    t.links.press(t.at, false);
    t.links.afterFrame(t.at);
    expect(t.links.status().last?.outcome).toBe("authorizing");
    await t.ack();
    expect(t.went).toEqual(["/wiki/Tea"]);
  });

  it.each(["covered", "hidden", "offscreen"] as const)("never asks the worker for a link that is %s when F lands", async (how) => {
    const t = pageLink({ [how]: true });
    t.links.press(t.at, false);
    t.links.afterFrame(t.at);
    expect(t.links.status().last).toMatchObject({ outcome: "blocked" });
    expect(t.went).toEqual([]);
  });

  it.each([
    ["detached", (t: ReturnType<typeof pageLink>) => t.a.remove()],
    ["covered", (t: ReturnType<typeof pageLink>) => { t.state.covered = true; }],
    ["hidden", (t: ReturnType<typeof pageLink>) => { t.state.hidden = true; }],
    ["sent elsewhere by a new <base>", (t: ReturnType<typeof pageLink>) => { const b = t.doc.createElement("base"); b.setAttribute("href", "https://evil.example/"); t.doc.head.append(b); }],
    ["given a different href", (t: ReturnType<typeof pageLink>) => t.a.setAttribute("href", "/wiki/Kettle")],
    ["made a download", (t: ReturnType<typeof pageLink>) => t.a.setAttribute("download", "")],
  ])("aborts when the link is %s before the worker's reply", async (_how, change) => {
    const t = pageLink();
    t.links.press(t.at, false);
    t.links.afterFrame(t.at);
    expect(t.links.status().last?.outcome).toBe("authorizing");
    change(t);
    await t.ack();
    expect(t.went).toEqual([]);
    expect(t.links.status()).toMatchObject({ travelling: false, last: { outcome: "refused" } });
  });

  it("worker rejection never claims follow or navigates", async () => {
    let now = 0;
    const { links, went } = setup({ held: false, resting: true }, { clock: () => now, acknowledge: async () => false });
    links.press(STANDING);
    links.afterFrame(STANDING);
    now = PORTAL_KICK_COMMIT_MS;
    links.afterFrame(STANDING);
    expect(links.status().last?.outcome).toBe("authorizing");
    await Promise.resolve();
    expect(links.status().last?.outcome).toBe("refused");
    expect(went).toEqual([]);
  });

  it("never navigates after teardown, even if the worker later acknowledges", async () => {
    let answer!: (ok: boolean) => void;
    const { links, went } = setup({ held: true, resting: true }, { acknowledge: () => new Promise<boolean>((resolve) => { answer = resolve; }) });
    links.travelHeld();
    links.dispose();
    answer(true);
    await Promise.resolve();
    expect(went).toEqual([]);
  });

  it("keeps F immediate if the wizard is moving quickly, and V immediate for a held link", async () => {
    const { links, went } = setup({ held: true, resting: true }, { clock: () => 0 });
    links.press({ ...STANDING, vx: 220 });
    links.afterFrame(STANDING);
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Tea"]);
    links.resumed();
    links.travelHeld();
    await Promise.resolve();
    expect(went).toEqual(["/wiki/Tea", "/wiki/Kettle"]);
  });
});
