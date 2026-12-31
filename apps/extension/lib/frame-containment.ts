// Narrow live adapter for the fixture containment model. Do not infer hidden
// walls from DOM hierarchy. Both the shell and every non-space text character
// must already have independently measured, reproducible source geometry.
import { validContainment, type Cavity } from "@webwiz/sim";
import { FRAME_SIDES } from "./frame-mask";
import { paintBonds } from "./paint-pieces";
import type { LiveWord } from "./pieces";
import { isPaintSource, type PaintSourceRecord } from "./source";
import { notePreview } from "./preview";

export type FrameContainmentPlan = {
  cavity: Cavity;
  shell: LiveWord[];
  cargo: LiveWord[];
  wordKeys: string[];
};

// Compare with an empty scene. Temporary shortages are handled by the solver.
export const fitsFrameRelease = (shell: number, cargo: number, limit: number) =>
  cargo > 0 && cargo <= 32 && shell + cargo <= limit;

const footprint = (w: LiveWord) => ({ x: w.box.x + w.box.w / 2, y: w.box.y + w.box.h / 2, w: w.box.w, h: w.box.h });
const transparent = (color: string) => color === "transparent" || /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)$/.test(color);

/** Only a simple, transparent, opaque-stroke frame with one plain direct
 * text node. Non-supporting paint, clipped/overlapping/shaped glyphs, links,
 * nested markup or partial live-zone coverage retain the prior behavior. */
export const planFrameContainment = (
  shell: readonly LiveWord[], words: readonly LiveWord[], generation: number,
  available: (w: LiveWord) => boolean,
  split: (w: LiveWord, generation: number, sx: number, sy: number) => LiveWord[] | null,
  drawLimit = Infinity,
): FrameContainmentPlan | null => {
  notePreview("ww-preview-containment");
  const first = shell[0]?.source;
  if (!first || !isPaintSource(first) || !first.frame) return null;
  const el = first.el, win = el.ownerDocument.defaultView;
  const [, right, bottom, left] = first.frame;
  if (!win || !(left > 0 && right > 0 && bottom > 0) || el.childNodes.length !== 1 ||
      el.firstChild?.nodeType !== 3 || !/^[A-Za-z0-9 \t\r\n]+$/.test(el.textContent ?? "")) return null;
  const node = el.firstChild;
  const cs = win.getComputedStyle(el);
  if (!transparent(cs.backgroundColor) || cs.backgroundImage !== "none" || cs.textShadow !== "none" ||
      cs.textDecorationLine !== "none" || cs.textTransform !== "none" || cs.letterSpacing !== "normal" || cs.direction !== "ltr" || cs.writingMode !== "horizontal-tb" ||
      cs.overflowX !== "visible" || cs.overflowY !== "visible") return null;
  for (const pseudo of ["::before", "::after"]) {
    const content = win.getComputedStyle(el, pseudo).content;
    if (content !== "none" && content !== "normal") return null;
  }
  const sides = new Map<string, PaintSourceRecord>();
  for (const w of shell) {
    const s = w.source;
    if (!isPaintSource(s) || s.el !== el || s.sourceId !== first.sourceId || s.color !== first.color ||
        !s.frame?.every((v,i) => v === first.frame![i]) || !available(w)) return null;
    sides.set(s.layer, s);
  }
  const expected = FRAME_SIDES.filter((_,i) => first.frame![i]! > 0);
  if (sides.size !== expected.length || expected.some((side) =>
    shell.filter((w) => isPaintSource(w.source) && w.source.layer === side).length !== sides.get(side)?.count)) return null;
  const base = sides.get("bottom")!.whole;
  const west = sides.get("left")!.whole;
  const cavity = { x: base.x + left, y: west.y, w: base.w - left - right, h: base.y - west.y };
  // Full source coverage (including the source offsets) is checked using
  // actual ranges. Whitespace is not a visible physical body.
  const cargo: LiveWord[] = [], wordKeys: string[] = [];
  const covered = new Set<number>();
  for (const word of words) {
    const range = word.ranges[0];
    if (range?.startContainer !== node) continue;
    if (word.ranges.length !== 1 || range.endContainer !== node || !word.snapshot.text || !word.snapshot.style) return null;
    const letters = word.snapshot.text.length === 1 ? [word] :
      split(word, generation, win.scrollX, win.scrollY);
    if (!letters) return null;
    for (const a of letters) {
      const r = a.ranges[0]!;
      if (r.startContainer !== node || r.endContainer !== node || r.endOffset !== r.startOffset + 1 ||
          r.toString() !== a.snapshot.text || !available(a) || covered.has(r.startOffset)) return null;
      covered.add(r.startOffset);
      cargo.push(a);
    }
    wordKeys.push(word.key);
  }
  const text = node.textContent ?? "";
  if (!fitsFrameRelease(shell.length, cargo.length, drawLimit) || [...text].some((c,i) => /[A-Za-z0-9]/.test(c) && !covered.has(i))) return null;
  // No guessed shell joints; all bonds are measured edge contacts.
  if (paintBonds(shell).length < shell.length - 1 || !validContainment(cavity, shell.map(footprint), cargo.map(footprint))) return null;
  return { cavity, shell: [...shell], cargo, wordKeys };
};

/** A frame's compound as admitted (P3 B3: one per frame, its sides bonded at the corners). */
export type FrameCohort = { source: PaintSourceRecord; compound: number; keys: readonly string[] };
