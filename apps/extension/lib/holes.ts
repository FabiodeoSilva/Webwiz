// Holes (ADR-023, decisions 1 and 2; owner ruling 2026-12-09: every displaced element
// leaves a hole). A grabbed character, word, heading or link joins the `ww-hole`
// highlight, which our stylesheet makes transparent; an image or any other element is
// hidden by an exact structural selector in that stylesheet (`visibility: hidden`, so
// its space stays). The page's structure never changes. Each hole is also cut out of
// the level, and a transparent catcher in the document layer takes the clicks there.
//
// H2 (adopted from the spike, docs/reviews/H2-spike.md): the stylesheet is ours, a
// constructed sheet appended to `document.adoptedStyleSheets` from the game's world
// and marked by its first rule (`HOLE_SHEET_MARKER`). The game holds each hidden
// element itself; a MutationObserver on `body` remakes its selector from where the
// element is now, before the next frame, so a site that inserts, removes or moves
// nodes never gets the wrong element hidden. An element that leaves the document,
// or no longer has an exact selector, closes its hole. A site that drops our sheet
// is obeyed: every hole closes, the sheet is never put back, and later grabs leave
// no hole. When an element can't be matched exactly, it isn't lifted at all.
//
// Layout is read here (rects, selectors), so every call runs in the task after the
// frame (ADR-019).
import { graphemeStarts, structuralPath, textPieces, type GrabTarget, type Reading } from "@webwiz/adapters";
import { HOLE_HIGHLIGHT, HOLE_SHEET_MARKER, MAX_HIDDEN_ELEMENTS, holeStylesheet, type StripMask } from "@webwiz/protocol";
import { createHoleCatcher, createPropView, type PropView, type DocumentLayer, type HoleCatcher, type PageBox } from "@webwiz/render";
import type { HoleRect, Level } from "@webwiz/sim";
import { sameSource, sourcesOverlap, type SourceClaim } from "./source-claims";

import type { RuleChunk } from "./rule-material";
type OrdinarySource = { kind: "text"; ranges: Range[] } | { kind: "element"; el: Element; selector: string };
type StripSource = RuleChunk & { kind: "strip"; selector: string };
type Source = OrdinarySource | StripSource;
type Hole = { id: number; source: Source; rects: HoleRect[]; catcher: HoleCatcher; platform?: number };

export type HolesOptions = {
  doc: Document;
  win: Window;
  layer: DocumentLayer;
};

/** Why a grab leaves no hole: nothing on the page matches it exactly, too many elements are already hidden, or the site dropped our sheet. */
export type Refusal = "unmatched" | "limit" | "dropped" | "claimed";

