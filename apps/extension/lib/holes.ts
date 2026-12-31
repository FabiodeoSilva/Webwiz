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
import { flatFrameWidths, graphemeStarts, sourceOf, structuralPath, textPieces, type FrameWidths, type GrabTarget, type Reading } from "@webwiz/adapters";
import { HOLE_HIGHLIGHT, HOLE_SELECTOR, HOLE_SHEET_MARKER, MAX_HIDDEN_ELEMENTS, holeStylesheet } from "@webwiz/protocol";
import { createHoleCatcher, createHoleCatcherPool, MAX_POOLED_HOLE_RECTS, validHoleRect, type DocumentLayer, type HoleCatcher, type PageBox } from "@webwiz/render";
import type { HoleRect, HoleScope, Level } from "@webwiz/sim";
import { emptyPaintBox, type PaintSourceRecord, type ImageSourceRecord, type RuleSourceRecord } from "./source";
import { opaquePaint, paintRect, sideSegments } from "./paint-pieces";
import { frameMaskUrl } from "./frame-mask";
import { boxGrid, type BoxGrid } from "./geometry";

type Source = { kind: "text"; ranges: Range[]; textSource?: number } | { kind: "element"; el: Element; selector: string } | RuleSourceRecord | ImageSourceRecord | PaintSourceRecord;

/** Preserve the unbroken spans of an empty HR via one clip polygon. Its top
 * edge connects the visible rectangles with zero-area bridges. No page text
 * or unverified CSS can enter this rule; it never changes layout dimensions. */
export const ruleClip = (selector: string, spans: readonly { from: number; to: number }[]): string => {
  if (selector.length > 512 || !HOLE_SELECTOR.test(selector)) throw new Error("invalid rule selector");
  const points: string[] = [];
  const x = (n: number) => `${(100 * n).toFixed(5)}%`;
  let end = 0;
  const keep = (a: number, b: number) => {
    if (b > a) points.push(`${x(a)} 0%`, `${x(a)} 100%`, `${x(b)} 100%`, `${x(b)} 0%`);
  };
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    if (!(Number.isFinite(s.from) && Number.isFinite(s.to) && 0 <= s.from && s.from < s.to && s.to <= 1)) throw new Error("invalid rule span");
    keep(end, s.from);
    end = Math.max(end, s.to);
  }
  keep(end, 1);
  return `${selector} { clip-path: polygon(${points.length ? points.join(", ") : "0 0, 0 0, 0 0"}) !important; }`;
};
/** Paint only a single horizontal border; never clip its element or text.
 * Equal adjacent gradient stops form hard, non-fading gaps. No image URL. */
export const borderRulePaint = (selector: string, spans: readonly RuleSourceRecord[]): string => {
  if (selector.length > 512 || !HOLE_SELECTOR.test(selector)) throw new Error("invalid border selector");
  const first = spans[0];
  if (!first || (first.side !== "top" && first.side !== "bottom") || !/^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(first.color)) throw new Error("invalid border source");
  const stops: string[] = [];
  const x = (n: number) => `${(100 * n).toFixed(5)}%`;
  let end = 0;
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    if (span.side !== first.side || span.color !== first.color || !(Number.isFinite(span.from) && Number.isFinite(span.to) && 0 <= span.from && span.from < span.to && span.to <= 1)) throw new Error("invalid border span");
    if (span.from < end) throw new Error("overlapping border spans");
    if (span.from > end) stops.push(`${first.color} ${x(end)}`, `${first.color} ${x(span.from)}`);
    stops.push(`transparent ${x(span.from)}`, `transparent ${x(span.to)}`);
    end = span.to;
  }
  if (end < 1) stops.push(`${first.color} ${x(end)}`, `${first.color} 100%`);
  // Keep the computed border color and width intact even when entirely
  // detached, so the scanner still knows the original stroke on reflow.
  const width = first.side === "top" ? "1 0 0 0" : "0 0 1 0";
  return `${selector} { border-image-source: linear-gradient(to right, ${stops.join(", ")}) !important; border-image-slice: 1 0 1 0 !important; border-image-width: ${width} !important; border-image-outset: 0 !important; border-image-repeat: stretch !important; }`;
};
/** Mask only the verified surface. Keep original computed paint dimensions. */
const compatibleFrame = (a: PaintSourceRecord, b: PaintSourceRecord): boolean =>
  a.sourceId === b.sourceId && a.color === b.color &&
  (a.segment && b.segment ? a.segment.grid.across === b.segment.grid.across && a.segment.grid.down === b.segment.grid.down &&
    (!a.frame && !b.frame || !!a.frame && !!b.frame && a.frame.every((v, i) => v === b.frame![i]))
    : !a.segment && !b.segment && !!a.frame && !!b.frame && a.frame.every((v, i) => v === b.frame![i]));

