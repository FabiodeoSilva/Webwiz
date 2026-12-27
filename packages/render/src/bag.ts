// The bag (M2 S2; extension doc, Section 7.2) on the screen layer: a grid of the
// items kept in the Store, each drawn from its snapshot as its prop is (drawLook,
// the props' own stylesheet and the page's look), images included. A click, or
// Enter or Space on a focused cell, takes that item in hand; the arrow keys move
// between cells and Tab stays inside the panel. Like the pause menu, it takes
// clicks and covers nothing else, opens with focus inside it, and gives focus
// back when it closes. Every string arrives already localized (rule 14) and is set
// with textContent; item names are page text, set the same way (rule 1).
import { drawLook, PROP_CSS, type PageLook, type PropLook } from "./props.js";
import type { ScreenLayer } from "./screen-layer.js";

/** A cell's side, px: an item is scaled down to fit inside it, never up. */
export const BAG_CELL_PX = 64;
const CELL_INSET_PX = 6;
const COLUMNS = 8;

const CSS = `
${PROP_CSS}
.bag {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(${COLUMNS * (BAG_CELL_PX + 6) + 34}px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto;
  padding: 16px; border-radius: 10px; box-sizing: border-box; pointer-events: auto;
  background: #141a23; color: #f3eee4; border: 1px solid #c4a774;
  font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 4px 24px rgba(0, 0, 0, .4);
}
.bag h2 { margin: 0 0 4px; font: bold 18px/1.3 system-ui, sans-serif; color: #c4a774; }
.bag p { margin: 0 0 12px; }
.bag ul { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.bag li { margin: 0; padding: 0; }
.bag .cell {
  position: relative; display: block; width: ${BAG_CELL_PX}px; height: ${BAG_CELL_PX}px; padding: 0; overflow: hidden;
  border-radius: 6px; box-sizing: border-box; cursor: pointer;
  background: #f8f9fa; border: 2px solid #4a5d72;
}
.bag .cell:hover { border-color: #c4a774; }
.bag .cell:focus-visible { outline: 3px solid #c4a774; outline-offset: 2px; }
.bag .cell .prop { pointer-events: none; user-select: none; -webkit-user-select: none; cursor: inherit; transform-origin: 0 0; will-change: auto; }
.bag .close {
  display: block; width: 100%; padding: 8px 12px; border-radius: 6px; box-sizing: border-box;
  background: #222c3a; color: #f3eee4; border: 1px solid #4a5d72; font: 14px/1.3 system-ui, sans-serif; text-align: left; cursor: pointer;
}
.bag .close:hover { background: #2d3a4b; }
.bag .close:focus-visible { outline: 2px solid #c4a774; outline-offset: 2px; }
[hidden] { display: none !important; }
`;

export type BagStrings = {
  title: string;
  /** Under the title, with items: how to take one and how to close. */
  hint: string;
  /** Under the title, with none. */
  empty: string;
  close: string;
  /** A cell's accessible name, from the item's name. */
  cellLabel(name: string): string;
};

/** One kept item: its id, how it draws (px for this page) and its name. */
export type BagCell = { id: string; look: PropLook; name: string };

export type BagActions = {
  /** A cell was chosen: take this item in hand. */
  take(id: string): void;
  /** The close button. */
  close(): void;
};

export type Bag = {
  /** Opens with these cells, focus on the first (on the close button when empty). */
  open(cells: readonly BagCell[]): void;
  /** Redraws the cells of an open bag (the Store changed meanwhile), keeping focus near where it was. */
  update(cells: readonly BagCell[]): void;
  close(): void;
  isOpen(): boolean;
  /** The page's body font and colors, as the props have them. */
  setPageLook(look: PageLook): void;
  /** The ids drawn, in order (end-to-end checks). */
  shown(): string[];
  destroy(): void;
};

