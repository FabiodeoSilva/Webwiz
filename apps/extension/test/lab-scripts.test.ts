import { describe, expect, it } from "vitest";
import { letterPlan } from "@webwiz/adapters";
import { LETTER_RULES } from "../lib/pieces/letters";

// The "Every writing" room's words (P2's exit, lib/lab-chambers.ts): each check says what the plan's
// script list does with them, so the room can only claim what the game's own rules decide.
const plan = (w: string) => letterPlan(w, LETTER_RULES);
const letters = (w: string) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(w)].length;

describe("the Every writing room", () => {
  it("check 1: Greek, Cyrillic, Hebrew, Armenian, Georgian and Korean break into every letter", () => {
    for (const w of ["ΒΙΒΛΙΟ", "КНИГА", "ספר", "ԳԻՐՔ", "წიგნი", "도서관"]) {
      const p = plan(w);
      expect(p.split, w).toBe(true);
      if (p.split) expect(p.starts.length, w).toBe(letters(w));
    }
  });
  it("check 2: Hindi breaks only between its joined clusters, and स्त stays together", () => {
    const p = plan("पुस्तक");
    expect(p.split).toBe(true);
    if (!p.split) return;
    const pieces = p.starts.map((s, i) => "पुस्तक".slice(s, p.starts[i + 1]));
    expect(pieces).toEqual(["पु", "स्त", "क"]); // three pieces, the joined cluster whole
  });
  it("checks 3 and 4: Thai, Tamil, a ligature and a word in two directions stay whole", () => {
    for (const w of ["หนังสือ", "நூலகம்", "office", "ספרbook"]) expect(plan(w).split, w).toBe(false);
  });
});
