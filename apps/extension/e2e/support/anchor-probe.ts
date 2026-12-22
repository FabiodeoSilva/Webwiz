// Loaded into a captured page by anchors.spec.ts and anchors-matrix.spec.ts (bundled
// there, never shipped): the adapters' exact anchors (ADR-020), checked in real
// Chromium against the browser's own hit test.
import { anchorAt, anchorFrom, anchorOfCaret, blockExtents, pageElementAt, type BlockExtents, boxOf, contentRoot, graphemeAt, graphemeStarts, pointOf, readPage, textBreaks, type Reading } from "@webwiz/adapters";
import { blockRef, type Anchor } from "@webwiz/protocol";

type Failure = { anchor: Anchor; text: string; check: string; got: unknown; where?: unknown };

// A small seeded generator (mulberry32): the same anchors on every run.
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Where across a character the browser hit test probes: its two halves. */
const PROBES = [0.2, 0.8];

/** A point `f` of the way across a character along its line: across in horizontal text, down in vertical text. */
const probePoint = (el: Element | null, box: { x: number; y: number; w: number; h: number }, f: number): [number, number] =>
  el && getComputedStyle(el).writingMode.startsWith("vertical")
    ? [box.x + box.w / 2, box.y + box.h * f]
    : [box.x + box.w * f, box.y + box.h / 2];

let reading: Reading | undefined;
const now = (): Reading => (reading ??= readPage(contentRoot(document) as Element));
/** The preview's remembered block boxes: one set for the whole run, as the game keeps them between page scrolls. */
let extents: BlockExtents | undefined;
const extentsNow = (): BlockExtents => (extents ??= blockExtents(now()));

/** Where the browser puts the caret at a client point, as a text node and offset. */
const caretAt = (x: number, y: number): { node: Node; offset: number } | null => {
  const d = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null };
  if (d.caretPositionFromPoint) {
    const c = d.caretPositionFromPoint(x, y);
    return c ? { node: c.offsetNode, offset: c.offset } : null;
  }
  const r = document.caretRangeFromPoint(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
};

/** Whether a raw character gives normalized offset `offset`: not a space only element boundaries made. */
const hasRawChar = (block: Reading["blocks"][number], offset: number): boolean =>
  (block.spans ?? []).some((span) => {
    for (let k = 0; k < span.norm.length - 1; k++) if (span.norm[k] === offset) return true;
    return false;
  });

/**
 * Whether the whitespace at `anchor` sits where CSS collapses it: at a line wrap (the
 * graphemes on either side are on different lines) or at a block's edge.
 */
const atWrap = (r: Reading, anchor: Anchor & { kind: "text" }, text: string, el: Element, breaks: readonly number[]): boolean => {
  if (!/\s/.test(text[anchor.offset] ?? "")) return false;
  const before = anchor.offset > 0 ? boxOf(r, { ...anchor, offset: graphemeAt(text, anchor.offset - 1, breaks).start }) : null;
  const after = anchor.offset + 1 < text.length ? boxOf(r, { ...anchor, offset: anchor.offset + 1 }) : null;
  if (!before || !after) return true;
  const vertical = getComputedStyle(el).writingMode.startsWith("vertical");
  const [a, b, size] = vertical ? [before.x, after.x, Math.min(before.w, after.w)] : [before.y, after.y, Math.min(before.h, after.h)];
  return Math.abs(a - b) > size / 2;
};

