import { Window } from "happy-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BAG_CELL_PX, createBag, createScreenLayer, type BagCell, type BagStrings } from "../src/index.js";

const STRINGS: BagStrings = {
  title: "Bag",
  hint: "Click or Enter takes one in hand. I or Esc closes.",
  empty: "Your bag is empty.",
  close: "Close",
  cellLabel: (name) => `Take ${name}`,
};

const IMG = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Toaster.jpg";
const CELLS: BagCell[] = [
  { id: "it-1", look: { role: "h2", text: "History", w: 120, h: 30 }, name: "History" },
  { id: "it-2", look: { role: "body", imageSrc: IMG, w: 220, h: 400 }, name: "Toaster.jpg" },
  { id: "it-3", look: { role: "link", text: "bread", w: 40, h: 16, style: { family: "serif", sizePx: 14, weight: 400, italic: true, color: "rgb(0, 0, 0)" } }, name: "bread" },
];

let doc: Document;
let page: HTMLButtonElement;
beforeEach(() => {
  doc = new Window({ url: "https://en.wikipedia.org/wiki/X" }).document as unknown as Document;
  page = doc.createElement("button");
  doc.body.append(page);
});

const setup = () => {
  const screen = createScreenLayer(doc, "ww-s1");
  const actions = { take: vi.fn(), close: vi.fn() };
  const bag = createBag(screen, STRINGS, actions);
  const panel = screen.root.querySelector(".bag") as HTMLElement;
  const cells = () => [...panel.querySelectorAll<HTMLButtonElement>("button.cell")];
  const focused = () => (doc.activeElement === screen.host ? (screen.root as unknown as { activeElement: Element | null }).activeElement : doc.activeElement);
  const key = (k: string, shiftKey = false) => focused()?.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }));
  return { screen, bag, actions, panel, cells, focused, key };
};

describe("the bag (M2 S2)", () => {
  it("is closed until opened, then a dialog with a cell per item, focus on the first", () => {
    const { bag, panel, cells, focused } = setup();
    expect(panel.hidden).toBe(true);
    expect(bag.isOpen()).toBe(false);
    page.focus();
    bag.open(CELLS);
    expect(panel.hidden).toBe(false);
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(panel.getAttribute("aria-modal")).toBe("true");
    expect(cells().map((c) => c.dataset["item"])).toEqual(["it-1", "it-2", "it-3"]);
    expect(bag.shown()).toEqual(["it-1", "it-2", "it-3"]);
    expect(cells().map((c) => c.getAttribute("aria-label"))).toEqual(["Take History", "Take Toaster.jpg", "Take bread"]);
    expect(focused()).toBe(cells()[0]);
    expect(panel.textContent).toContain(STRINGS.hint);
  });

  it("draws each item as its prop draws: text with textContent and its own style, images from Wikimedia only", () => {
    const { bag, cells } = setup();
    bag.open(CELLS);
    const [h, img, link] = cells().map((c) => c.firstElementChild as HTMLElement);
    expect(h!.className).toBe("prop h2 text");
    expect(h!.textContent).toBe("History");
    expect(img!.querySelector("img")!.getAttribute("src")).toBe(IMG);
    expect(link!.className).toBe("prop link text");
    expect(link!.style.getPropertyValue("font-style")).toBe("italic");
    expect(() => bag.update([{ id: "it-9", look: { role: "body", imageSrc: "https://evil.example/a.png", w: 10, h: 10 }, name: "a" }])).toThrow(/Wikimedia/);
  });

  it("scales a big item down to fit its cell, never a small one up", () => {
    const { bag, cells } = setup();
    bag.open(CELLS);
    const scaleOf = (i: number) => Number(/scale\(([\d.]+)\)/.exec((cells()[i]!.firstElementChild as HTMLElement).style.transform)![1]);
    expect(scaleOf(1) * 400).toBeLessThanOrEqual(BAG_CELL_PX);
    expect(scaleOf(1)).toBeLessThan(1);
    expect(scaleOf(2)).toBe(1);
  });

  it("takes the clicked item, or the focused one on Enter (a button's own click)", () => {
    const { bag, actions, cells } = setup();
    bag.open(CELLS);
    cells()[1]!.click();
    expect(actions.take).toHaveBeenCalledWith("it-2");
  });

  it("moves between cells with the arrows, Home and End; Tab stays in the panel", () => {
    const { bag, cells, focused, key, panel } = setup();
    bag.open(CELLS);
    key("ArrowRight");
    expect(focused()).toBe(cells()[1]);
    key("ArrowLeft");
    key("ArrowLeft");
    expect(focused()).toBe(cells()[0]);
    key("End");
    expect(focused()).toBe(cells()[2]);
    key("Home");
    expect(focused()).toBe(cells()[0]);
    const close = panel.querySelector<HTMLButtonElement>("button.close")!;
    close.focus();
    key("Tab");
    expect(focused()).toBe(cells()[0]);
    key("Tab", true);
    expect(focused()).toBe(close);
  });

  it("says when it's empty and focuses Close; Close reports", () => {
    const { bag, actions, panel, cells, focused } = setup();
    bag.open([]);
    expect(cells()).toHaveLength(0);
    expect(panel.textContent).toContain(STRINGS.empty);
    const close = panel.querySelector<HTMLButtonElement>("button.close")!;
    expect(focused()).toBe(close);
    close.click();
    expect(actions.close).toHaveBeenCalledOnce();
  });

  it("closes empty and gives focus back to what had it", () => {
    const { bag, panel, cells } = setup();
    page.focus();
    bag.open(CELLS);
    bag.close();
    expect(panel.hidden).toBe(true);
    expect(cells()).toHaveLength(0);
    expect(bag.shown()).toEqual([]);
    expect(doc.activeElement).toBe(page);
    bag.close(); // twice is harmless
    expect(bag.isOpen()).toBe(false);
  });

  it("redraws on update, keeping focus at the same place", () => {
    const { bag, cells, focused, key } = setup();
    bag.open(CELLS);
    key("End");
    bag.update(CELLS.slice(0, 2));
    expect(cells()).toHaveLength(2);
    expect(focused()).toBe(cells()[1]);
  });

  it("takes the page's look, as the props do", () => {
    const { bag, panel } = setup();
    bag.setPageLook({ font: "sans-serif", text: "rgb(32, 33, 34)", link: "rgb(51, 102, 204)", emPx: 14 });
    expect(panel.style.getPropertyValue("--ww-em")).toBe("14px");
    expect(panel.style.getPropertyValue("--ww-link")).toBe("rgb(51, 102, 204)");
  });

  it("is removed whole on destroy", () => {
    const { bag, screen } = setup();
    bag.open(CELLS);
    bag.destroy();
    expect(screen.root.querySelector(".bag")).toBeNull();
  });
});
