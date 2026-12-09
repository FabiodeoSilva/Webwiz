// The element classifier (extension doc, Section 5.4.1; ADR-010), minimal form for
// slice 3: profiles from content's declarative rules, on contact and cached, and
// what a grab at a point would lift. The MVP lifts headings, images, links and
// single words of paragraph text.
//
// Only what the reading holds can be lifted: a grab needs a source anchor to heal
// to and to save (ADR-008), so text normalization skips (citation markers, edit
// links, navigation boxes) is never liftable.
import { blockRef, type Anchor } from "@webwiz/protocol";
import type { Ability, ClassifierRule, Material, ProfileGeometry } from "@webwiz/sim";
import { anchorAt, boxOf, textBreaks, type PageBox, type PagePoint, type Reading } from "./anchors.js";
import { graphemeStarts } from "./grapheme.js";

export type ElementProfile = {
  kind: string;
  material: Material;
  geometry: ProfileGeometry;
  abilities: readonly Ability[];
  lift?: "element" | "word";
  inspectKey: string;
};

/** Anything no rule matches: a crate, solid if it has a box; not liftable before M3. */
const UNKNOWN: ElementProfile = { kind: "unknown", material: "crate", geometry: "solid", abilities: [], inspectKey: "unknown" };

export type GrabKind = "heading" | "image" | "link" | "word";
export type GrabTarget = {
  kind: GrabKind;
  /** The element lifted, or, for a word, the element holding its text. */
  el: Element;
  /** Where it is now, document px. */
  box: PageBox;
  /** Where it came from (ADR-008): the character or spot under the point. */
  anchor: Anchor;
  /** Its text as the page shows it (headings, links, words); null for images. */
  text: string | null;
  /** A word's characters in its block's normalized text (`textRanges` finds them on the page). */
  word?: { start: number; end: number };
};

export const createClassifier = (rules: readonly ClassifierRule[]) => {
  // Per tag, the rules that could match it, in rule order: those naming the tag and
  // those naming no tag. Elements of a tag no rule names try only the tagless rules.
  const anyTag = rules.filter((r) => !r.tags);
  const byTag = new Map<string, ClassifierRule[]>();
  for (const rule of rules) for (const tag of rule.tags ?? []) byTag.set(tag, rules.filter((r) => !r.tags || r.tags.includes(tag)));
  const profiles = new Map<ClassifierRule, ElementProfile>();
  for (const rule of rules) {
    const { tags: _t, classes: _c, roles: _r, ...profile } = rule;
    profiles.set(rule, profile);
  }
  const matches = (rule: ClassifierRule, el: Element): boolean => {
    if (rule.classes && !rule.classes.some((c) => el.classList.contains(c))) return false;
    if (rule.roles) {
      const role = el.getAttribute("role");
      if (!role || !rule.roles.includes(role)) return false;
    }
    return true;
  };
  const cache = new WeakMap<Element, ElementProfile>();
  /** The element's profile, classified the first time it's asked for, then cached. */
  const profileOf = (el: Element): ElementProfile => {
    let p = cache.get(el);
    if (!p) {
      const rule = (byTag.get(el.localName) ?? anyTag).find((r) => matches(r, el));
      p = rule ? profiles.get(rule)! : UNKNOWN;
      cache.set(el, p);
    }
    return p;
  };
  return { profileOf };
};
export type Classifier = ReturnType<typeof createClassifier>;

const scrollOf = (doc: Document) => ({ x: doc.defaultView?.scrollX ?? 0, y: doc.defaultView?.scrollY ?? 0 });
const toPage = (doc: Document, r: DOMRect): PageBox => {
  const s = scrollOf(doc);
  return { x: r.left + s.x, y: r.top + s.y, w: r.width, h: r.height };
};
const holds = (r: DOMRect, x: number, y: number) => x >= r.left - 0.5 && x <= r.right + 0.5 && y >= r.top - 0.5 && y <= r.bottom + 0.5;

/** Is the element's text part of the reading? */
const textInReading = (reading: Reading, el: Element): boolean => reading.blocks.some((b) => b.spans?.some((s) => el.contains(s.node)));