const probe = {
  /** The adapters' grapheme starts, for pinning them to the browser's caret (grapheme-caret.spec.ts). */
  graphemeStarts,
  /** Each block's normalized text, by block number (the layout scan's blockId). */
  blockTexts(): string[] {
    return now().blocks.map((b) => b.text);
  },

  /**
   * `count` anchors on grapheme boundaries in text blocks. Excluded by definition
   * (ADR-020), and counted:
   * - hidden: blocks, or text inside a block, that aren't laid out (display: none);
   * - boundary: a space that only element boundaries made (no raw character);
   * - invisible: default-ignorable characters such as a word joiner (no glyph);
   * - unspaced: a nonspacing mark with no base, such as a vowel point shown alone
   *   (drawn, but with no width: no point lies between its edges);
   * - collapsed: whitespace collapsed at a line wrap or a block's edge;
   * - covered: characters nobody can see at their own box (covered by other content,
   *   or clipped out of view).
   * Neither the browser's hit test nor a player can point at those. Any other
   * character without a box is returned in `unboxed`, a failure.
   */
  /**
   * An anchor on every formula in the page's blocks (its one U+FFFC), for checking
   * them all, not just the few a random sample draws. Formulas with no box, or not
   * visible where the hit test probes them, are counted apart, as in `sample`.
   */
  formulas(): { anchors: Anchor[]; unseen: number } {
    const r = now();
    const anchors: Anchor[] = [];
    let unseen = 0;
    for (const block of r.blocks) {
      for (const span of block.spans ?? []) {
        if (!span.formula) continue;
        const el = span.node as Element;
        const anchor: Anchor = { kind: "text", block: blockRef(block), offset: span.norm[0]! };
        el.scrollIntoView({ block: "center", inline: "center" });
        const box = boxOf(r, anchor);
        const seen =
          box !== null &&
          box.w >= 0.5 &&
          box.h >= 0.5 &&
          PROBES.every((f) => {
            const [px, py] = probePoint(el, box, f);
            const hit = document.elementFromPoint(px - scrollX, py - scrollY);
            return hit !== null && (hit === el || el.contains(hit));
          });
        if (seen) anchors.push(anchor);
        else unseen++;
      }
    }
    return { anchors, unseen };
  },

  sample(count: number, seed: number): { anchors: Anchor[]; excluded: Record<string, number>; noSpans: number; unboxed: { char: string; around: string; offset: number; box: unknown }[] } {
    const r = now();
    const random = seeded(seed);
    // A text block without spans (NFC would change its raw text) can't be anchored at a
    // character: anchorAt gives it a box anchor. None may be on the captured pages.
    const noSpans = r.blocks.filter((b) => b.text.length > 0 && !b.spans?.length).length;
    // In a fixed order that doesn't depend on the layout (the mobile skin moves the lead
    // paragraph): the same seed draws the same anchors in every layout of a page.
    const text = r.blocks
      .filter((b) => b.text.length > 0 && b.spans?.length)
      .map((b) => ({ b, ref: blockRef(b) }))
      .sort((x, y) => x.ref.fp - y.ref.fp || x.ref.occ - y.ref.occ)
      .map((x) => x.b);
    const anchors: Anchor[] = [];
    const excluded = { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 0, covered: 0 };
    const unboxed: { char: string; around: string; offset: number; box: unknown }[] = [];
    for (let tries = 0; anchors.length < count && tries < count * 50; tries++) {
      const block = text[Math.floor(random() * text.length)]!;
      const offset = graphemeAt(block.text, Math.floor(random() * block.text.length), textBreaks(block)).start;
      const anchor: Anchor = { kind: "text", block: blockRef(block), offset };
      if ((block.el as Element).getBoundingClientRect().height === 0) {
        excluded.hidden++;
        continue;
      }
      const parent = rawParent(r, block.index, offset);
      parent?.scrollIntoView({ block: "center", inline: "center" });
      const box = boxOf(r, anchor);
      if (!parent || !box || box.w < 0.5 || box.h < 0.5) {
        // Excluded only as whitespace collapsed at a line wrap (or a block's edge); any
        // other character with no box of its own is a failure, not an exclusion.
        if (!hasRawChar(block, offset)) excluded.boundary++;
        else if (parent && parent.getClientRects().length === 0) excluded.hidden++; // inside an element that isn't laid out (display: none)
        else if (/\p{Default_Ignorable_Code_Point}/u.test(block.text[offset]!)) excluded.invisible++; // a word joiner and the like: no glyph by design
        else if (/\p{Mn}/u.test(block.text[offset]!)) excluded.unspaced++; // a nonspacing mark with no base (a vowel point shown alone): drawn, but no width
        else if (parent && atWrap(r, anchor, block.text, parent, textBreaks(block))) excluded.collapsed++;
        else unboxed.push({ char: block.text[offset]!, around: block.text.slice(Math.max(0, offset - 10), offset + 10), offset, box });
        continue;
      }
      // Visible where the hit test probes it (PROBES), not just in the middle.
      const seen = PROBES.every((f) => {
        const [px, py] = probePoint(parent, box, f);
        const hit = document.elementFromPoint(px - scrollX, py - scrollY);
        return hit !== null && (hit === parent || parent.contains(hit));
      });
      if (!seen) {
        excluded.covered++;
        continue;
      }
      anchors.push(anchor);
    }
    return { anchors, excluded, noSpans, unboxed };
  },

  /**
   * The outline preview's lookup against the full search (ruling 4 on #203) at `count`
   * seeded points anywhere in shown blocks (character centres, gaps, edges, margins):
   * each block scrolled into view, then anchorFrom and anchorAt must agree exactly.
   */
  lookup(count: number, seed: number): { compared: number; fastPaths: number; mismatches: { point: unknown; fast: unknown; full: unknown }[] } {
    const r = now();
    const rnd = seeded(seed ^ 0x5eed);
    const blocks = r.blocks.filter((b) => b.el && (b.el as Element).getClientRects().length > 0);
    const mismatches: { point: unknown; fast: unknown; full: unknown }[] = [];
    let compared = 0;
    let fastPaths = 0;
    for (let i = 0; i < count && blocks.length > 0; i++) {
      const el = blocks[Math.floor(rnd() * blocks.length)]!.el as Element;
      el.scrollIntoView({ block: "center", inline: "nearest" });
      const b = el.getBoundingClientRect();
      if (!(b.width > 0 && b.height > 0)) continue;
      const cx = Math.min(innerWidth - 1, Math.max(0, b.left + rnd() * b.width));
      const cy = Math.min(innerHeight - 1, Math.max(0, b.top + rnd() * b.height));
      const p = { x: cx + scrollX, y: cy + scrollY };
      const full = anchorAt(r, p);
      const fast = anchorFrom(r, p, pageElementAt(document, cx, cy), extentsNow());
      compared++;
      if (full?.kind === "text") fastPaths++;
      if (JSON.stringify(fast) !== JSON.stringify(full)) {
        const show = (x: unknown) => JSON.stringify(x)?.replace(/"(fp|sec|occ|ord)":\d+,?/g, "");
        const lab = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join(".")}`;
        const blockEl = (x: Anchor | null) => { const i = x ? r.table.resolve(x.block).index : null; const e = i === null ? null : (r.blocks[i]!.el as Element | undefined); if (!e) return null; const b = e.getBoundingClientRect(); return `${lab(e)} box ${b.left.toFixed(0)},${b.top.toFixed(0)} ${b.width.toFixed(0)}x${b.height.toFixed(0)} pe=${getComputedStyle(e).pointerEvents}`; };
        mismatches.push({ point: `${cx.toFixed(1)},${cy.toFixed(1)}`, fast: `${show(fast)} @ ${blockEl(fast)}`, full: `${show(full)} @ ${blockEl(full)}` });
      }
    }
    return { compared, fastPaths, mismatches: mismatches.slice(0, 10) };
  },

  /** ADR-020's three checks for each anchor; the failures, with what went wrong. */
  check(anchors: Anchor[]): { checked: number; failures: Failure[]; runEdges: number; formulas: number } {
    const r = now();
    let runEdges = 0;
    let formulas = 0;
    const failures: Failure[] = [];
    const textOf = (a: Anchor) => {
      const i = r.table.resolve(a.block).index;
      return i === null ? "" : r.blocks[i]!.text;
    };
    for (const a of anchors) {
      if (a.kind !== "text") continue;
      const text = textOf(a);
      const fail = (check: string, got: unknown) => {
        const box = boxOf(r, a);
        const el = rawParent(r, r.table.resolve(a.block).index ?? 0, a.offset);
        const hit = box ? document.elementFromPoint(box.x + box.w / 2 - scrollX, box.y + box.h / 2 - scrollY) : null;
        const chain: string[] = [];
        for (let e = el; e && chain.length < 5; e = e.parentElement) chain.push(`${e.tagName.toLowerCase()}.${[...e.classList].join(".")}`);
        failures.push({ anchor: a, text: text.slice(Math.max(0, a.offset - 12), a.offset + 12), check, got, where: { chain, hit: hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join(".")}` : null, box } });
      };
      // (c) the block resolves at high confidence in this layout.
      const found = r.table.resolve(a.block);
      if (found.confidence !== "high") {
        fail("resolve", found);
        continue;
      }
      // Bring the character on screen first, scroll boxes (wide tables) included: the
      // browser only hit-tests what's visible.
      const i = found.index;
      const parent = rawParent(r, i, a.offset);
      parent?.scrollIntoView({ block: "center", inline: "center" });
      // (a) our round trip.
      const box = boxOf(r, a);
      const p = pointOf(r, a);
      if (!box || !p) {
        fail("pointOf", null);
        continue;
      }
      const back = anchorAt(r, p);
      if (back?.kind !== "text" || back.offset !== a.offset || back.block.fp !== a.block.fp || back.block.occ !== a.block.occ) fail("round trip", back);
      // The outline preview's lookup (ruling 4 on #203): from the hit element's block, the same anchor as the full search.
      const fast = anchorFrom(r, p, pageElementAt(document, p.x - scrollX, p.y - scrollY), extentsNow());
      if (JSON.stringify(fast) !== JSON.stringify(back)) fail("preview lookup", { fast, full: back });
      // (b) the browser's own hit test: carets at the grapheme's two halves are its
      // two edges (which is which depends on the text's direction).
      const want = [a.offset, graphemeAt(text, a.offset, textBreaks(r.blocks[i]!)).end];
      const carets = PROBES.map((f) => {
        const [px, py] = probePoint(parent, box, f);
        return caretAt(px - scrollX, py - scrollY);
      });
      // A formula is one character whose box is the whole formula, and offsets inside
      // it aren't addressable: the browser's caret at its two halves must land inside
      // that math element (ADR-020, decision 4: a definition, not an exclusion).
      const formula = formulaAt(r, i, a.offset);
      if (formula) {
        formulas++;
        if (!carets.every((c) => c !== null && formula.contains(c.node))) fail("formula hit test", carets.map((c) => c?.node.nodeName ?? null));
        continue;
      }
      const edges = carets.map((c) => {
        const at = c ? anchorOfCaret(r, c.node, c.offset) : null;
        return at?.kind === "text" && at.block.fp === a.block.fp && at.block.occ === a.block.occ ? at.offset : null;
      });
      const sorted = [...edges].sort((x, y) => (x ?? -1) - (y ?? -1));
      if (sorted[0] !== want[0] || sorted[1] !== want[1]) {
        // Where a right-to-left run meets a left-to-right line (or the reverse), the
        // run's start and its end share one visual spot, and the browser reports
        // either, or the position just outside the run; Chromium does the same at the
        // word spaces inside a run (owner ruling, week 4). So a grapheme edge on a run
        // boundary or a word space can't be checked; its other edge still must be,
        // and nothing else may come back. Graphemes away from those stay strict.
        const run = parent ? bidiRun(parent) : null;
        const implicit = implicitBoundaries(text);
        const all = [...((run && runBoundaries(r, i, run)) ?? []), ...implicit];
        const ends = all.length > 0 ? all : null;
        const onBoundary = ends ? want.filter((w) => ends.includes(w)) : [];
        const required = want.filter((w) => !onBoundary.includes(w));
        const allowed = (e: number | null, c: { node: Node } | null) =>
          (e !== null && (want.includes(e) || ends!.includes(e))) || (c !== null && run !== null && !run.contains(c.node));
        const ok = onBoundary.length > 0 && required.every((w) => edges.includes(w)) && edges.every((e, k) => allowed(e, carets[k] ?? null));
        if (ok) runEdges++;
        else fail("browser hit test", { edges, want });
      }
    }
    return { checked: anchors.length, failures, runEdges, formulas };
  },
};

