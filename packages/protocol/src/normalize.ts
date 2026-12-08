// Normalization (ADR-001: "the normalization rules are the protocol").
// The rules are written out in the ADR doc, ADR-001, "Normalization draft".
// Any change to this file's output needs a NORM_VERSION bump and regenerated
// golden files (CLAUDE.md rule 9).
//
// Input is a DOM-free tree: the adapter builds it from the live page, and tests
// (or a server later) build it from HTML. Only markup is used: never computed
// visibility or layout.

import { hash53 } from "./hash.js";
import { QUOTE_MAX_UTF16_UNITS } from "./limits.js";
import type { BlockRef } from "./types.js";

/**
 * Normalization v1 is version 5, frozen for English on 2026-12-08 (ADR-001, the
 * freeze note): any change to the output is now a new version, an ADR-001
 * amendment and a migration of stored anchors. The draft versions: 1: infobox captions become caption blocks; infobox
 * labels never emit blocks of their own. 2: fp and sec use the fmix64 finalizer. 3: from spike S5's
 * page pairs, where the HTML engines differed: a note's links back to its citations,
 * bare links' numbers and maintenance tags are dropped; a quote's paragraphs are its
 * text; figures are keyed by the stored file their image shows. 4: from spike S11's
 * captures by skin: the table of contents and content marked `nomobile` are dropped.
 * 5: each `math` element is one U+FFFC, OBJECT REPLACEMENT CHARACTER (week 4 rulings, 4).
 */
export const NORM_VERSION = 5;

/** A formula's one character: offsets inside a formula aren't addressable (ADR-001, "Formulas"). */
export const FORMULA_CHAR = "\uFFFC";

/**
 * A node of the article content tree. `R` is an opaque reference the caller
 * attaches to elements (the adapter uses the DOM element); it's passed through.
 */
export type NormNode<R = unknown> =
  | { type: "text"; text: string; ref?: R }
  | {
      type: "element";
      tag: string; // lowercase
      classes: readonly string[];
      attrs: Readonly<Record<string, string>>;
      children: readonly NormNode<R>[];
      ref?: R;
    };

type NormElement<R> = Extract<NormNode<R>, { type: "element" }>;
type NormText<R> = Extract<NormNode<R>, { type: "text" }>;

export type BlockKind =
  | "p"
  | "heading"
  | "li"
  | "caption"
  | "cell"
  | "quote"
  | "figure"
  | "infobox-row";

export type NormBlock<R = unknown> = {
  /** Position in source order (the extension doc's `localId`). */
  index: number;
  kind: BlockKind;
  /** Normalized text. Offsets into it count UTF-16 code units. */
  text: string;
  /** Texts of the enclosing headings, outermost first; a heading is in its own section. */
  sectionPath: readonly string[];
  /** Position within the section; the section's heading is 0. */
  ord: number;
  /** Which copy of identical text this is, counted across the whole article. */
  occ: number;
  key?: string;
  el?: R;
  /**
   * With `normalize(root, { spans: true })`: the text nodes this block's text came
   * from, in order. Absent when NFC would change the block's text (an exact map
   * isn't possible then).
   */
  spans?: TextSpan<R>[];
};

/**
 * One text node's place in its block's normalized text: `norm[k]` is the
 * normalized offset of the node's offset k (k = 0 … length). Whitespace that
 * collapses or trims away maps to where it went. A formula's span has `formula`
 * set: its node is the `math` element, standing for one U+FFFC (norm has two entries).
 */
export type TextSpan<R = unknown> = { node: R; norm: Uint32Array; formula?: true };

export type NormalizeOptions = { spans?: boolean };

type Part<R> = { text: string; node?: R; formula?: true };
/** One shared part for the spaces around spacing elements (never mutated): the scan allocates less. */
const SPACE: Part<never> = Object.freeze({ text: " " });

