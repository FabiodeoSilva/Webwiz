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