/** The nearest element whose text runs in the other direction from its parent's: a bidi run. */
const bidiRun = (el: Element): Element | null => {
  for (let e: Element | null = el; e?.parentElement; e = e.parentElement) {
    if (getComputedStyle(e).direction !== getComputedStyle(e.parentElement).direction) return e;
  }
  return null;
};

/**
 * A bidi run's ambiguous caret positions, as normalized offsets in the block: its
 * logical start and end, and both sides of each word space inside it.
 */
const runBoundaries = (r: Reading, index: number, run: Element): number[] | null => {
  const block = r.blocks[index];
  const inside = (block?.spans ?? []).filter((sp) => run.contains(sp.node));
  if (!block || inside.length === 0) return null;
  const last = inside[inside.length - 1]!;
  const [start, end] = [inside[0]!.norm[0]!, last.norm[last.norm.length - 1]!];
  const boundaries = [start, end];
  for (let o = start; o < end; o++) if (block.text[o] === " ") boundaries.push(o, o + 1);
  return boundaries;
};

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]|[\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * Right-to-left runs that no element marks (Hebrew words in an English paragraph):
 * maximal stretches of right-to-left letters, with their marks and the spaces and
 * punctuation between them. Their ambiguous caret positions, as offsets: each run's
 * start and end, and both sides of each word space inside it.
 */
const implicitBoundaries = (text: string): number[] => {
  const out: number[] = [];
  let start = -1;
  let lastR = -1;
  const close = () => {
    if (start < 0) return;
    out.push(start, lastR);
    for (let o = start; o < lastR; o++) if (text[o] === " ") out.push(o, o + 1);
    start = -1;
  };
  for (let o = 0; o < text.length; ) {
    const cp = text.codePointAt(o)!;
    const c = String.fromCodePoint(cp);
    const width = cp > 0xffff ? 2 : 1;
    if (RTL.test(c)) {
      if (start < 0) start = o;
      lastR = o + width;
    } else if (/[\p{L}\p{Nd}]/u.test(c)) close(); // a left-to-right letter or a digit ends the run
    o += width;
  }
  close();
  return out;
};

/** The element holding the raw character of a block's normalized offset. */
const rawParent = (r: Reading, index: number, offset: number): Element | null => {
  const formula = formulaAt(r, index, offset);
  if (formula) return formula;
  for (const span of r.blocks[index]?.spans ?? []) {
    for (let k = 0; k < span.norm.length - 1; k++) if (span.norm[k] === offset) return span.node.parentElement;
  }
  return null;
};

/** The math element whose one U+FFFC is at `offset` (NORM_VERSION 5), if any. */
const formulaAt = (r: Reading, index: number, offset: number): Element | null => {
  for (const span of r.blocks[index]?.spans ?? []) if (span.formula && span.norm[0] === offset) return span.node as Element;
  return null;
};

(globalThis as { __anchorProbe?: typeof probe }).__anchorProbe = probe;