// Subtrees dropped with all their content.
const SKIP_TAGS = new Set([
  "script",
  "style",
  "link",
  "meta",
  "noscript",
  "template",
]);
const SKIP_CLASSES = new Set([
  "reference", // citation markers like [12]
  "mw-cite-backlink", // a note's links back to its citations: "^ a b" in one engine, "↑ 1 2" in the other
  "autonumber", // a bare link's number: "[1]" as text in one engine, drawn by CSS in the other
  "Inline-Template", // maintenance tags like [citation needed]; one engine keeps a line break before them
  "mw-editsection", // "[edit]" links
  "navbox",
  "vertical-navbox",
  "ambox", // maintenance boxes
  "metadata",
  "mw-collapsed", // collapsed by default
  "collapsed",
  "nomobile", // marked by the encyclopedia as not for the mobile skin, which removes it (sidebars, timelines)
  "toc", // the table of contents: inside the article on legacy Vector, in the sidebar on Vector 2022, absent on mobile
]);

const HEADING_LEVEL: Readonly<Record<string, number>> = {
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
};

const BLOCK_TAGS: Readonly<Record<string, BlockKind>> = {
  p: "p",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  li: "li",
  figcaption: "caption",
  caption: "caption",
  td: "cell",
  th: "cell",
  blockquote: "quote",
  figure: "figure",
};

// Inline elements join their text directly; every other element is separated
// from its neighbours by a space, so engines that space tags differently agree.
const INLINE_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "i",
  "img",
  "ins",
  "kbd",
  "mark",
  "q",
  "rp",
  "rt",
  "ruby",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
  "wbr",
]);

const isSkipped = <R>(el: NormElement<R>): boolean =>
  SKIP_TAGS.has(el.tag) || el.classes.some((c) => SKIP_CLASSES.has(c));

/** NFC, then every run of whitespace (ECMAScript \s, which includes no-break spaces) becomes one space; trimmed. */
const cleanText = (raw: string): string =>
  (isNfc(raw) ? raw : raw.normalize("NFC")).replace(/\s+/gu, " ").trim();

/** First 24 UTF-16 code units, never ending on half a surrogate pair. */
export const quoteOf = (text: string): string => {
  let quote = text.slice(0, QUOTE_MAX_UTF16_UNITS);
  const last = quote.charCodeAt(quote.length - 1);
  if (
    quote.length === QUOTE_MAX_UTF16_UNITS &&
    last >= 0xd800 &&
    last <= 0xdbff
  )
    quote = quote.slice(0, -1);
  return quote;
};

/** The stored file's name in an image URL: the path segment after the two hash directories (".../e/e9/Name.jpg/250px-Name.jpg"). */
const STORED_FILE = /\/[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/;

const decoded = (raw: string): string => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw; // keep the raw name if the percent-encoding is malformed
  }
};

/**
 * A figure's key is its file's name. The image's own URL names the stored file in
 * both engines; the link doesn't: one engine links the stored file, the other the
 * name as written, which can be a redirect or differ in case. A lazy image (the
 * mobile skin) has no src until it loads: its placeholder carries the same URL in
 * data-src, so the key is the same before and after. The caption is never read: an
 * icon or a link in it names some other file.
 */
const fileKey = <R>(el: NormElement<R>): string | undefined => {
  const stack: NormNode<R>[] = [...el.children];
  let linked: string | undefined;
  while (stack.length > 0) {
    const node = stack.shift();
    if (!node || node.type !== "element" || node.tag === "figcaption") continue;
    const lazy = node.tag === "img" || node.tag === "span" ? node.attrs["data-src"] : undefined;
    const url = (node.tag === "img" ? node.attrs["src"] : undefined) ?? lazy ?? "";
    const stored = STORED_FILE.exec(url)?.[1];
    if (stored) return `file:${decoded(stored).replace(/_/g, " ")}`;
    const href = node.attrs["href"];
    const at = href?.lastIndexOf("File:") ?? -1;
    if (href && at >= 0 && linked === undefined) {
      linked = `file:${decoded(href.slice(at + "File:".length).split(/[?#]/)[0] ?? "").replace(/_/g, " ")}`;
    }
    stack.unshift(...node.children);
  }
  return linked; // no image (a missing file): the link is all there is
};

type Draft<R> = {
  kind: BlockKind;
  text: string;
  level?: number;
  key?: string;
  el?: R;
  spans?: TextSpan<R>[];
};

