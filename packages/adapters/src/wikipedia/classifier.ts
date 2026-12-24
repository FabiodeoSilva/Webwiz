// The element classifier (extension doc, Section 5.4.1; ADR-010), minimal form for
// slice 3: profiles from content's declarative rules, on contact and cached, and
// what a grab at a point would lift. The MVP lifts headings, images, links and
// paragraph text; how much of the text depends on the character's grab granularity
// (ADR-023, decision 5): a grapheme, the word under the point, or the whole element
// (paragraph text never more than a word). Images are lifted whole.
//
// Only what the reading holds can be lifted: a grab needs a source anchor to heal
// to and to save (ADR-008), so text normalization skips (citation markers, edit
// links, navigation boxes) is never liftable.
import { blockRef, type Anchor } from "@webwiz/protocol";
import type { Ability, ClassifierRule, GrabGranularity, Material, ProfileGeometry } from "@webwiz/sim";
import { anchorAt, anchorFrom, blocksHolding, boxOf, holdsReadingText, elementOf, textBreaks, type BlockExtents, type PageBox, type PagePoint, type Reading } from "./anchors.js";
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
  /**
   * The characters lifted, in their block's normalized text, when less than the whole
   * element is lifted (a word or a grapheme; `textPieces` finds them on the page).
   */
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
const textInReading = (reading: Reading, el: Element): boolean => holdsReadingText(reading, el);

/**
 * An image's source: a box anchor on the smallest block holding it (its figure), or
 * null when no block does (a multi-image template isn't a block in normalization v1).
 */
const imageAnchor = (reading: Reading, img: Element, cx: number, cy: number): Anchor | null => {
  // The blocks holding it, in reading order (at the same area, the first wins).
  let best: { block: Reading["blocks"][number]; rect: DOMRect; area: number } | undefined;
  for (const block of blocksHolding(reading, img).sort((a, b) => a.index - b.index)) {
    const rect = (block.el as Element).getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area > 0 && (!best || area < best.area)) best = { block, rect, area };
  }
  if (!best) return null;
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  return { kind: "box", block: blockRef(best.block), u: unit((cx - best.rect.left) / best.rect.width), v: unit((cy - best.rect.top) / best.rect.height) };
};

const visibleText = (el: Element): string => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** Word segmenters by language tag; "" is the browser's default (an unknown or malformed tag). */
const segmenters = new Map<string, Intl.Segmenter>();
const wordSegmenter = (lang: string): Intl.Segmenter => {
  let found = segmenters.get(lang);
  if (found) return found;
  try {
    found = new Intl.Segmenter(lang || undefined, { granularity: "word" });
  } catch {
    found = wordSegmenter(""); // a tag Intl can't read (RangeError): the default rules
  }
  segmenters.set(lang, found);
  return found;
};

/** The language of an element's text: its nearest `lang`, which ends at `<html lang>` (ADR-024, decision 7). */
export const langOf = (el: Element): string => el.closest("[lang]")?.getAttribute("lang")?.trim() ?? "";

/**
 * The word of a block's normalized text around `offset`: [start, end), or null on a
 * space or punctuation. Words are found in the text's language (`lang`, a BCP 47
 * tag): Chinese and Japanese have no spaces between words.
 */
export const wordAround = (text: string, offset: number, lang = "en"): { start: number; end: number } | null => {
  for (const seg of wordSegmenter(lang).segment(text)) {
    if (offset < seg.index || offset >= seg.index + seg.segment.length) continue;
    return seg.isWordLike ? { start: seg.index, end: seg.index + seg.segment.length } : null;
  }
  return null;
};

/** How much of an element's text a grab lifts: the rule's `lift` caps the character's granularity. */
const textUnit = (profile: ElementProfile, grab: GrabGranularity): GrabGranularity =>
  profile.lift === "word" && grab === "element" ? "word" : grab;

/**
 * The grapheme or word under a text anchor, kept to the element's own text (a word
 * running out of a link stops at the link's end): its characters in the block's
 * normalized text, its box on the line under the point, and its text. Null when the
 * point isn't on a word (a space, punctuation) or the text isn't the element's.
 */
