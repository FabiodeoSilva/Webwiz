// Holes (ADR-023, decisions 1 and 2; owner ruling 2026-12-09: every displaced element
// leaves a hole). A grabbed character, word, heading or link joins the `ww-hole`
// highlight, which our stylesheet makes transparent; an image or any other element is
// hidden by an exact structural selector in that stylesheet (`visibility: hidden`, so
// its space stays). The page's structure never changes. Each hole is also cut out of
// the level, and a transparent catcher in the document layer takes the clicks there.
//
// The service worker inserts and removes the stylesheet (`page.style`), building it
// from the selectors itself. When an element can't be matched exactly, it isn't
// lifted at all: no placeholder.
//
// Layout is read here (rects, selectors), so every call runs in the task after the
// frame (ADR-019).
import { graphemeStarts, textPieces, type GrabTarget, type Reading } from "@webwiz/adapters";
import { HOLE_HIGHLIGHT, HOLE_SELECTOR, MAX_HIDDEN_ELEMENTS } from "@webwiz/protocol";
import { createHoleCatcher, type DocumentLayer, type HoleCatcher, type PageBox } from "@webwiz/render";
import type { HoleRect, Level } from "@webwiz/sim";

/** The element whose id roots every hidden element's selector. */
const ARTICLE_ROOT_ID = "mw-content-text";

type Source = { kind: "text"; ranges: Range[] } | { kind: "element"; el: Element; selector: string };
type Hole = { id: number; source: Source; rects: HoleRect[]; catcher: HoleCatcher };

export type HolesOptions = {
  doc: Document;
  win: Window;
  layer: DocumentLayer;
  /** Sends a message to the service worker (fire and forget). */
  send(message: unknown): void;
};

/** Why a grab leaves no hole: nothing on the page matches it exactly, or too many elements are already hidden. */
export type Refusal = "unmatched" | "limit";

/** Open holes by kind; `textChars`: how many characters (graphemes) each text hole leaves, never the text. */
export type HolesStatus = { open: number; hidden: number; text: number; textChars: number[]; refused: number; sheet: boolean };