/**
 * cleanText, tracking where every raw position lands. Returns null when NFC would
 * change the text: then positions can't be mapped exactly.
 */
/** ECMAScript's \s with the u flag: WhiteSpace and LineTerminator. */
const isSpace = (c: number): boolean =>
  (c >= 0x09 && c <= 0x0d) ||
  c === 0x20 ||
  c === 0xa0 ||
  c === 0x1680 ||
  (c >= 0x2000 && c <= 0x200a) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0x202f ||
  c === 0x205f ||
  c === 0x3000 ||
  c === 0xfeff;

/** True if NFC leaves the text as it is. Below U+0300 nothing composes, so most text needs no copy. */
const isNfc = (raw: string): boolean => {
  for (let i = 0; i < raw.length; i++) if (raw.charCodeAt(i) >= 0x300) return raw.normalize("NFC") === raw;
  return true;
};

/**
 * Maps each text node's UTF-16 offsets to offsets in the block's text (`text`,
 * already cleaned from `raw`): runs of whitespace collapse to one space, then the
 * ends are trimmed. Null when NFC would change the text: offsets can't be mapped
 * one to one then. Works on char codes and builds no strings, since it runs on
 * every block of the article (ruling 4 on the week 2 report: the scan must leave
 * little garbage).
 */
const mapParts = <R>(parts: readonly Part<R>[], raw: string, text: string): TextSpan<R>[] | null => {
  if (!isNfc(raw)) return null;
  // Output position of each raw position after collapsing, before trimming.
  const map = new Uint32Array(raw.length + 1);
  let outLength = 0;
  let inSpace = false;
  let leadSpace = false;
  for (let i = 0; i < raw.length; i++) {
    if (isSpace(raw.charCodeAt(i))) {
      if (!inSpace) {
        if (outLength === 0) leadSpace = true;
        outLength++;
      }
      inSpace = true;
      map[i] = outLength - 1;
    } else {
      map[i] = outLength;
      outLength++;
      inSpace = false;
    }
  }
  map[raw.length] = outLength;
  const lead = leadSpace ? 1 : 0;
  const trail = inSpace && outLength > lead ? 1 : 0;
  if (outLength - lead - trail !== text.length) return null; // never expected: the two cleanings disagree
  const spans: TextSpan<R>[] = [];
  let at = 0;
  for (const part of parts) {
    if (part.node !== undefined) {
      const norm = new Uint32Array(part.text.length + 1);
      for (let k = 0; k <= part.text.length; k++) norm[k] = Math.min(text.length, Math.max(0, (map[at + k] as number) - lead));
      spans.push(part.formula ? { node: part.node, norm, formula: true } : { node: part.node, norm });
    }
    at += part.text.length;
  }
  return spans;
};

export type Normalizer<R> = {
  /**
   * Works until done, pausing after each block for which `shouldPause()` says so.
   * Returns true once every block is out. The caller owns the clock: protocol has none.
   */
  step(shouldPause: () => boolean): boolean;
  readonly done: boolean;
  /** Elements walked so far: the scan's measure of its own normalization work (ADR-017, amendment 1). */
  readonly walked: number;
  /** The blocks, once done (throws before). */
  blocks(): NormBlock<R>[];
};

/**
 * Resumable normalization: the same rules and output as normalize(), but it can
 * pause between blocks, so a scan's slices stay within their frame budget
 * (extension doc, Section 5.5). Sections and copies are counted at the end,
 * over every block, as they need the whole article.
 */
