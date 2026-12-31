// Ink, not the font's box (extension doc, Section 5.5, amended by the architect 2026-12-29;
// owner playtest 12-30). A Range rect is the text's content area: the font's whole ascent
// and descent, empty above capitals and below letters without descenders. At body sizes
// that is 2-3 px; at a 150 px heading it is some 40 px, and Jay stood on air. A run at
// least `minPx` tall is measured once with a canvas, on its own rendered text, and its
// surface moves down to the top of its ink. Errors go upward: a surface may float a pixel,
// never sink into the letters. Nothing here changes the page or reads its HTML.
//
// Safe cases only (the architect's followup triage, ruling 4): a run is trimmed only when its
// rect is the font's own box at its computed size, within 2%. That one comparison catches a
// transform, zoom or scaling with no extra read; anything else keeps its rect. A vertical
// writing mode keeps its rect. Shadows are paint, not matter (neither the rect nor the canvas
// ink holds them). A run is measured on its whole text, so its surface takes its tallest ink,
// erring toward floating. A word's mass is fixed when it is admitted (from the body it had then),
// so a font that arrives later reweighs nothing.

/** A run's font as its element computes it (one computed-style read per element). */
export type InkFont = {
  /** A canvas `font` shorthand: style, weight, size and family (small caps through `smallCaps`). */
  font: string;
  transform: "none" | "uppercase" | "lowercase" | "capitalize";
  smallCaps: boolean;
  /** A vertical writing mode: its rect is kept. */
  vertical?: boolean;
};
/** What a canvas says of a string in a font, px: the font's ascent and descent, and the ink's. */
export type InkMetrics = { fontAscent: number; fontDescent: number; inkAscent: number; inkDescent: number };
/** How a run is measured: the DOM one below, or a test's own. */
export type InkMeasure = {
  fontOf(el: Element): InkFont | null;
  /** The font is loaded (`document.fonts.check`): an unloaded one would be measured in a fallback. */
  ready(font: InkFont, text: string): boolean;
  measure(font: InkFont, text: string): InkMetrics | null;
};
/** How far a run's box moves in at its top and its bottom, px (both ≥ 0). */
export type InkTrim = { top: number; bottom: number };

/** At most this many runs are measured per scan (the architect's cap); past it, rects as before. */
export const MAX_INK_RUNS = 256;
/**
 * The canvas and the layout round differently, and an ink edge is antialiased: each trim stops
 * this far short, px, so the surface sits a pixel above the ink, never in it.
 */
export const INK_SLACK_PX = 1;
/** The rect and the font's own ascent plus descent must agree to this share, or the rect isn't the font's box (ruling 4). */
export const BOX_AGREES = 0.02;

export const applyTransform = (text: string, t: InkFont["transform"]): string =>
  t === "uppercase" ? text.toUpperCase() : t === "lowercase" ? text.toLowerCase() : t === "capitalize" ? text.replace(/(^|\s)(\p{L})/gu, (_, s: string, c: string) => s + c.toUpperCase()) : text;

export type Ink = {
  /**
   * The trim for a run of `text` in `el`, drawn in a box `height` px tall; null when it keeps
   * its rect: under `minPx`, no font or canvas, a font not loaded yet, past the run cap, or no ink.
   */
  trim(el: Element, text: string, height: number): InkTrim | null;
  /** Starts a new scan: the run count, and the fonts read (a resize can change them); measured strings stay cached. */
  reset(): void;
  /** Computed-style reads so far (each counted as a layout read in the scan's work). */
  reads(): number;
};

/** Measured strings, by font and text: shareable between the article's ink and the rest's. */
export type InkCache = Map<string, InkMetrics | null>;

export const createInk = (m: InkMeasure, o: { minPx: number; maxRuns?: number; cache?: InkCache }): Ink => {
  let fonts = new WeakMap<Element, InkFont | null>();
  const measured: InkCache = o.cache ?? new Map();
  const maxRuns = o.maxRuns ?? MAX_INK_RUNS;
  let runs = 0;
  let reads = 0;
  return {
    trim(el, text, height) {
      if (!(height >= o.minPx)) return null;
      let font = fonts.get(el);
      if (font === undefined) {
        reads++;
        font = m.fontOf(el);
        fonts.set(el, font);
      }
      if (!font || font.vertical) return null;
      const shown = applyTransform(text, font.transform);
      if (shown.trim() === "") return null;
      const key = `${font.smallCaps ? "sc " : ""}${font.font}\u0000${shown}`;
      let metrics = measured.get(key);
      if (metrics === undefined) {
        if (runs >= maxRuns) return null;
        if (!m.ready(font, shown)) return null; // not cached: measured once the font is in
        runs++;
        metrics = m.measure(font, shown);
        measured.set(key, metrics);
      }
      if (!metrics || !(metrics.inkAscent > 0)) return null;
      const box = metrics.fontAscent + metrics.fontDescent;
      if (!(Math.abs(box - height) <= BOX_AGREES * box)) return null;
      return {
        top: Math.max(0, Math.floor(metrics.fontAscent - metrics.inkAscent - INK_SLACK_PX)),
        bottom: Math.max(0, Math.floor(metrics.fontDescent - Math.max(0, metrics.inkDescent) - INK_SLACK_PX)),
      };
    },
    reset() {
      runs = 0;
      fonts = new WeakMap();
    },
    reads: () => reads,
  };
};

type Ctx = { font: string; fontVariantCaps?: string; measureText(t: string): { actualBoundingBoxAscent: number; actualBoundingBoxDescent: number; fontBoundingBoxAscent?: number; fontBoundingBoxDescent?: number } };

/**
 * The page's own measure: the element's computed font, `document.fonts.check`, and an
 * OffscreenCanvas of our own (never drawn, never in the page). Null without OffscreenCanvas.
 */
export const domInk = (win: Window): InkMeasure | null => {
  const Off = (win as unknown as { OffscreenCanvas?: new (w: number, h: number) => { getContext(id: "2d"): Ctx | null } }).OffscreenCanvas;
  if (typeof Off !== "function") return null;
  let ctx: Ctx | null | undefined;
  const context = () => (ctx === undefined ? (ctx = new Off(1, 1).getContext("2d")) : ctx);
  const fonts = (win.document as Document & { fonts?: { check(font: string, text?: string): boolean } }).fonts;
  return {
    fontOf(el) {
      const s = win.getComputedStyle(el);
      if (!s.fontSize || !s.fontFamily) return null;
      const t = s.textTransform;
      return {
        font: `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`,
        transform: t === "uppercase" || t === "lowercase" || t === "capitalize" ? t : "none",
        smallCaps: s.fontVariantCaps === "small-caps" || s.fontVariantCaps === "all-small-caps",
        ...(s.writingMode && s.writingMode !== "horizontal-tb" ? { vertical: true } : {}),
      };
    },
    ready(font, text) {
      try {
        return fonts ? fonts.check(font.font, text) : true;
      } catch {
        return false;
      }
    },
    measure(font, text) {
      const c = context();
      if (!c) return null;
      c.font = font.font;
      if ("fontVariantCaps" in c) c.fontVariantCaps = font.smallCaps ? "small-caps" : "normal";
      const t = c.measureText(text);
      if (t.fontBoundingBoxAscent === undefined || t.fontBoundingBoxDescent === undefined) return null;
      return { fontAscent: t.fontBoundingBoxAscent, fontDescent: t.fontBoundingBoxDescent, inkAscent: t.actualBoundingBoxAscent, inkDescent: t.actualBoundingBoxDescent };
    },
  };
};
