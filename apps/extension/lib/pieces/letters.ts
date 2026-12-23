// Letters (P2 B1): inside the live zone, a word becomes a compound of its letters, its
// grapheme atoms. Which words break, and where, is content's data (the plan's "Scripts"
// section, through adapters' letterPlan). Each letter's box is measured in the read after the
// frame; a letter that can't be measured safely keeps its word whole. A transformed word
// fails the same checks: its letters' boxes leave its line. Built into release (not a
// preview kind): the drawn-atom cap (30) holds until B4.
import { letterPlan, type LetterRules } from "@webwiz/adapters";
import { LETTER_LIGATURES, LETTER_LIMITS, LETTER_SCRIPTS } from "@webwiz/content";
import { validHoleRect } from "@webwiz/render";
import type { LiveWord } from "../pieces";
import { recordSource, sourceIntact } from "../source";
import type { ZoneKind } from "./kinds";

export const LETTER_RULES: LetterRules = { scripts: LETTER_SCRIPTS, ligatures: LETTER_LIGATURES, maxLetters: LETTER_LIMITS.maxLetters };

/** Letter boxes this read may still measure (one per grapheme); a word that doesn't fit waits for the next read. */
export type LetterBudget = { left: number };

/**
 * A safe, single-node plain word as its letters, from their actual glyph boxes: no equal
 * widths guessed, no shaped or overlapping cluster split. Null keeps the word whole; "later"
 * means this read's budget is spent before the word, so it stays whole for now. Normalized and
 * source offsets must match exactly, and every letter is measured before any is published.
 */
export const letterAtoms = (word: LiveWord, generation: number, sx: number, sy: number, budget?: LetterBudget): LiveWord[] | null | "later" => {
  const text = word.snapshot.text;
  const range = word.ranges[0];
  if (!text || word.ranges.length !== 1 || word.rects.length !== 1 ||
      !range || range.startContainer !== range.endContainer || range.startContainer.nodeType !== 3 ||
      range.toString() !== text || range.endOffset - range.startOffset !== text.length ||
      word.interval.end - word.interval.start !== text.length || word.anchor.kind !== "text") return null;
  const plan = letterPlan(text, LETTER_RULES);
  if (!plan.split) return null;
  const starts = plan.starts;
  if (budget) {
    if (starts.length > budget.left) return "later";
    budget.left -= starts.length;
  }
  const result: LiveWord[] = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!, end = starts[i + 1] ?? text.length;
    const glyph = range.cloneRange();
    glyph.setStart(range.startContainer, range.startOffset + start);
    glyph.setEnd(range.startContainer, range.startOffset + end);
    const rects = [...glyph.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length !== 1) return null;
    const r = rects[0]!;
    const b = { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
    if (!validHoleRect(b) || Math.abs(b.y - word.box.y) > 0.5 || Math.abs(b.h - word.box.h) > 0.5 ||
        b.x < word.box.x - 0.5 || b.x + b.w > word.box.x + word.box.w + 0.5) return null;
    // In reading order: left to right, or right to left (Hebrew); never overlapping.
    const prev = result.at(-1);
    if (prev && (plan.rtl ? b.x + b.w > prev.box.x + 0.5 : b.x < prev.box.x + prev.box.w - 0.5)) return null;
    const offset = word.interval.start + start;
    const source = recordSource([glyph], generation);
    result.push({
      ...word, group: word.key, key: `${word.interval.block}:${offset}`,
      interval: { block: word.interval.block, start: offset, end: word.interval.start + end },
      anchor: { ...word.anchor, offset }, box: b, ranges: [glyph], rects: [b], source,
      unchanged: () => sourceIntact(source, generation),
      snapshot: { ...word.snapshot, text: text.slice(start, end), w: word.snapshot.w * b.w / word.box.w, h: word.snapshot.h * b.h / word.box.h },
    });
  }
  return result.length > 1 ? result : null;
};

/**
 * The zone kind: the nearest whole words, as their letters, never part of a word. It counts
 * letters, not words, against the zone's budget, and doesn't admit part of a word to fill the
 * last few slots. A word it can't break joins as one atom.
 */
export const LETTERS: ZoneKind = {
  id: "letters",
  phase: "line",
  replacesWords: true,
  on: (o) => !!o.letters,
  admit: (z) => {
    const { o, words, wanted, containedWords, generation, letterAtoms, remaining } = z;
    const view = o.read().doc.defaultView;
    for (const word of words) {
      if (containedWords.has(word.key)) continue;
      const group = letterAtoms(word, generation(), view?.scrollX ?? 0, view?.scrollY ?? 0) ?? [{ ...word, group: word.key }];
      const available = group.filter((a) => o.ledger.ownerOf(a.interval) === null && !o.taken(a.box));
      if (wanted.length + available.length > remaining) continue;
      for (const a of available) wanted.push({ ...a, unchanged: () => sourceIntact(a.source, generation()) });
      if (wanted.length === remaining) break;
    }
  },
};