export const createNormalizer = <R>(
  root: NormNode<R>,
  options: NormalizeOptions = {},
): Normalizer<R> => {
  const drafts: Draft<R>[] = [];
  // A place to pause every 32 elements, inside blocks too: one paragraph of math or
  // chemistry markup is thousands of elements, too long for one slice.
  let walked = 0;
  const PAUSE_EVERY = 32;

  const isInfobox = (el: NormElement<R>): boolean =>
    el.tag === "table" && el.classes.includes("infobox");

  // Inside an infobox, each row is one block, and so is the table's caption (its title).
  const startsBlock = (el: NormElement<R>, inInfobox: boolean): boolean =>
    inInfobox ? el.tag === "tr" || el.tag === "caption" : el.tag in BLOCK_TAGS;

  const textPart = (node: NormText<R>): Part<R> =>
    node.ref === undefined ? { text: node.text } : { text: node.text, node: node.ref };

  // The walk, in source order, as one loop over a stack of open elements (a
  // generator per node cost more than the walk itself on a long article: the
  // summon → playable budget, Section 9). An open element is either:
  // - outside any block (`into` is null): its text is ignored, its child elements
  //   are walked for blocks;
  // - a block, or an element inside one: its text joins the block's `parts`, minus
  //   skipped subtrees and nested blocks, which are emitted as blocks of their own
  //   (their place reserved before their own nested blocks).
  // Elements that aren't inline add a space before and after their text.
  type Open = {
    node: NormElement<R>;
    /** Whether the children are inside an infobox. */
    childInInfobox: boolean;
    into: Part<R>[] | null;
    next: number;
    spaced: boolean;
    /** Set on a block's own element: finished when it closes. */
    draft?: Draft<R>;
  };
  const stack: Open[] = [];

  /** Opens an element met in the walk; true when it's time to pause. */
  const open = (node: NormElement<R>, inInfobox: boolean, into: Part<R>[] | null): boolean => {
    const pause = ++walked % PAUSE_EVERY === 0;
    if (startsBlock(node, inInfobox)) {
      const kind: BlockKind = inInfobox && node.tag === "tr" ? "infobox-row" : (BLOCK_TAGS[node.tag] as BlockKind);
      const draft: Draft<R> = { kind, text: "" };
      if (node.ref !== undefined) draft.el = node.ref;
      drafts.push(draft);
      stack.push({ node, childInInfobox: inInfobox, into: [], next: 0, spaced: false, draft });
    } else if (into === null) {
      stack.push({ node, childInInfobox: inInfobox || isInfobox(node), into: null, next: 0, spaced: false });
    } else {
      const spaced = !INLINE_TAGS.has(node.tag);
      if (spaced) into.push(SPACE);
      stack.push({ node, childInInfobox: inInfobox || isInfobox(node), into, next: 0, spaced });
    }
    return pause;
  };

  /** A block's element has closed: its text, spans and stable key. */
  const finishBlock = (draft: Draft<R>, node: NormElement<R>, parts: Part<R>[]) => {
    const raw = parts.map((p) => p.text).join("");
    draft.text = cleanText(raw);
    if (options.spans) {
      const spans = mapParts(parts, raw, draft.text);
      if (spans) draft.spans = spans;
    }
    if (draft.kind === "heading") {
      draft.level = HEADING_LEVEL[node.tag];
      if (draft.text) draft.key = `heading:${draft.text}`;
    } else if (draft.kind === "figure") {
      const key = fileKey(node);
      if (key) draft.key = key;
    } else if (draft.kind === "infobox-row") {
      const label = node.children.find(
        (c): c is NormElement<R> => c.type === "element" && c.tag === "th",
      );
      const labelText =
        label && label.classes.includes("infobox-label")
          ? cleanText(plainText(label))
          : "";
      if (labelText) draft.key = `infobox:${labelText}`;
    }
  };

  function* walk(): Generator<void, void, void> {
    if (root.type === "text" || isSkipped(root)) return;
    if (open(root, false, null)) yield;
    while (stack.length > 0) {
      const top = stack[stack.length - 1] as Open;
      const children = top.node.children;
      if (top.next < children.length) {
        const child = children[top.next++] as NormNode<R>;
        if (child.type === "text") {
          top.into?.push(textPart(child));
          continue;
        }
        if (isSkipped(child)) continue;
        // A formula is one character, its tokens and TeX never text (ADR-001, "Formulas").
        if (child.tag === "math") {
          if (top.into !== null) top.into.push(child.ref === undefined ? { text: FORMULA_CHAR } : { text: FORMULA_CHAR, node: child.ref, formula: true });
          continue;
        }
        // A quote's paragraphs are its text: one engine wraps a quote's text in <p>, the other doesn't.
        if (top.draft?.kind === "quote" && child.tag === "p" && top.into !== null) {
          top.into.push(SPACE);
          stack.push({ node: child, childInInfobox: top.childInInfobox, into: top.into, next: 0, spaced: true });
          continue;
        }
        if (open(child, top.childInInfobox, top.into)) yield;
        continue;
      }
      stack.pop();
      if (top.spaced) top.into?.push(SPACE);
      if (top.draft) {
        finishBlock(top.draft, top.node, top.into as Part<R>[]);
        yield; // a block is out: a place to pause
      }
    }
  }

  // All text under a node, with the same spacing and exclusions as block text,
  // but never emitting blocks: for reading a label that's already part of a row.
  const plainText = (node: NormNode<R>): string => {
    if (node.type === "text") return node.text;
    if (isSkipped(node)) return "";
    if (node.tag === "math") return FORMULA_CHAR;
    const inner = node.children.map(plainText).join("");
    return INLINE_TAGS.has(node.tag) ? inner : ` ${inner} `;
  };

  // Sections, positions and copies, over the kept blocks (pausing between them too:
  // on a long article this pass alone outlasts a frame's slice).
  function* finish(): Generator<void, NormBlock<R>[], void> {
    const blocks: NormBlock<R>[] = [];
    const headings: { level: number; text: string }[] = [];
    const copies = new Map<string, number>();
    // A key two blocks share isn't a stable name: an anchor saved on it could
    // resolve to either. It's left off both, and they're found by their text.
    const keyCount = new Map<string, number>();
    for (const draft of drafts) {
      if (draft.key !== undefined && (draft.text || draft.kind === "figure")) {
        keyCount.set(draft.key, (keyCount.get(draft.key) ?? 0) + 1);
      }
    }
    let ord = 0;
    for (const draft of drafts) {
      if (!draft.text && draft.kind !== "figure") continue; // empty blocks carry nothing to anchor
      if (draft.kind === "heading" && draft.level !== undefined) {
        const level = draft.level;
        while (
          headings.length > 0 &&
          (headings[headings.length - 1]?.level ?? 0) >= level
        )
          headings.pop();
        headings.push({ level, text: draft.text });
        ord = 0;
      }
      const occ = copies.get(draft.text) ?? 0;
      copies.set(draft.text, occ + 1);
      const block: NormBlock<R> = {
        index: blocks.length,
        kind: draft.kind,
        text: draft.text,
        sectionPath: headings.map((h) => h.text),
        ord: ord++,
        occ,
      };
      if (draft.key !== undefined && keyCount.get(draft.key) === 1) block.key = draft.key;
      if (draft.el !== undefined) block.el = draft.el;
      if (draft.spans !== undefined) block.spans = draft.spans;
      blocks.push(block);
      yield;
    }
    return blocks;
  }

  function* all(): Generator<void, NormBlock<R>[], void> {
    yield* walk();
    return yield* finish();
  }

  const work = all();
  let result: NormBlock<R>[] | null = null;
  return {
    step(shouldPause) {
      while (result === null) {
        const next = work.next();
        if (next.done) result = next.value;
        else if (shouldPause()) break;
      }
      return result !== null;
    },
    get done() {
      return result !== null;
    },
    get walked() {
      return walked;
    },
    blocks() {
      if (result === null) throw new Error("Normalization isn't done yet");
      return result;
    },
  };
};

/** Extract the article's blocks, in source order, following the draft rules. */
export const normalize = <R>(
  root: NormNode<R>,
  options: NormalizeOptions = {},
): NormBlock<R>[] => {
  const n = createNormalizer(root, options);
  n.step(() => false);
  return n.blocks();
};

/** The durable BlockRef for a block. Computed on demand (extension doc, Section 5.4). */
export const blockRef = (block: NormBlock<unknown>): BlockRef => {
  const ref: BlockRef = {
    fp: hash53(block.text),
    occ: block.occ,
    sec: hash53(block.sectionPath.join(" > ")),
    ord: block.ord,
    quote: quoteOf(block.text),
  };
  if (block.key !== undefined) ref.key = block.key;
  return ref;
};