export const createBag = (screen: ScreenLayer, strings: BagStrings, actions: BagActions): Bag => {
  const doc = screen.root.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  const style = make("style");
  style.textContent = CSS;
  const panel = make("section", "bag");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  const titleId = `${screen.host.id}-bag-title`;
  panel.setAttribute("aria-labelledby", titleId);
  panel.hidden = true;
  const title = make("h2", undefined, strings.title);
  title.id = titleId;
  const hint = make("p");
  const list = make("ul");
  const closeButton = make("button", "close", strings.close);
  closeButton.type = "button";
  closeButton.addEventListener("click", () => actions.close());
  panel.append(title, hint, list, closeButton);
  screen.root.append(style, panel);

  let open = false;
  let before: Element | null = null;
  let ids: string[] = [];

  const cellsNow = () => [...list.querySelectorAll<HTMLButtonElement>("button.cell")];
  const active = () => (screen.root as unknown as { activeElement: Element | null }).activeElement;

  const draw = (cells: readonly BagCell[]) => {
    ids = cells.map((c) => c.id);
    hint.textContent = cells.length > 0 ? strings.hint : strings.empty;
    list.replaceChildren(
      ...cells.map((c) => {
        const li = make("li");
        const b = make("button", "cell");
        b.type = "button";
        b.dataset["item"] = c.id;
        b.setAttribute("aria-label", strings.cellLabel(c.name));
        b.title = c.name;
        const prop = make("div");
        drawLook(prop, c.look);
        const room = BAG_CELL_PX - 2 * CELL_INSET_PX - 4; // inside the 2 px border
        const k = Math.min(1, room / c.look.w, room / c.look.h);
        const inner = BAG_CELL_PX - 4;
        prop.style.transform = `translate(${(inner - c.look.w * k) / 2}px, ${(inner - c.look.h * k) / 2}px) scale(${k})`;
        b.append(prop);
        b.addEventListener("click", () => actions.take(c.id));
        li.append(b);
        return li;
      }),
    );
  };

  // Arrows move between cells, a row at a time up and down; Tab stays in the panel.
  panel.addEventListener("keydown", (e) => {
    if (!open) return;
    const cells = cellsNow();
    const focusables: HTMLElement[] = [...cells, closeButton];
    const at = focusables.indexOf(active() as HTMLElement);
    if (e.key === "Tab") {
      const edge = e.shiftKey ? focusables[0] : focusables.at(-1);
      if (at >= 0 && active() !== edge) return;
      e.preventDefault();
      (e.shiftKey ? focusables.at(-1) : focusables[0])?.focus();
      return;
    }
    const i = cells.indexOf(active() as HTMLButtonElement);
    if (i < 0 || cells.length === 0) return;
    const top = cells[0]!.offsetTop;
    const perRow = Math.max(1, cells.findIndex((c) => c.offsetTop !== top) === -1 ? cells.length : cells.findIndex((c) => c.offsetTop !== top));
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow, Home: -i, End: cells.length - 1 - i }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    cells[Math.min(cells.length - 1, Math.max(0, i + step))]?.focus();
  });

  return {
    open(cells) {
      if (open) return;
      open = true;
      before = doc.activeElement;
      draw(cells);
      panel.hidden = false;
      (cellsNow()[0] ?? closeButton).focus();
    },
    update(cells) {
      if (!open) return;
      const at = cellsNow().indexOf(active() as HTMLButtonElement);
      draw(cells);
      const now = cellsNow();
      (at >= 0 ? (now[Math.min(at, now.length - 1)] ?? closeButton) : closeButton).focus();
    },
    close() {
      if (!open) return;
      open = false;
      panel.hidden = true;
      list.replaceChildren();
      ids = [];
      const back = before as HTMLElement | null;
      before = null;
      if (back && back !== screen.host && back !== doc.body && back.isConnected) back.focus();
      else if (doc.activeElement === screen.host) screen.host.blur();
    },
    isOpen: () => open,
    setPageLook(look) {
      const s = panel.style;
      s.setProperty("--ww-font", look.font);
      s.setProperty("--ww-text", look.text);
      s.setProperty("--ww-link", look.link);
      s.setProperty("--ww-em", `${look.emPx}px`);
    },
    shown: () => [...ids],
    destroy() {
      style.remove();
      panel.remove();
    },
  };
};