export const paintMask = (sources: readonly PaintSourceRecord[]): string => {
  const source = sources[0];
  if (!source) throw new Error("empty paint mask");
  const { selector, layer } = source;
  if (selector.length > 512 || !HOLE_SELECTOR.test(selector) || !opaquePaint(source.color)) throw new Error("invalid paint source");
  if (sources.length > 1 && sources.some((s) => !compatibleFrame(source, s) || s.selector !== selector)) throw new Error("incompatible paint mask");
  if (layer === "background") return `${selector} { clip-path: polygon(0 0, 0 0, 0 0) !important; }`;
  if (!["top", "right", "bottom", "left"].includes(layer)) throw new Error("invalid paint layer");
  // A border's segments (P3 B3): one pixel each of the element's nine-slice image.
  const image = source.segment ? `url("${frameMaskUrl(source.color, sources.map((s) => s.segment ? { layer: s.layer, index: s.segment.index } : s.layer), source.segment.grid)}")`
    : source.frame ? `url("${frameMaskUrl(source.color, sources.map((s) => s.layer))}")` : "linear-gradient(transparent, transparent)";
  return `${selector} { border-image-source: ${image} !important; border-image-slice: 1 !important; border-image-width: 1 !important; border-image-outset: 0 !important; border-image-repeat: stretch !important; }`;
};
type Hole = { id: number; source: Source; rects: HoleRect[]; catcher: HoleCatcher | null }; // null: pooled ephemeral source

export type HolesOptions = {
  doc: Document;
  win: Window;
  layer: DocumentLayer;
};

/** Why a grab leaves no hole: nothing on the page matches it exactly, too many elements are already hidden, or the site dropped our sheet. */
export type Refusal = "unmatched" | "limit" | "dropped";

