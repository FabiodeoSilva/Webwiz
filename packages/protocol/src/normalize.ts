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
 * A draft until spikes S5 and S11 pass and a version is frozen (ADR-001,
 * "Normalization draft"). 1: infobox captions become caption blocks; infobox
 * labels never emit blocks of their own. 2: fp and sec use the fmix64 finalizer.
 */
export const NORM_VERSION = 2;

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

export type BlockKind = "p" | "heading" | "li" | "caption" | "cell" | "quote" | "figure" | "infobox-row";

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
 * collapses or trims away maps to where it went.
 */
export type TextSpan<R = unknown> = { node: R; norm: Uint32Array };

export type NormalizeOptions = { spans?: boolean };

type Part<R> = { text: string; node?: R };

// Subtrees dropped with all their content.
const SKIP_TAGS = new Set(["script", "style", "link", "meta", "noscript", "template"]);
const SKIP_CLASSES = new Set([
  "reference", // citation markers like [12]
  "mw-editsection", // "[edit]" links
  "navbox",
  "vertical-navbox",
  "ambox", // maintenance boxes
  "metadata",
  "mw-collapsed", // collapsed by default
  "collapsed",
]);

const HEADING_LEVEL: Readonly<Record<string, number>> = { h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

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
  "a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "del", "dfn", "em", "i", "img", "ins",
  "kbd", "mark", "q", "rp", "rt", "ruby", "s", "samp", "small", "span", "strong", "sub", "sup",
  "time", "u", "var", "wbr",
]);

const isSkipped = <R>(el: NormElement<R>): boolean =>
  SKIP_TAGS.has(el.tag) || el.classes.some((c) => SKIP_CLASSES.has(c));

/** NFC, then every run of whitespace (ECMAScript \s, which includes no-break spaces) becomes one space; trimmed. */
const cleanText = (raw: string): string => raw.normalize("NFC").replace(/\s+/gu, " ").trim();

/** First 24 UTF-16 code units, never ending on half a surrogate pair. */
export const quoteOf = (text: string): string => {
  let quote = text.slice(0, QUOTE_MAX_UTF16_UNITS);
  const last = quote.charCodeAt(quote.length - 1);
  if (quote.length === QUOTE_MAX_UTF16_UNITS && last >= 0xd800 && last <= 0xdbff) quote = quote.slice(0, -1);
  return quote;
};

