// What our adopted sheet still does to the page. Between the first hole and teardown the
// sheet stays adopted (lib/holes.ts, P2 C2), so "the page is restored" mid-game means no
// rule of ours but the marker and the highlight rule (whose highlight is then empty), and
// at most that one sheet. After dispose there is no sheet at all.
import { HOLE_HIGHLIGHT, HOLE_SHEET_MARKER } from "@webwiz/protocol";
import { expect } from "vitest";

export const expectNoHoleRules = (doc: Document = document): void => {
  expect(doc.adoptedStyleSheets.length).toBeLessThanOrEqual(1);
  const rules = doc.adoptedStyleSheets.flatMap((s) => [...s.cssRules].map((r) => r.cssText));
  expect(rules.filter((r) => r !== HOLE_SHEET_MARKER && !r.startsWith(`::highlight(${HOLE_HIGHLIGHT})`))).toEqual([]);
};
