// Targets in reach (extension doc, Section 5.11; ADR-021, decision 3): what the
// affordance hints mark and Tab cycles through. The level already knows where the
// page's text lies, so the search starts from the blocks of the platforms near the
// wizard (the caller asks the level's grid) and takes their blocks' elements, the targets inside them (links, images, code) and
// the ones around them (a table, a list, a quote). No elementFromPoint: our layers
// are click-through, and the reading knows the page (decision 2).
//
// It reads boxes, so it runs in the task after the frame, never inside the frame (ADR-019).
import type { PageBox as Box, Reading } from "./anchors.js";
import type { Classifier, ElementProfile } from "./classifier.js";

export type Target = { el: Element; profile: ElementProfile; box: Box; distance: number };

export type TargetQuery = {
  reading: Reading;
  classifier: Classifier;
  root: Element;
  /** The blocks to search: those of the level's platforms near the wizard. */
  blockIds: Iterable<number>;
  /**
   * The level has solids near the wizard (images, tables, code blocks): they have no
   * block of their own, so the article's solid elements are checked too.
   */
  solidsNear: boolean;
  /** The wizard's box, document px. */
  wizard: Box;
  reachPx: number;
  kinds: readonly string[];
  /** Kinds ranked as if `px` nearer, and first at a tie (ADR-024, decision 6: images are easy to grab). */
  prefer?: { kinds: readonly string[]; px: number };
  max: number;
};

/** Elements inside a block that can be targets of their own. */
const INNER = "a, img, svg, code, pre, sup, math, button, input, select, audio, video, hr";

/** Elements the scan measures as solids. */
const SOLIDS = "img, table, pre";
const solidLists = new WeakMap<Reading, Element[]>();
/** The article's solid elements, listed once per reading (a content change makes a new one). */
const solidsOf = (reading: Reading, root: Element): Element[] => {
  let list = solidLists.get(reading);
  if (!list) {
    list = [...root.querySelectorAll(SOLIDS)];
    solidLists.set(reading, list);
  }
  return list;
};

/** The gap between two boxes, 0 when they overlap. */
export const gap = (a: Box, b: Box): number => {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.hypot(dx, dy);
};

export const targetsInReach = (q: TargetQuery): Target[] => {
  const doc = q.reading.doc;
  const sx = doc.defaultView?.scrollX ?? 0;
  const sy = doc.defaultView?.scrollY ?? 0;
  const kinds = new Set(q.kinds);
  const candidates = new Set<Element>();
  const consider = (el: Element) => {
    if (!candidates.has(el) && kinds.has(q.classifier.profileOf(el).kind)) candidates.add(el);
  };
  for (const id of new Set(q.blockIds)) {
    const el = q.reading.blocks[id]?.el as Element | undefined;
    if (!el || !q.root.contains(el)) continue;
    for (let up: Element | null = el; up && up !== q.root; up = up.parentElement) consider(up);
    for (const inner of el.querySelectorAll(INNER)) consider(inner);
  }
  if (q.solidsNear) for (const el of solidsOf(q.reading, q.root)) consider(el);

  const found: Target[] = [];
  for (const el of candidates) {
    const profile = q.classifier.profileOf(el);
    // An inline element can wrap: the line box nearest the wizard counts.
    const rects = profile.geometry === "inline" ? [...el.getClientRects()] : [el.getBoundingClientRect()];
    let best: Target | null = null;
    for (const r of rects) {
      if (!(r.width > 0 && r.height > 0)) continue;
      const box = { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
      const distance = gap(box, q.wizard);
      if (distance <= q.reachPx && (!best || distance < best.distance)) best = { el, profile, box, distance };
    }
    if (best) found.push(best);
  }
  // Nearest first; at the same distance (overlapping the wizard), the smaller box: the
  // link before the paragraph holding it, the paragraph before its table.
  // Preferred kinds (images) count as `prefer.px` nearer and go first at a tie.
  const preferred = new Set(q.prefer?.kinds ?? []);
  const shift = q.prefer?.px ?? 0;
  const rank = (t: Target) => (preferred.has(t.profile.kind) ? Math.max(0, t.distance - shift) : t.distance);
  const first = (t: Target) => (preferred.has(t.profile.kind) ? 0 : 1);
  found.sort((a, b) => rank(a) - rank(b) || first(a) - first(b) || a.box.w * a.box.h - b.box.w * b.box.h);
  return found.slice(0, q.max);
};