const fileKey = <R>(el: NormElement<R>): string | undefined => {
  const stack: NormNode<R>[] = [...el.children];
  while (stack.length > 0) {
    const node = stack.shift();
    if (!node || node.type !== "element") continue;
    const href = node.attrs["href"];
    const at = href?.lastIndexOf("File:") ?? -1;
    if (href && at >= 0) {
      const raw = href.slice(at + "File:".length).split(/[?#]/)[0] ?? "";
      let name = raw;
      try {
        name = decodeURIComponent(raw);
      } catch {
        // keep the raw name if the percent-encoding is malformed
      }
      return `file:${name.replace(/_/g, " ")}`;
    }
    stack.unshift(...node.children);
  }
  return undefined;
};

type Draft<R> = { kind: BlockKind; text: string; level?: number; key?: string; el?: R; spans?: TextSpan<R>[] };

/**
 * cleanText, tracking where every raw position lands. Returns null when NFC would
 * change the text: then positions can't be mapped exactly.
 */
const mapParts = <R>(parts: readonly Part<R>[]): { text: string; spans: TextSpan<R>[] } | null => {
  const raw = parts.map((p) => p.text).join("");
  if (raw.normalize("NFC") !== raw) return null;
  // Collapse runs of whitespace to one space, recording each raw position's output position.
  const map = new Uint32Array(raw.length + 1);
  let out = "";
  let inSpace = false;
  for (let i = 0; i < raw.length; i++) {
    if (/\s/u.test(raw[i] as string)) {
      if (!inSpace) out += " ";
      inSpace = true;
      map[i] = out.length - 1;
    } else {
      map[i] = out.length;
      out += raw[i];
      inSpace = false;
    }
  }
  map[raw.length] = out.length;
  // Trim, shifting and clamping positions into the trimmed text.
  const lead = out.startsWith(" ") ? 1 : 0;
  const text = out.slice(lead, out.endsWith(" ") && out.length > lead ? -1 : undefined);
  const spans: TextSpan<R>[] = [];
  let at = 0;
  for (const part of parts) {
    if (part.node !== undefined) {
      const norm = new Uint32Array(part.text.length + 1);
      for (let k = 0; k <= part.text.length; k++) norm[k] = Math.min(text.length, Math.max(0, (map[at + k] as number) - lead));
      spans.push({ node: part.node, norm });
    }
    at += part.text.length;
  }
  return { text, spans };
};

/** Extract the article's blocks, in source order, following the draft rules. */
export const normalize = <R>(root: NormNode<R>, options: NormalizeOptions = {}): NormBlock<R>[] => {
  const drafts: Draft<R>[] = [];

  // Collects a block's own text: descendants, minus skipped subtrees and nested blocks
  // (which are emitted as blocks of their own, in source order).
  const collect = (node: NormNode<R>, parts: Part<R>[], inInfobox: boolean): void => {
    if (node.type === "text") {
      parts.push(node.ref === undefined ? { text: node.text } : { text: node.text, node: node.ref });
      return;
    }
    if (isSkipped(node)) return;
    if (startsBlock(node, inInfobox)) {
      visit(node, inInfobox);
      return;
    }
    const spaced = !INLINE_TAGS.has(node.tag);
    if (spaced) parts.push({ text: " " });
    for (const child of node.children) collect(child, parts, inInfobox || isInfobox(node));
    if (spaced) parts.push({ text: " " });
  };

  const isInfobox = (el: NormElement<R>): boolean => el.tag === "table" && el.classes.includes("infobox");

  // Inside an infobox, each row is one block, and so is the table's caption (its title).
  const startsBlock = (el: NormElement<R>, inInfobox: boolean): boolean =>
    inInfobox ? el.tag === "tr" || el.tag === "caption" : el.tag in BLOCK_TAGS;

  // Emits a block for `el` (reserving its place before nested blocks), or walks a wrapper.
  const visit = (node: NormNode<R>, inInfobox: boolean): void => {
    if (node.type === "text" || isSkipped(node)) return;
    if (!startsBlock(node, inInfobox)) {
      for (const child of node.children) visit(child, inInfobox || isInfobox(node));
      return;
    }
    const kind: BlockKind = inInfobox && node.tag === "tr" ? "infobox-row" : (BLOCK_TAGS[node.tag] as BlockKind);
    const draft: Draft<R> = { kind, text: "" };
    if (node.ref !== undefined) draft.el = node.ref;
    drafts.push(draft);

    const parts: Part<R>[] = [];
    for (const child of node.children) collect(child, parts, inInfobox);
    draft.text = cleanText(parts.map((p) => p.text).join(""));
    if (options.spans) {
      const mapped = mapParts(parts);
      if (mapped && mapped.text === draft.text) draft.spans = mapped.spans;
    }

    if (kind === "heading") {
      draft.level = HEADING_LEVEL[node.tag];
      if (draft.text) draft.key = `heading:${draft.text}`;
    } else if (kind === "figure") {
      const key = fileKey(node);
      if (key) draft.key = key;
    } else if (kind === "infobox-row") {
      const label = node.children.find((c): c is NormElement<R> => c.type === "element" && c.tag === "th");
      const labelText = label && label.classes.includes("infobox-label") ? cleanText(plainText(label)) : "";
      if (labelText) draft.key = `infobox:${labelText}`;
    }
  };

  // All text under a node, with the same spacing and exclusions as block text,
  // but never emitting blocks: for reading a label that's already part of a row.
  const plainText = (node: NormNode<R>): string => {
    if (node.type === "text") return node.text;
    if (isSkipped(node)) return "";
    const inner = node.children.map(plainText).join("");
    return INLINE_TAGS.has(node.tag) ? inner : ` ${inner} `;
  };

  visit(root, false);

  // Sections, positions and copies, over the kept blocks.
  const blocks: NormBlock<R>[] = [];
  const headings: { level: number; text: string }[] = [];
  const copies = new Map<string, number>();
  let ord = 0;
  for (const draft of drafts) {
    if (!draft.text && draft.kind !== "figure") continue; // empty blocks carry nothing to anchor
    if (draft.kind === "heading" && draft.level !== undefined) {
      const level = draft.level;
      while (headings.length > 0 && (headings[headings.length - 1]?.level ?? 0) >= level) headings.pop();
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
    if (draft.key !== undefined) block.key = draft.key;
    if (draft.el !== undefined) block.el = draft.el;
    if (draft.spans !== undefined) block.spans = draft.spans;
    blocks.push(block);
  }
  return blocks;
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
