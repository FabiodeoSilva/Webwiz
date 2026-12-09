// Which element a hit landed on (ADR-021, decision 2; plan E). The contact point goes
// through the reading's caret mapping (`anchorAt`, which maps the caret it finds the
// way `anchorOfCaret` does) to a text position, and from there to the innermost
// element holding it; a solid's hit uses the element the scan made the solid from
// (an image, a bordered box). No elementFromPoint.
//
// Plain inline wrappers (classified "text": a span, b, i) give way to the element
// around them, so a heading's headline span reacts as the heading. Links, code,
// citations and formulas keep their own reaction. A drawn wrapper that means nothing
// (classified "container", a div) around a single element reacts as that element
// (edit links and hidden markup beside it don't count):
// MediaWiki's `div.mw-heading` draws the rule under its `h2`, and a hit on the rule
// reacts as the heading.
//
// It reads layout, so it runs in the task after the frame, never inside it (ADR-019).
import { anchorAt, elementOf, type PageBox, type Reading } from "./anchors.js";
import type { Classifier } from "./classifier.js";
import { SOLID_SELECTOR } from "./layout.js";

/** A wrapper's parts that don't count when looking for the one element it draws around (an edit link beside a heading). */
const IGNORED = new Set(["interface", "hidden"]);

/** How far below a platform's line the caret is looked for, px: inside the text the line tops. */
const BELOW_LINE_PX = 2;

export type HitQuery = {
  reading: Reading;
  classifier: Classifier;
  root: Element;
  /** Where it touched, document px. */
  x: number;
  y: number;
  /** A platform's block, or a solid's box (document px) and the element the scan made it from, when known. */
  on: { platform: number } | { solid: PageBox; owner?: Element | null };
};

const solidLists = new WeakMap<Reading, Element[]>();
/** The tag-based geometry's solid elements (outermost), listed once per reading: the fallback when a solid's element isn't known. */
const solidsOf = (reading: Reading, root: Element): Element[] => {
  let list = solidLists.get(reading);
  if (!list) {
    list = [...root.querySelectorAll(SOLID_SELECTOR)].filter((el) => !el.parentElement?.closest(SOLID_SELECTOR));
    solidLists.set(reading, list);
  }
  return list;
};

/** The solid element whose box is the solid's: the one that overlaps it most. */
const solidElement = (reading: Reading, root: Element, box: PageBox): Element | null => {
  const sx = reading.doc.defaultView?.scrollX ?? 0;
  const sy = reading.doc.defaultView?.scrollY ?? 0;
  let best: { el: Element; overlap: number } | null = null;
  for (const el of solidsOf(reading, root)) {
    const r = el.getBoundingClientRect();
    const w = Math.min(box.x + box.w, r.right + sx) - Math.max(box.x, r.left + sx);
    const h = Math.min(box.y + box.h, r.bottom + sy) - Math.max(box.y, r.top + sy);
    const overlap = w > 0 && h > 0 ? w * h : 0;
    if (overlap > 0 && (!best || overlap > best.overlap)) best = { el, overlap };
  }
  return best?.el ?? null;
};

/** The element a hit landed on, or null when the page has nothing there now. */
export const elementHit = (q: HitQuery): Element | null => {
  let el: Element | null;
  if ("solid" in q.on) {
    el = q.on.owner ?? solidElement(q.reading, q.root, q.on.solid);
    while (el && q.classifier.profileOf(el).kind === "container") {
      const inner = [...el.children].filter((c) => !IGNORED.has(q.classifier.profileOf(c).kind));
      if (inner.length !== 1) break;
      el = inner[0]!;
    }
  } else {
    const anchor = anchorAt(q.reading, { x: q.x, y: q.y + BELOW_LINE_PX });
    el = anchor ? elementOf(q.reading, anchor) : null;
    el ??= (q.reading.blocks[q.on.platform]?.el as Element | undefined) ?? null;
  }
  while (el && el !== q.root && el.parentElement && el.parentElement !== q.root && q.classifier.profileOf(el).kind === "text") el = el.parentElement;
  return el && q.root.contains(el) && el !== q.root ? el : null;
};