const textPart = (reading: Reading, el: Element, anchor: Anchor, unit: "character" | "word"): { start: number; end: number; box: PageBox; text: string } | null => {
  if (anchor.kind !== "text") return null;
  const found = reading.table.resolve(anchor.block);
  const block = found.index === null ? undefined : reading.blocks[found.index];
  if (!block) return null;
  const word = wordAround(block.text, anchor.offset, langOf(el));
  if (!word) return null;
  const starts = graphemeStarts(block.text, textBreaks(block));
  const own = (g: number) => {
    const at = elementOf(reading, { ...anchor, offset: g });
    return at !== null && el.contains(at);
  };
  // The graphemes of the word, each [start, end), kept to a run around the point inside the element.
  const graphemes: [number, number][] = [];
  for (let i = 0; i < starts.length; i++) {
    const g = starts[i]!;
    const end = Math.min(starts[i + 1] ?? block.text.length, word.end);
    if (g >= word.start && g < word.end) graphemes.push([g, end]);
  }
  const at = graphemes.findIndex(([g, end]) => anchor.offset >= g && anchor.offset < end);
  if (at < 0 || !own(graphemes[at]![0])) return null;
  let lo = at;
  let hi = at;
  if (unit === "word") {
    while (lo > 0 && own(graphemes[lo - 1]![0])) lo--;
    while (hi < graphemes.length - 1 && own(graphemes[hi + 1]![0])) hi++;
  }
  // The box: its graphemes on the line under the point.
  const line = boxOf(reading, anchor);
  if (!line) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = lo; i <= hi; i++) {
    const b = boxOf(reading, { ...anchor, offset: graphemes[i]![0] });
    if (!b || b.w <= 0 || b.y + b.h < line.y || b.y > line.y + line.h) continue;
    x0 = Math.min(x0, b.x);
    x1 = Math.max(x1, b.x + b.w);
    y0 = Math.min(y0, b.y);
    y1 = Math.max(y1, b.y + b.h);
  }
  if (!(x1 > x0)) return null;
  const start = graphemes[lo]![0];
  const end = graphemes[hi]![1];
  return { start, end, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, text: block.text.slice(start, end) };
};

/**
 * The page's topmost element at a viewport point. Our layers are hosts on <html>
 * (ADR-007); the reach ring takes pointer events (ADR-024, decision 1), so the hit
 * test looks past any element hung on <html> other than <body>.
 */
export const pageElementAt = (doc: Document, x: number, y: number): Element | null =>
  doc.elementsFromPoint(x, y).find((el) => el.parentElement !== doc.documentElement || el === doc.body) ?? null;

/**
 * What a grab at a document point would lift, or null: the innermost element under
 * the point with the liftable ability, inside the article and the reading.
 */
export const liftableAt = (reading: Reading, classifier: Classifier, root: Element, point: PagePoint, grab: GrabGranularity): GrabTarget | null => {
  const s = scrollOf(reading.doc);
  const hit = pageElementAt(reading.doc, point.x - s.x, point.y - s.y);
  return hit ? liftableFrom(reading, classifier, root, hit, point, grab, null) : null;
};

/**
 * liftableAt for the outline preview only (ruling 4 on #203): the same target, its
 * anchor found from the hit element's block first (anchorFrom, with the reading's
 * `extents`). Nothing it returns is saved or sent; a grab goes through liftableAt.
 */
export const previewAt = (reading: Reading, classifier: Classifier, root: Element, point: PagePoint, grab: GrabGranularity, extents: BlockExtents): GrabTarget | null => {
  const s = scrollOf(reading.doc);
  const hit = pageElementAt(reading.doc, point.x - s.x, point.y - s.y);
  return hit ? liftableFrom(reading, classifier, root, hit, point, grab, extents) : null;
};

/**
 * What a grab of a saved anchor's spot would lift, wherever it is on the page (on
 * screen or not), or null when the anchor is lost: the target a carried item left
 * from, found again when it comes back to its page (M1 PR H). The caller checks it's
 * still the same thing (kind and text).
 */
export const liftableAtAnchor = (reading: Reading, classifier: Classifier, root: Element, anchor: Anchor, grab: GrabGranularity): GrabTarget | null => {
  const box = boxOf(reading, anchor);
  let hit = elementOf(reading, anchor);
  if (!box || !hit) return null;
  const point = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  if (anchor.kind === "box") {
    // The block's own element; an image in it is under the spot.
    const s = scrollOf(reading.doc);
    const img = [...hit.querySelectorAll("img")].find((el) => holds(el.getBoundingClientRect(), point.x - s.x, point.y - s.y));
    if (img) hit = img;
  }
  return liftableFrom(reading, classifier, root, hit, point, grab, null);
};

/** `extents`: the preview's anchor lookup (anchorFrom); null for anchorAt's full search. */
const liftableFrom = (reading: Reading, classifier: Classifier, root: Element, hit: Element, point: PagePoint, grab: GrabGranularity, extents: BlockExtents | null): GrabTarget | null => {
  const doc = reading.doc;
  const s = scrollOf(doc);
  const cx = point.x - s.x;
  const cy = point.y - s.y;
  if (!root.contains(hit)) return null;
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
  const anchor = extents ? anchorFrom(reading, point, hit, extents) : anchorAt(reading, point);
  if (!anchor) return null;

  const unit = textUnit(profile, grab);
  if (unit !== "element") {
    const part = textPart(reading, el, anchor, unit);
    if (!part) return null;
    const kind: GrabKind = profile.lift === "word" ? "word" : (profile.kind as GrabKind);
    return { kind, el, box: part.box, anchor, text: part.text, word: { start: part.start, end: part.end } };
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
