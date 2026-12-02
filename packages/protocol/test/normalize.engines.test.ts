import { manifest, pageHtml, type FixturePage } from "@webwiz/test-fixtures";
import { describe, expect, it } from "vitest";
import { blockRef, normalize } from "../src/index.js";
import { contentTree } from "./support/html.js";

// Spike S5 on captured pages (extension doc, Section 14; ADR-001's cross-engine
// requirement): every page captured in both HTML engines must normalize to the
// same blocks and hashes. The synthetic pairs in golden/ test the rules one at a
// time; these are real articles from tools/fixture-capture.
//
// Owner ruling on the week 4 work (2026-12-02, option A): inside a reference list
// (`ol.references`) the blocks are compared as a set, not in order. The engines
// number citations in templates (an infobox) in different orders, so the same notes
// can be listed in another order. Every field but `ord` (a backup clue: the
// position in the section) must still match, and anchors resolve by fp + occ.
// Everywhere else the order is exact.

type Row = { kind: string; text: string; section: string; ref: ReturnType<typeof blockRef>; inReferences: boolean };

const render = (page: FixturePage): Row[] =>
  normalize(contentTree(pageHtml(page))).map((b) => ({
    kind: b.kind,
    text: b.text,
    section: b.sectionPath.join(" > "),
    ref: blockRef(b),
    inReferences: String(b.el).startsWith("references>"),
  }));

/** The page in order, each reference-list block reduced to a placeholder for its section. */
const ordered = (rows: Row[]) => rows.map((r) => (r.inReferences ? { referenceListItemIn: r.section } : r));

/** Reference-list blocks without their position, sorted: a multiset. */
const referenceSet = (rows: Row[]) =>
  rows
    .filter((r) => r.inReferences)
    .map(({ ref: { ord: _ord, ...ref }, ...r }) => JSON.stringify({ ...r, ref }))
    .sort();

const firstDifference = <T>(a: T[], b: T[]) => {
  const at = a.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(b[i]));
  return at === -1 && a.length === b.length ? null : { at, legacy: a[at], parsoid: b[at], lengths: [a.length, b.length] };
};

const pages = manifest().pages;
const pairs = [...new Set(pages.map((p) => p.pageName))]
  .map((name) => [name, pages.find((p) => p.pageName === name && p.engine === "legacy"), pages.find((p) => p.pageName === name && p.engine === "parsoid")] as const)
  .filter((pair): pair is readonly [string, FixturePage, FixturePage] => pair[1] !== undefined && pair[2] !== undefined);

describe("normalization across HTML engines, on captured pages (S5)", () => {
  it("has page pairs", () => {
    expect(pairs.length).toBeGreaterThan(0);
  });

  it.each(pairs)("%s: identical blocks and hashes", (_name, legacy, parsoid) => {
    expect(legacy.rev, "both engines must be captured at the same revision").toBe(parsoid.rev);
    const a = render(legacy);
    const b = render(parsoid);
    expect(a.length).toBeGreaterThan(0);
    // The first difference, not a 1,000-block diff.
    expect(firstDifference(ordered(a), ordered(b)), "outside reference lists, in order").toBeNull();
    expect(firstDifference(referenceSet(a), referenceSet(b)), "inside reference lists, as a set").toBeNull();
  });
});

describe("the reference-list exception is no wider than ruled", () => {
  const page = (body: string) => `<html><body><div id="mw-content-text"><div class="mw-parser-output">${body}</div></div></body></html>`;
  const rows = (body: string) => normalize(contentTree(page(body))).map((b) => ({ kind: b.kind, text: b.text, section: b.sectionPath.join(" > "), ref: blockRef(b), inReferences: String(b.el).startsWith("references>") }));

  it("accepts the same notes in another order", () => {
    const a = rows(`<h2>Notes</h2><ol class="references"><li>One.</li><li>Two.</li></ol>`);
    const b = rows(`<h2>Notes</h2><ol class="mw-references references"><li>Two.</li><li>One.</li></ol>`);
    expect(firstDifference(ordered(a), ordered(b))).toBeNull();
    expect(firstDifference(referenceSet(a), referenceSet(b))).toBeNull();
  });

  it("still catches a changed note, and paragraphs in another order", () => {
    const notes = (x: string) => rows(`<h2>Notes</h2><ol class="references"><li>One.</li><li>${x}</li></ol>`);
    expect(firstDifference(referenceSet(notes("Two.")), referenceSet(notes("Too.")))).not.toBeNull();
    expect(firstDifference(ordered(rows(`<p>One.</p><p>Two.</p>`)), ordered(rows(`<p>Two.</p><p>One.</p>`)))).not.toBeNull();
  });
});