/** Open holes by kind; `textChars`: how many characters (graphemes) each text hole leaves, never the text. */
export type HolesStatus = {
  open: number;
  pooledHoles: number;
  pooledRects: number;
  pooledNodes: number;
  hidden: number;
  text: number;
  textChars: number[];
  /** Each open hole's box, document px (end-to-end checks of where things are). */
  boxes: PageBox[];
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
  /** The hole overlay (P2 A3): a grid of the open holes' rectangles, paint aside, rebuilt after a hole opens, heals or moves. */
  let overlay: BoxGrid | null = null;
  /** The open holes' rectangles, paint aside, for seeing Back through the page (ADR-031); a new array only when they change. */
  let seen: readonly HoleRect[] | null = null;
  /** Counts every change to the holes or their rectangles, so a cached answer about them can tell it's old. */
  let revision = 0;
  const changed = () => { overlay = null; seen = null; revision++; };
  const holes = new (class extends Map<number, Hole> {
    override set(k: number, v: Hole) { changed(); return super.set(k, v); }
    override delete(k: number) { changed(); return super.delete(k); }
    override clear() { changed(); super.clear(); }
  })();
  const overlayOf = (): BoxGrid => (overlay ??= boxGrid([...holes.values()].filter((h) => h.source.kind !== "paint").map((h) => [h.id, h.rects] as const)));
  // B4's measurement builds give each measured letter room for its hole (0 elsewhere: the usual budget).
  const pool = createHoleCatcherPool(o.layer, __BENCH_CAPACITY__ ? Math.max(MAX_POOLED_HOLE_RECTS, 2 * __BENCH_CAPACITY__) : MAX_POOLED_HOLE_RECTS);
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
  const imageObserver = new MutationObserver(() => track());
  let observingImages = false;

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
    if (source.kind !== "text") {
      const r = source.el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return [];
      const b = toPage(r);
      if (__PHYSICS_PREVIEW__ && source.kind === "paint") {
        const cs = o.win.getComputedStyle(source.el);
        if (source.layer === "background") return emptyPaintBox(source.el) && cs.backgroundColor === source.color ? [b] : [];
        const side = source.layer;
        const h = Number.parseFloat(cs.getPropertyValue(`border-${side}-width`));
        const frame = source.frame ? flatFrameWidths(cs) : null;
        if (source.frame && (!frame || !source.frame.every((v, i) => v === frame[i]))) return [];
        const rect = paintRect(b, side, h, frame ?? undefined);
        if (!(h >= 1 && validHoleRect(rect) && cs.getPropertyValue(`border-${side}-color`) === source.color)) return [];
        if (!source.segment) return [rect];
        // A border's segment (P3 B3): its own part of the side, cut as when it was measured.
        const widths: FrameWidths = frame ?? [side === "top" ? h : 0, side === "right" ? h : 0, side === "bottom" ? h : 0, side === "left" ? h : 0];
        const segments = sideSegments(b, side, widths);
        const seg = segments[source.segment.index];
        return segments.length === source.segment.count && seg && validHoleRect(seg) ? [seg] : [];
      }
      if (!__PHYSICS_PREVIEW__ || source.kind !== "rule") return [b];
      const stripe = { ...b };
      if (source.side) {
        const style = o.win.getComputedStyle(source.el);
        const h = Number.parseFloat(source.side === "top" ? style.borderTopWidth : style.borderBottomWidth);
        if (!(h > 0 && h <= 4)) return [];
        stripe.y += source.side === "bottom" ? stripe.h - h : 0;
        stripe.h = h;
      }
      return [{ ...stripe, x: stripe.x + stripe.w * source.from, w: stripe.w * (source.to - source.from) }];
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
    imageObserver.disconnect();
    observingImages = false;
    observing = false;
    cancelAnimationFrame(frame);
    const mine = sheet;
    sheet = null;
    written = "";
    if (mine) o.doc.adoptedStyleSheets = o.doc.adoptedStyleSheets.filter((s) => s !== mine);
  };

  /**
   * The sheet holes need now: the marker, the highlight rule and the hidden elements.
   * Adopted at the first hole and kept, emptied to the marker and the highlight rule, when
   * the last one closes: taking an adopted sheet with a cascade layer out of the page's list
   * restyles the whole document (150 ms on United States's 18,600 elements, measured with
   * no game, P2 C2), and putting it back costs about half that. It leaves at teardown.
   */
  const syncSheet = () => {
    if (dropped) return;
    if (holes.size === 0 && sheet === null) return;
    const hidden = [...holes.values()].flatMap((h) => (h.source.kind === "element" || h.source.kind === "image" ? [h.source.selector] : []));
    const ruleGroups = new Map<string, RuleSourceRecord[]>();
    if (__PHYSICS_PREVIEW__) for (const h of holes.values()) if (h.source.kind === "rule") {
      const group = ruleGroups.get(h.source.selector) ?? [];
      group.push(h.source);
      ruleGroups.set(h.source.selector, group);
    }
    // The observer follows hidden or clipped elements; text holes are ranges.
    const paintGroups = new Map<string, PaintSourceRecord[]>();
    if (__PHYSICS_PREVIEW__) for (const h of holes.values()) if (h.source.kind === "paint") {
      const group = paintGroups.get(h.source.selector) ?? [];
      group.push(h.source);
      paintGroups.set(h.source.selector, group);
    }
    const elements = hidden.length + ruleGroups.size + paintGroups.size;
    if (elements > 0 && !observing) {
      observer.observe(o.doc.body, { childList: true, subtree: true });
      observing = true;
    } else if (elements === 0 && observing) {
      observer.disconnect();
      observing = false;
    }
    const hasImages = [...holes.values()].some((h) => h.source.kind === "image");
    if (hasImages !== observingImages) {
      observingImages = hasImages;
      if (hasImages) imageObserver.observe(o.doc.body, { subtree: true, attributes: true, attributeFilter: ["src", "srcset", "sizes"] });
      else imageObserver.disconnect();
    }
    const css = [HOLE_SHEET_MARKER, holeStylesheet(hidden), ...(__PHYSICS_PREVIEW__ ? [...[...ruleGroups].map(([selector, spans]) => spans[0]!.side ? borderRulePaint(selector, spans) : ruleClip(selector, spans)), ...[...paintGroups.values()].map(paintMask)] : [])].join("\n");
    if (sheet === null) {
      // Built before it's ours: a sheet that fails to build is never kept (nothing adopted to take back).
      const next = new CSSStyleSheet();
      next.replaceSync(css);
      sheet = next;
      written = css;
      o.doc.adoptedStyleSheets = [...o.doc.adoptedStyleSheets, next];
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
      if (!selector || selector.length > 512 || (hole.source.kind === "paint" && hole.source.layer === "background" && !emptyPaintBox(hole.source.el)) || (hole.source.kind === "image" && (hole.source.el.currentSrc || hole.source.el.src) !== hole.source.src)) lost.push(hole.id);
      else if (selector !== hole.source.selector) {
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
    imageObserver.disconnect();
    observingImages = false;
    observing = false;
    sheet = null;
    written = "";
    pool.batch(() => { for (const id of [...holes.keys()]) close(id); });
  };

  // A visual mask removes only the collider of its own measured surface.
  // Measured text fragments also carry their block owner across rescans.
  const scopeOf = (source: Source): HoleScope | undefined => {
    if (source.kind === "text") return source.textSource === undefined ? undefined : { source: source.textSource, surface: "text" };
    // A border's segment (P3 B3) takes out only its span of the side's collider.
    if (source.kind === "paint") return { source: source.sourceId, surface: source.segment ? (source.collision === "rule" ? "rule-span" : "solid-span") : source.collision ?? "solid" };
    return { source: sourceOf(source.el)!, surface: source.kind === "rule" ? "rule-span" : "solid" };
  };

  const place = (hole: Hole) => {
    level?.addHole(hole.id, hole.rects, scopeOf(hole.source));
    const box = union(hole.rects);
    if (box) hole.catcher?.moveTo(box);
  };

  /** Heals a hole: the text or element shows again, its surfaces come back. */
  const close = (id: number) => {
    const hole = holes.get(id);
    if (!hole) return;
    holes.delete(id);
    if (hole.source.kind === "text" && highlight) {
      for (const r of hole.source.ranges) highlight.delete(r);
      if (!highlight.size && CSS.highlights.get(HOLE_HIGHLIGHT) === highlight) CSS.highlights.delete(HOLE_HIGHLIGHT);
    }
    level?.removeHole(id);
    if (hole.catcher) hole.catcher.destroy();
    else pool.remove(id);
    syncSheet();
  };

  // The caller cannot register undo until it has an ID. Own every partial
  // allocation here, including a failed CSSOM edit after collision changed.
  const install = (hole: Hole): number | null => {
    const previousSheet = sheet;
    const previousCss = written;
    holes.set(hole.id, hole);
    try {
      if (!hole.catcher && hole.source.kind !== "paint" && !pool.set(hole.id, hole.rects)) {
        holes.delete(hole.id);
        refused++;
        return null;
      }
      if (hole.source.kind === "text") {
        for (const range of hole.source.ranges) ensureHighlight().add(range);
      }
      place(hole);
      syncSheet();
      return hole.id;
    } catch (error) {
      try {
        close(hole.id);
      } finally {
        // deleteRule may have succeeded before insertRule failed. The
        // cached string alone cannot tell whether the sheet is intact.
        if (previousSheet && sheet === previousSheet) {
          previousSheet.replaceSync(previousCss);
          written = previousCss;
        }
      }
      throw error;
    }
  };

  /** Whether a grab target could leave a hole: an exact selector, or text to highlight. */
  /** Why a grab target can't leave a hole: no exact match on the page, or too many hidden elements; null if it can. */
  const whyNot = (target: GrabTarget, reading: Reading): Refusal | null => {
    if (dropped) return "dropped";
    if (target.kind === "image") {
      if ([...holes.values()].some((h) => h.source.kind !== "text" && h.source.el === target.el)) return "unmatched";
      if (selectorOf(target.el) === null) return "unmatched";
      return [...holes.values()].filter((h) => h.source.kind === "element" || h.source.kind === "image").length < MAX_HIDDEN_ELEMENTS ? null : "limit";
    }
    return rangesOf(target, reading).length > 0 ? null : "unmatched";
  };

  const paintAvailable = (source: PaintSourceRecord): boolean => ![...holes.values()].some((h) =>
    h.source.kind !== "text" && h.source.el === source.el &&
      (h.source.kind !== "paint" || !compatibleFrame(h.source, source) ||
        (h.source.layer === source.layer && (!h.source.segment || !source.segment || h.source.segment.index === source.segment.index))));

  return {
    /** Why a grab target couldn't leave a hole (checked before the grab is requested), or null if it can; counts a refusal. */
    refusal(target: GrabTarget, reading: Reading): Refusal | null {
      const why = whyNot(target, reading);
      if (why) refused++;
      return why;
    },
    /** Identity only: exclude our own mask sheet from the CSSOM watcher. */
    ownsSheet: (candidate: CSSStyleSheet) => candidate === sheet,
    /** The level in play (first, and after each rescan): every open hole is cut into it. */
    setLevel(next: Level) {
      level = next;
      for (const hole of holes.values()) next.addHole(hole.id, hole.rects, scopeOf(hole.source));
    },
    /**
     * Opens a hole where a grab target is. Returns its id, or null when it can't be
     * matched exactly (the grab then lifts nothing).
     */
    open(target: GrabTarget, reading: Reading, admit?: (box: PageBox) => boolean): number | null {
      if (sheet !== null && !o.doc.adoptedStyleSheets.includes(sheet)) watch(); // fail closed even between frames (#169)
      if (dropped) {
        refused++;
        return null;
      }
      let source: Source;
      if (target.kind === "image") {
        const selector = selectorOf(target.el);
        const hidden = [...holes.values()].filter((h) => h.source.kind === "element" || h.source.kind === "image").length;
        if (!selector || hidden >= MAX_HIDDEN_ELEMENTS || [...holes.values()].some((h) => h.source.kind !== "text" && h.source.el === target.el)) {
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
        const resolved = target.anchor && reading.table ? reading.table.resolve(target.anchor.block).index : null;
        const block = resolved === null ? undefined : reading.blocks[resolved];
        // A link's owner is its enclosing text block. Never downgrade an
        // ambiguous inline extraction to a rectangle across every layer.
        const owner = block?.el as Element | undefined;
        if (target.kind === "link" && (!owner || !owner.contains(target.el))) {
          refused++;
          return null;
        }
        const textSource = owner && (target.word || owner.contains(target.el)) ? owner : target.el;
        source = { kind: "text", ranges, textSource: sourceOf(textSource)! };
      }
      const rects = measure(source);
      const box = union(rects);
      if (!box || (admit && !admit(box))) {
        refused++;
        return null;
      }
      const hole: Hole = { id: nextId++, source, rects, catcher: createHoleCatcher(o.layer, box) };
      return install(hole);
    },
    /**
     * Opens a text hole from ranges and rects measured earlier, in the task after the
     * frame (P1's live zone): no layout read, so a word breaking off inside the frame
     * leaves its hole the same step (docs/plans/physics.md, L2). Null when our sheet was
     * dropped or there's nothing to cut.
     */
    openText(ranges: readonly Range[], rects: readonly HoleRect[], textSource?: number): number | null {
      if (dropped || ranges.length === 0 || rects.length === 0) {
        refused++;
        return null;
      }
      const hole: Hole = { id: nextId++, source: { kind: "text", ranges: [...ranges], ...(textSource !== undefined ? { textSource } : {}) }, rects: rects.map((r) => ({ ...r })), catcher: null };
      return install(hole);
    },
    /** A measured HR fragment leaves only its own stripe, using the same
     * pooled geometry and adopted sheet as text pieces. No layout read. */
    openRule(source: RuleSourceRecord, rects: readonly HoleRect[]): number | null {
      if (!__PHYSICS_PREVIEW__ || dropped || !source.el.isConnected || (source.side === undefined && source.el.localName !== "hr") ||
          (source.side !== undefined && (source.side !== "top" && source.side !== "bottom" || !/^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(source.color) || !(source.thickness! >= 1 && source.thickness! <= 4))) ||
          selectorOf(source.el) !== source.selector || source.selector.length > 512 ||
          !(Number.isFinite(source.from) && Number.isFinite(source.to) && 0 <= source.from && source.from < source.to && source.to <= 1) ||
          rects.length !== 1 || [...holes.values()].some((h) => h.source.kind === "rule" && h.source.el === source.el && (h.source.side !== source.side || h.source.color !== source.color || (h.source.from < source.to && source.from < h.source.to)))) {
        refused++;
        return null;
      }
      const hole: Hole = { id: nextId++, source: { ...source }, rects: rects.map((r) => ({ ...r })), catcher: null };
      return install(hole);
    },
    /** One whole-image mask and collision hole shared by every tile. Cached geometry only. */
    openImage(source: ImageSourceRecord): number | null {
      const hidden = [...holes.values()].filter((h) => h.source.kind === "element" || h.source.kind === "image").length;
      if (dropped || hidden >= MAX_HIDDEN_ELEMENTS || !source.el.isConnected ||
          (source.el.currentSrc || source.el.src) !== source.src || selectorOf(source.el) !== source.selector ||
          [...holes.values()].some((h) => h.source.kind !== "text" && h.source.el === source.el)) { refused++; return null; }
      const hole: Hole = { id: nextId++, source: { ...source }, rects: [{ ...source.whole }], catcher: null };
      return install(hole);
    },
    /** A paint mask never consumes clicks on a descendant or an overlapping layer. */
    openPaint(source: PaintSourceRecord, rects?: readonly HoleRect[]): number | null {
      if (!__PHYSICS_PREVIEW__ || dropped || !source.el.isConnected || sourceOf(source.el) !== source.sourceId ||
          (source.layer === "background" && !emptyPaintBox(source.el)) ||
          selectorOf(source.el) !== source.selector || source.selector.length > 512 ||
          !HOLE_SELECTOR.test(source.selector) || !opaquePaint(source.color) ||
          !["background", "top", "right", "bottom", "left"].includes(source.layer) ||
          !validHoleRect(source.whole) || !paintAvailable(source)) {
        refused++;
        return null;
      }
      // A border's segment (P3 B3): its own rect, as a rule's segment.
      if (source.segment && (rects?.length !== 1 || !validHoleRect(rects[0]!))) { refused++; return null; }
      const hole: Hole = { id: nextId++, source: { ...source }, rects: source.segment ? rects!.map((r) => ({ ...r })) : [{ ...source.whole }], catcher: null };
      return install(hole);
    },
    paintAvailable,
    detachedFrameSides: (el: Element): PaintSourceRecord[] => [...holes.values()].flatMap((h) => h.source.kind === "paint" && h.source.frame && h.source.el === el ? [h.source] : []),
    frameMasked: (el: Element) => [...holes.values()].some((h) => h.source.kind === "paint" && !!h.source.frame && h.source.el === el),
    ruleMasked: (el: Element) => [...holes.values()].some((h) => h.source.kind === "rule" && h.source.el === el),
    close,
    pooledRemaining: pool.remaining,
    pooledCost: (id: number): number => {
      const h = holes.get(id);
      return h && h.catcher === null && h.source.kind !== "paint" ? h.rects.length : 0;
    },
    batchPooled: pool.batch,
    /** Where a hole is now (document px), for a prop floating home. */
    box: (id: number): PageBox | null => union(holes.get(id)?.rects ?? []),
    /** Goes up whenever a hole opens, heals or moves. */
    revision: (): number => revision,
    /** Whether a point is inside any hole (that spot can't be grabbed again). */
    contains(x: number, y: number): boolean {
      return overlayOf().at(x, y).length > 0;
    },
    /** The hole overlay (P2 A3): the holes, paint aside, holding a point or meeting a box. */
    /** The open holes' rectangles, paint aside (ADR-031: Back is seen only through them); the same array until a hole opens, heals or moves. */
    rects: (): readonly HoleRect[] => (seen ??= [...holes.values()].filter((h) => h.source.kind !== "paint").flatMap((h) => h.rects.map((r) => ({ ...r })))),
    holesAt: (x: number, y: number): number[] => overlayOf().at(x, y),
    holesMeeting: (box: PageBox): number[] => overlayOf().meeting(box),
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
    prepareRelayout() {
      const lost: number[] = [];
      const measured: { hole: Hole; selector: string | null; rects: HoleRect[] }[] = [];
      for (const hole of holes.values()) {
        const selector = hole.source.kind !== "text"
          ? (hole.source.el.isConnected ? selectorOf(hole.source.el) : null) : null;
        if (hole.source.kind !== "text" && (!selector || selector.length > 512 || (hole.source.kind === "image" && (hole.source.el.currentSrc || hole.source.el.src) !== hole.source.src))) {
          lost.push(hole.id);
          continue;
        }
        const rects = measure(hole.source);
        if (hole.source.kind === "paint" && !rects.length) { lost.push(hole.id); continue; }
        measured.push({ hole, selector, rects });
      }
      // Called in the same observer delivery, after ALL geometry reads.
      return () => {
        if (dropped) return;
        // Publication only: pool.replace writes the SVG. Do not do it while the
        // layout lane is still measuring the rest of the page.
        const pooled = new Map<number, HoleRect[]>();
        for (const { hole, rects } of measured) {
          if (holes.get(hole.id) === hole && !hole.catcher && hole.source.kind !== "paint") pooled.set(hole.id, rects);
        }
        if (!pool.replace(pooled)) throw new Error("source-hole rectangle budget exceeded on reflow");
        for (const { hole, selector, rects } of measured) {
          if (holes.get(hole.id) !== hole) continue;
          if (hole.source.kind !== "text" && selector) hole.source.selector = selector;
          hole.rects = rects;
          changed();
          place(hole);
        }
        for (const id of lost) close(id);
        if ([...holes.values()].some((h) => h.source.kind === "text")) ensureHighlight();
        syncSheet();
      };
    },
    relayout() {
      this.prepareRelayout()();
    },
    /** Whether the site dropped our sheet (cheap: inside the frame). */
    dropped: (): boolean => dropped,
    status: (): HolesStatus => ({
      open: holes.size,
      ...pool.status(),
      hidden: [...holes.values()].filter((h) => h.source.kind === "element" || h.source.kind === "image").length,
      text: [...holes.values()].filter((h) => h.source.kind === "text").length,
      boxes: [...holes.values()].flatMap((h) => {
        const b = union(h.rects);
        return b ? [b] : [];
      }),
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
      for (const hole of holes.values()) hole.catcher?.destroy();
      pool.destroy();
      holes.clear();
      if (highlight && CSS.highlights.get(HOLE_HIGHLIGHT) === highlight) CSS.highlights.delete(HOLE_HIGHLIGHT);
      highlight = null;
      unadopt();
    },
  };
};

export type Holes = ReturnType<typeof createHoles>;