/**
 * An image's source: a box anchor on the smallest block holding it (its figure), or
 * null when no block does (a multi-image template isn't a block in normalization v1).
 */
const imageAnchor = (reading: Reading, img: Element, cx: number, cy: number): Anchor | null => {
  let best: { block: Reading["blocks"][number]; rect: DOMRect; area: number } | undefined;
  for (const block of reading.blocks) {
    const el = block.el as Element | undefined;
    if (!el?.contains(img)) continue;
    const rect = el.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area > 0 && (!best || area < best.area)) best = { block, rect, area };
  }
  if (!best) return null;
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  return { kind: "box", block: blockRef(best.block), u: unit((cx - best.rect.left) / best.rect.width), v: unit((cy - best.rect.top) / best.rect.height) };
};

const visibleText = (el: Element): string => (el.textContent ?? "").replace(/\s+/g, " ").trim();

let segmenter: Intl.Segmenter | undefined;

/** The word of a block's normalized text around `offset`: [start, end), or null on a space or punctuation. */
export const wordAround = (text: string, offset: number): { start: number; end: number } | null => {
  segmenter ??= new Intl.Segmenter("en", { granularity: "word" });
  for (const seg of segmenter.segment(text)) {
    if (offset < seg.index || offset >= seg.index + seg.segment.length) continue;
    return seg.isWordLike ? { start: seg.index, end: seg.index + seg.segment.length } : null;
  }
  return null;
};

/**
 * What a grab at a document point would lift, or null: the innermost element under
 * the point with the liftable ability, inside the article and the reading.
 */
export const liftableAt = (reading: Reading, classifier: Classifier, root: Element, point: PagePoint): GrabTarget | null => {
  const doc = reading.doc;
  const s = scrollOf(doc);
  const cx = point.x - s.x;
  const cy = point.y - s.y;
  const hit = doc.elementFromPoint(cx, cy); // our layers take no pointer events, so this is the page
  if (!hit || !root.contains(hit)) return null;
  let el: Element | null = hit;
  let profile: ElementProfile | undefined;
  for (; el && el !== root.parentElement; el = el.parentElement) {
    const p = classifier.profileOf(el);
    if (p.abilities.includes("liftable")) {
      profile = p;
      break;
    }
  }
  if (!el || !profile) return null;

  if (profile.kind === "image") {
    const r = el.getBoundingClientRect();
    const anchor = imageAnchor(reading, el, cx, cy);
    return anchor && r.width > 0 && r.height > 0 ? { kind: "image", el, box: toPage(doc, r), anchor, text: null } : null;
  }
  const anchor = anchorAt(reading, point);
  if (!anchor) return null;

  if (profile.lift === "word") {
    if (anchor.kind !== "text") return null;
    const found = reading.table.resolve(anchor.block);
    const block = found.index === null ? undefined : reading.blocks[found.index];
    if (!block) return null;
    const word = wordAround(block.text, anchor.offset);
    if (!word) return null;
    // The word's box: its graphemes on the line under the point.
    const line = boxOf(reading, anchor);
    if (!line) return null;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const g of graphemeStarts(block.text, textBreaks(block))) {
      if (g < word.start || g >= word.end) continue;
      const b = boxOf(reading, { ...anchor, offset: g });
      if (!b || b.w <= 0 || b.y + b.h < line.y || b.y > line.y + line.h) continue;
      x0 = Math.min(x0, b.x);
      x1 = Math.max(x1, b.x + b.w);
      y0 = Math.min(y0, b.y);
      y1 = Math.max(y1, b.y + b.h);
    }
    if (!(x1 > x0)) return null;
    return { kind: "word", el, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, anchor, text: block.text.slice(word.start, word.end), word };
  }

  const kind = profile.kind as GrabKind;
  if (!textInReading(reading, el)) return null;
  // Text: the line box under the point (a link can wrap), else the whole text's box.
  const range = doc.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  const r = rects.find((rect) => holds(rect, cx, cy)) ?? range.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return null;
  return { kind, el, box: toPage(doc, r), anchor, text: visibleText(el) };
};