const union = (rects: readonly HoleRect[]): PageBox | null => {
  if (rects.length === 0) return null;
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

const overlaps = (a: HoleRect, b: PageBox) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export const createHoles = (o: HolesOptions) => {
  const holes = new Map<number, Hole>();
  let nextId = 1;
  let level: Level | null = null;
  let highlight: Highlight | null = null;
  /** The selectors in the stylesheet the worker last inserted for us; null when none is in. */
  let sheet: string[] | null = null;
  let refused = 0;

  const toPage = (r: DOMRect): HoleRect => ({ x: r.left + o.win.scrollX, y: r.top + o.win.scrollY, w: r.width, h: r.height });

  /** Child positions from the article root: matches exactly this element, checked before use. */
  const selectorOf = (el: Element): string | null => {
    const root = o.doc.getElementById(ARTICLE_ROOT_ID);
    if (!root?.contains(el) || el === root) return null;
    const steps: string[] = [];
    for (let e: Element = el; e !== root; e = e.parentElement!) {
      if (!e.parentElement) return null;
      steps.unshift(`*:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
    }
    const selector = `#${ARTICLE_ROOT_ID} > ${steps.join(" > ")}`;
    if (!HOLE_SELECTOR.test(selector)) return null;
    const found = o.doc.querySelectorAll(selector);
    return found.length === 1 && found[0] === el ? selector : null;
  };

  const rangesOf = (target: GrabTarget, reading: Reading): Range[] => {
    if (target.word) {
      // Part of the element's text (a word, a grapheme): just those characters.
      return textPieces(reading, target.anchor, target.word.start, target.word.end).map((p) => {
        const r = o.doc.createRange();
        r.setStart(p.node, p.start);
        r.setEnd(p.node, p.end);
        return r;
      });
    }
    const r = o.doc.createRange();
    r.selectNodeContents(target.el);
    return [r];
  };

  const measure = (source: Source): HoleRect[] => {
    if (source.kind === "element") {
      const r = source.el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? [toPage(r)] : [];
    }
    return source.ranges.flatMap((range) => [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map(toPage));
  };

  /** Our highlight in the page's registry (one per document, shared with the page's own scripts). */
  const ensureHighlight = (): Highlight => {
    highlight ??= new Highlight();
    if (CSS.highlights.get(HOLE_HIGHLIGHT) !== highlight) CSS.highlights.set(HOLE_HIGHLIGHT, highlight);
    return highlight;
  };

  /** Asks the worker for the stylesheet holes need now: none without holes, else the highlight rule and the hidden elements. */
  const syncSheet = () => {
    const next = holes.size === 0 ? null : [...holes.values()].flatMap((h) => (h.source.kind === "element" ? [h.source.selector] : []));
    if (next === null && sheet === null) return;
    if (next !== null && sheet !== null && next.length === sheet.length && next.every((s, i) => s === sheet![i])) return;
    o.send({ v: 1, t: "page.style", hidden: next, previous: sheet });
    sheet = next;
  };

  const place = (hole: Hole) => {
    level?.addHole(hole.id, hole.rects);
    const box = union(hole.rects);
    if (box) hole.catcher.moveTo(box);
  };

  /** Heals a hole: the text or element shows again, its surfaces come back. */
  const close = (id: number) => {
    const hole = holes.get(id);
    if (!hole) return;
    holes.delete(id);
    if (hole.source.kind === "text" && highlight) for (const r of hole.source.ranges) highlight.delete(r);
    level?.removeHole(id);
    hole.catcher.destroy();
    syncSheet();
  };

  /** Whether a grab target could leave a hole: an exact selector, or text to highlight. */
  /** Why a grab target can't leave a hole: no exact match on the page, or too many hidden elements; null if it can. */
  const whyNot = (target: GrabTarget, reading: Reading): Refusal | null => {
    if (target.kind === "image") {
      if (selectorOf(target.el) === null) return "unmatched";
      return [...holes.values()].filter((h) => h.source.kind === "element").length < MAX_HIDDEN_ELEMENTS ? null : "limit";
    }
    return rangesOf(target, reading).length > 0 ? null : "unmatched";
  };

  return {
    /** Why a grab target couldn't leave a hole (checked before the grab is requested), or null if it can; counts a refusal. */
    refusal(target: GrabTarget, reading: Reading): Refusal | null {
      const why = whyNot(target, reading);
      if (why) refused++;
      return why;
    },
    /** The level in play (first, and after each rescan): every open hole is cut into it. */
    setLevel(next: Level) {
      level = next;
      for (const hole of holes.values()) level.addHole(hole.id, hole.rects);
    },
    /**
     * Opens a hole where a grab target is. Returns its id, or null when it can't be
     * matched exactly (the grab then lifts nothing).
     */
    open(target: GrabTarget, reading: Reading): number | null {
      let source: Source;
      if (target.kind === "image") {
        const selector = selectorOf(target.el);
        const hidden = [...holes.values()].filter((h) => h.source.kind === "element").length;
        if (!selector || hidden >= MAX_HIDDEN_ELEMENTS) {
          refused++;
          return null;
        }
        source = { kind: "element", el: target.el, selector };
      } else {
        const ranges = rangesOf(target, reading);
        if (ranges.length === 0) {
          refused++;
          return null;
        }
        source = { kind: "text", ranges };
      }
      const rects = measure(source);
      if (rects.length === 0) {
        refused++;
        return null;
      }
      const hole: Hole = { id: nextId++, source, rects, catcher: createHoleCatcher(o.layer, union(rects)!) };
      holes.set(hole.id, hole);
      if (source.kind === "text") for (const r of source.ranges) ensureHighlight().add(r);
      place(hole);
      syncSheet();
      return hole.id;
    },
    close,
    /** Where a hole is now (document px), for a prop floating home. */
    box: (id: number): PageBox | null => union(holes.get(id)?.rects ?? []),
    /** Whether a point is inside any hole (that spot can't be grabbed again). */
    contains(x: number, y: number): boolean {
      for (const hole of holes.values()) for (const r of hole.rects) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return true;
      return false;
    },
    /** Whether anything in `boxes` is in the hole (healing waits until it's clear). */
    blocked(id: number, boxes: readonly PageBox[]): boolean {
      const hole = holes.get(id);
      return !!hole && hole.rects.some((r) => boxes.some((b) => overlaps(r, b)));
    },
    /**
     * After a rescan (the page reflowed): measure every hole again, move its cut and
     * catcher, check each hidden element's selector still matches it exactly (else
     * make it again), and put our highlight back if something took it out.
     */
    relayout() {
      const lost: number[] = [];
      for (const hole of holes.values()) {
        if (hole.source.kind === "element") {
          const selector = hole.source.el.isConnected ? selectorOf(hole.source.el) : null;
          // No exact match any more: stop hiding rather than risk hiding something else.
          if (!selector) {
            lost.push(hole.id);
            continue;
          }
          hole.source.selector = selector;
        }
        hole.rects = measure(hole.source);
        place(hole);
      }
      for (const id of lost) close(id);
      if ([...holes.values()].some((h) => h.source.kind === "text")) ensureHighlight();
      syncSheet();
    },
    status: (): HolesStatus => ({
      open: holes.size,
      hidden: [...holes.values()].filter((h) => h.source.kind === "element").length,
      text: [...holes.values()].filter((h) => h.source.kind === "text").length,
      textChars: [...holes.values()].flatMap((h) => (h.source.kind === "text" ? [graphemeStarts(h.source.ranges.map((r) => r.toString()).join("")).length] : [])),
      refused,
      sheet: sheet !== null,
    }),
    /** Teardown: our highlight out of the registry, our stylesheet out of the page, the catchers gone. */
    dispose() {
      for (const hole of holes.values()) hole.catcher.destroy();
      holes.clear();
      if (highlight && CSS.highlights.get(HOLE_HIGHLIGHT) === highlight) CSS.highlights.delete(HOLE_HIGHLIGHT);
      highlight = null;
      syncSheet();
    },
  };
};

export type Holes = ReturnType<typeof createHoles>;
