// Loaded into a captured page by anchors.spec.ts and anchors-matrix.spec.ts (bundled
// there, never shipped): the adapters' exact anchors (ADR-020), checked in real
// Chromium against the browser's own hit test.
import { anchorAt, anchorOfCaret, boxOf, contentRoot, graphemeAt, pointOf, readPage, type Reading } from "@webwiz/adapters";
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

const probe = {
  /** Each block's normalized text, by block number (the layout scan's blockId). */
  blockTexts(): string[] {
    return now().blocks.map((b) => b.text);
  },

  /**
   * `count` anchors on grapheme boundaries in text blocks. Excluded by definition
   * (ADR-020), and counted: blocks that aren't laid out, characters with no box of
   * their own (whitespace collapsed at a line wrap), and characters nobody can see
   * at their own box (covered by other content, or clipped out of view), which
   * neither the browser's hit test nor a player can point at.
   */
  sample(count: number, seed: number): { anchors: Anchor[]; excluded: Record<string, number> } {
    const r = now();
    const random = seeded(seed);
    // In a fixed order that doesn't depend on the layout (the mobile skin moves the lead
    // paragraph): the same seed draws the same anchors in every layout of a page.
    const text = r.blocks
      .filter((b) => b.text.length > 0 && b.spans?.length)
      .map((b) => ({ b, ref: blockRef(b) }))
      .sort((x, y) => x.ref.fp - y.ref.fp || x.ref.occ - y.ref.occ)
      .map((x) => x.b);
    const anchors: Anchor[] = [];
    const excluded = { hidden: 0, collapsed: 0, covered: 0 };
    for (let tries = 0; anchors.length < count && tries < count * 50; tries++) {
      const block = text[Math.floor(random() * text.length)]!;
      const offset = graphemeAt(block.text, Math.floor(random() * block.text.length)).start;
      const anchor: Anchor = { kind: "text", block: blockRef(block), offset };
      if ((block.el as Element).getBoundingClientRect().height === 0) {
        excluded.hidden++;
        continue;
      }
      const parent = rawParent(r, block.index, offset);
      parent?.scrollIntoView({ block: "center", inline: "center" });
      const box = boxOf(r, anchor);
      if (!parent || !box || box.w < 0.5 || box.h < 0.5) {
        excluded.collapsed++;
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
    return { anchors, excluded };
  },

  /** ADR-020's three checks for each anchor; the failures, with what went wrong. */
  check(anchors: Anchor[]): { checked: number; failures: Failure[]; runEdges: number } {
    const r = now();
    let runEdges = 0;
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
      // (b) the browser's own hit test: carets at the grapheme's two halves are its
      // two edges (which is which depends on the text's direction).
      const want = [a.offset, graphemeAt(text, a.offset).end];
      const carets = PROBES.map((f) => {
        const [px, py] = probePoint(parent, box, f);
        return caretAt(px - scrollX, py - scrollY);
      });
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
        const ends = run ? runBoundaries(r, i, run) : null;
        const onBoundary = ends ? want.filter((w) => ends.includes(w)) : [];
        const required = want.filter((w) => !onBoundary.includes(w));
        const allowed = (e: number | null, c: { node: Node } | null) =>
          (e !== null && (want.includes(e) || ends!.includes(e))) || (c !== null && !run!.contains(c.node));
        const ok = onBoundary.length > 0 && required.every((w) => edges.includes(w)) && edges.every((e, k) => allowed(e, carets[k] ?? null));
        if (ok) runEdges++;
        else fail("browser hit test", { edges, want });
      }
    }
    return { checked: anchors.length, failures, runEdges };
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

/** The element holding the raw character of a block's normalized offset. */
const rawParent = (r: Reading, index: number, offset: number): Element | null => {
  for (const span of r.blocks[index]?.spans ?? []) {
    for (let k = 0; k < span.norm.length - 1; k++) if (span.norm[k] === offset) return span.node.parentElement;
  }
  return null;
};

(globalThis as { __anchorProbe?: typeof probe }).__anchorProbe = probe;