/** Open holes by kind; `textChars`: how many characters (graphemes) each text hole leaves, never the text. */
export type HolesStatus = {
  open: number;
  hidden: number;
  text: number;
  textChars: number[];
  refused: number;
  /** Our sheet is adopted now. */
  sheet: boolean;
  /** The site dropped our sheet: every hole closed, and grabs leave none until the next game. */
  dropped: boolean;
  /** The observer runs: only while an element hole is open. */
  observing: boolean;
  /** Selector rewrites after the site changed the document (one per batch that moved a hidden element). */
  tracked: number;
  /** The longest one tracking pass took (ms): the observer's cost (H2 spike, limit 8). */
  trackMaxMs: number;
};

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
  const stripViews = new Map<string, { signature: string; views: PropView[] }>();
  const reservations = new Map<number, { source: SourceClaim; signature: string }>();
  const signature = (source: SourceClaim): string => source.kind === "text" ? JSON.stringify(source.ranges.map(r => r.toString())) : "";
  let nextReservation = 1;
  let nextId = 1;
  let level: Level | null = null;
  let highlight: Highlight | null = null;
  /** Our adopted sheet, its text now, whether the site took it away, and whether the observer runs (only while an element hole is open). */
  let sheet: CSSStyleSheet | null = null;
  let observing = false;
  let written = "";
  let dropped = false;
  let frame = 0;
  let tracked = 0;
  let trackMaxMs = 0;
  let refused = 0;
  const observer = new MutationObserver(() => track());

  const toPage = (r: DOMRect): HoleRect => ({ x: r.left + o.win.scrollX, y: r.top + o.win.scrollY, w: r.width, h: r.height });

  /** Child positions from `body` (ADR-024, decision 6: the whole page): matches exactly this element, checked before use. */
  const selectorOf = (el: Element): string | null => structuralPath(o.doc, el);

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
    if (source.kind === "strip") return [source.box];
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

  /** Our sheet out of the page's list; whatever the site holds stays, in its order. */
  const unadopt = () => {
    observer.disconnect();
    observing = false;
    cancelAnimationFrame(frame);
    const mine = sheet;
    sheet = null;
    written = "";
    if (mine) o.doc.adoptedStyleSheets = o.doc.adoptedStyleSheets.filter((s) => s !== mine);
  };

  /** Paint just the uncut intervals of each masked strip in our own layer.
   * One source mask, regardless of how many chunks have left it. */
  const stripGroups = () => {
    const groups = new Map<string, StripSource[]>();
    for (const h of holes.values()) if (h.source.kind === "strip") {
      const key = h.source.selector + ":" + h.source.side;
      const group = groups.get(key) ?? [];
      group.push(h.source); groups.set(key, group);
    }
    return groups;
  };
  const syncStrips = () => {
    const groups = stripGroups();
    for (const [key, old] of stripViews) if (!groups.has(key)) {
      for (const v of old.views) v.destroy();
      stripViews.delete(key);
    }
    for (const [key, group] of groups) {
      const signature = group.map(g => g.index).sort((a, b) => a - b).join(",");
      if (stripViews.get(key)?.signature === signature) continue;
      for (const v of stripViews.get(key)?.views ?? []) v.destroy();
      const first = group[0]!;
      const views: PropView[] = [];
      const draw = (a: number, b: number) => {
        if (b - a < 0.01) return;
        const v = createPropView(o.layer, { role: "body", solidColor: first.color, w: b - a, h: first.whole.h });
        v.moveTo((a + b) / 2, first.whole.y + first.whole.h / 2, 0);
        views.push(v);
      };
      let x = first.whole.x;
      for (const g of [...group].sort((a,b) => a.box.x - b.box.x)) {
        draw(x, g.box.x); x = Math.max(x, g.box.x + g.box.w);
      }
      draw(x, first.whole.x + first.whole.w);
      stripViews.set(key, { signature, views });
    }
  };

  /** The sheet holes need now: none without holes, else the marker, the highlight rule and the hidden elements. */
  const syncSheet = () => {
    syncStrips();
    if (dropped) return;
    if (holes.size === 0) {
      unadopt();
      return;
    }
    const hidden = [...holes.values()].flatMap((h) => (h.source.kind === "element" ? [h.source.selector] : []));
    const strips: StripMask[] = [...stripGroups().values()].map(g => ({ selector: g[0]!.selector, side: g[0]!.side }));
    const trackedCount = hidden.length + strips.length;
    // The observer follows hidden elements only: text holes are ranges, which follow their text by themselves.
    if (trackedCount > 0 && !observing) {
      observer.observe(o.doc.body, { childList: true, subtree: true });
      observing = true;
    } else if (trackedCount === 0 && observing) {
      observer.disconnect();
      observing = false;
    }
    const css = `${HOLE_SHEET_MARKER}\n${holeStylesheet(hidden, strips)}`;
    if (sheet === null) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      written = css;
      o.doc.adoptedStyleSheets = [...o.doc.adoptedStyleSheets, sheet];
      frame = requestAnimationFrame(watch);
      return;
    }
    if (css === written) return;
    // Only the rules that changed: Chrome then restyles what those rules touch, where a
    // whole new text restyles the document (measured in e2e/holes-sheet.spec.ts).
    const want = css.split("\n");
    const have = written.split("\n");
    if (sheet.cssRules.length !== have.length) {
      // The engine kept a different number of rules than we wrote: indices don't line up, so the whole text.
      sheet.replaceSync(css);
      written = css;
      return;
    }
    const both = Math.min(want.length, have.length);
    for (let i = 0; i < both; i++) {
      if (want[i] === have[i]) continue;
      sheet.deleteRule(i);
      sheet.insertRule(want[i]!, i);
    }
    for (let i = have.length - 1; i >= want.length; i--) sheet.deleteRule(i);
    for (let i = have.length; i < want.length; i++) sheet.insertRule(want[i]!, i);
    written = css;
  };

  /**
   * The site changed the document: each hidden element's selector from where it is now
   * (run at the microtask checkpoint after the site's task, so before the next frame).
   */
  const track = () => {
    const t0 = performance.now();
    const lost: number[] = [];
    let moved = false;
    for (const hole of holes.values()) {
      if (hole.source.kind === "text") continue;
      const selector = hole.source.el.isConnected ? selectorOf(hole.source.el) : null;
      if (!selector) lost.push(hole.id);
      else if (selector !== hole.source.selector) {
        if (hole.source.kind === "strip") { lost.push(hole.id); continue; }
        hole.source.selector = selector;
        moved = true;
      }
    }
    if (moved) tracked++;
    for (const id of lost) close(id);
    syncSheet();
    trackMaxMs = Math.max(trackMaxMs, performance.now() - t0);
  };

  /** Each frame while adopted: a site that dropped our sheet is obeyed (never put back), and every hole closes. */
  const watch = () => {
    if (sheet === null) return;
    if (o.doc.adoptedStyleSheets.includes(sheet)) {
      frame = requestAnimationFrame(watch);
      return;
    }
    dropped = true;
    observer.disconnect();
    observing = false;
    sheet = null;
    written = "";
    for (const id of [...holes.keys()]) close(id);
  };

  const place = (hole: Hole) => {
    level?.addHole(hole.id, hole.rects, hole.platform);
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
  const sourceOf = (target: GrabTarget, reading: Reading): OrdinarySource | null => {
    if (!target.el.isConnected) return null;
    if (target.kind === "image") {
      const selector = selectorOf(target.el);
      return selector ? { kind: "element", el: target.el, selector } : null;
    }
    const ranges = rangesOf(target, reading);
    return ranges.length > 0 && ranges.every(r => !r.collapsed && r.startContainer.isConnected && r.endContainer.isConnected)
      ? { kind: "text", ranges } : null;
  };
  const conflict = (source: SourceClaim, except?: number): boolean =>
    [...holes.values()].some(h => h.source.kind === "strip"
      ? source.kind === "element" && (source.el.contains(h.source.el) || h.source.el.contains(source.el))
      : sourcesOverlap(source, h.source)) ||
    [...reservations].some(([id, other]) => id !== except && sourcesOverlap(source, other.source));
  const whyNot = (target: GrabTarget, reading: Reading): Refusal | null => {
    if (dropped) return "dropped";
    const source = sourceOf(target, reading);
    if (!source) return "unmatched";
    if (conflict(source)) return "claimed";
    if (source.kind === "element" &&
      [...holes.values()].filter(h => h.source.kind === "element").length +
      [...reservations.values()].filter(r => r.source.kind === "element").length + stripGroups().size >= MAX_HIDDEN_ELEMENTS) return "limit";
    return null;
  };

  return {
    /** Non-mutating source query for the material zone, including pending grabs.
     * Geometry overlap is not source overlap (kerning, ligatures). */
    claimed(target: GrabTarget, reading: Reading): boolean {
      if (holes.size === 0 && reservations.size === 0) return !target.el.isConnected;
      const source = sourceOf(target, reading);
      return source === null || conflict(source);
    },
    /** Why a grab target couldn't leave a hole (checked before the grab is requested), or null if it can; counts a refusal. */
    refusal(target: GrabTarget, reading: Reading): Refusal | null {
      const why = whyNot(target, reading);
      if (why) refused++;
      return why;
    },
    /** The level in play (first, and after each rescan): every open hole is cut into it. */
    setLevel(next: Level) {
      level = next;
      for (const hole of holes.values()) level.addHole(hole.id, hole.rects, hole.platform);
    },
    /** Reserve the exact original source before an async authority request or physical commit. */
    reserve(target: GrabTarget, reading: Reading): number | null {
      const why = whyNot(target, reading);
      if (why) { refused++; return null; }
      const source = sourceOf(target, reading);
      if (!source) return null;
      const id = nextReservation++;
      reservations.set(id, { source, signature: signature(source) });
      return id;
    },
    release(id: number) { reservations.delete(id); },
    /** Atomically consume one reservation into the existing reversible hole path. */
    open(target: GrabTarget, reading: Reading, reservation: number, platform?: number): number | null {
      const reserved = reservations.get(reservation);
      const source = sourceOf(target, reading);
      if (!reserved || !source || dropped || !sameSource(reserved.source, source) || reserved.signature !== signature(source) || conflict(source, reservation)) {
        reservations.delete(reservation);
        refused++;
        return null;
      }
      reservations.delete(reservation);
      const rects = measure(source);
      if (rects.length === 0) {
        refused++;
        return null;
      }
      const hole: Hole = { id: nextId++, source, rects, catcher: createHoleCatcher(o.layer, union(rects)!), ...(platform === undefined ? {} : { platform }) };
      holes.set(hole.id, hole);
      if (source.kind === "text") for (const r of source.ranges) ensureHighlight().add(r);
      place(hole);
      syncSheet();
      return hole.id;
    },
    stripMasked(chunk: RuleChunk): boolean {
      return [...holes.values()].some(h => h.source.kind === "strip" && h.source.el === chunk.el && h.source.side === chunk.side);
    },
    /** One exact visual strip chunk owns one scoped collision cut. The
     * remaining source paint is redrawn, not turned into extra bodies. */
    openStrip(chunk: RuleChunk, platform: number): number | null {
      if (dropped || !chunk.el.isConnected || !level) return null;
      const selector = selectorOf(chunk.el);
      if (!selector || [...holes.values()].some(h => h.source.kind === "element" && (h.source.el.contains(chunk.el) || chunk.el.contains(h.source.el)))) return null;
      if ([...reservations.values()].some(r => r.source.kind === "element" && (r.source.el.contains(chunk.el) || chunk.el.contains(r.source.el)))) return null;
      const group = stripGroups().get(selector + ":" + chunk.side);
      if (group?.some(g => g.index === chunk.index || (Math.min(g.box.x + g.box.w, chunk.box.x + chunk.box.w) - Math.max(g.box.x, chunk.box.x) > 0.01))) return null;
      if (!group && stripGroups().size + [...holes.values()].filter(h => h.source.kind === "element").length +
          [...reservations.values()].filter(r => r.source.kind === "element").length >= MAX_HIDDEN_ELEMENTS) return null;
      const hole: Hole = { id: nextId++, source: { ...chunk, kind: "strip", selector }, rects: [chunk.box],
        catcher: createHoleCatcher(o.layer, chunk.box), platform };
      holes.set(hole.id, hole);
      place(hole);
      syncSheet();
      return hole.id;
    },
    close,
    has: (id: number): boolean => holes.has(id),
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
        if (hole.source.kind === "strip") { lost.push(hole.id); continue; }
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
      dropped,
      observing,
      tracked,
      trackMaxMs,
    }),
    /** Teardown: our highlight out of the registry, our stylesheet out of the page, the catchers gone. */
    dispose() {
      for (const group of stripViews.values()) for (const v of group.views) v.destroy();
      stripViews.clear();
      for (const hole of holes.values()) hole.catcher.destroy();
      holes.clear();
      reservations.clear();
      if (highlight && CSS.highlights.get(HOLE_HIGHLIGHT) === highlight) CSS.highlights.delete(HOLE_HIGHLIGHT);
      highlight = null;
      unadopt();
    },
  };
};

export type Holes = ReturnType<typeof createHoles>;
