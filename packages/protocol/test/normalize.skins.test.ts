import { findPage, manifest, pageHtml, type FixturePage } from "@webwiz/test-fixtures";
import { describe, expect, it } from "vitest";
import { blockRef, normalize } from "../src/index.js";
import { contentTree } from "./support/html.js";

// S11's text invariance across skins (ADR-020; extension doc, Section 14): a page
// captured in legacy Vector or the mobile skin, at its Vector 2022 capture's revision
// and in the same engine, must normalize to the same blocks and hashes. A gate.
//
// Owner ruling on 3c-4 (2026-12-02, option A): the mobile skin moves the lead
// paragraph to the top of the lead section (MobileFrontend), ahead of the infobox or
// lead image. On that skin the lead section is compared as a set, every field but
// `ord` (a backup clue: the position in the section); anchors there resolve by fp +
// occ. Everywhere else, and on every other skin, the order is exact.

type Row = { kind: string; text: string; section: string; ref: ReturnType<typeof blockRef> };

const render = (page: FixturePage): Row[] =>
  normalize(contentTree(pageHtml(page))).map((b) => ({ kind: b.kind, text: b.text, section: b.sectionPath.join(" > "), ref: blockRef(b) }));

const inLead = (r: Row) => r.section === "";

/** The page in order, with the lead section left out when it's compared as a set. */
const ordered = (rows: Row[], leadAsSet: boolean) => (leadAsSet ? rows.filter((r) => !inLead(r)) : rows);

/** Lead-section blocks without their position, sorted: a multiset. */
const leadSet = (rows: Row[]) =>
  rows
    .filter(inLead)
    .map(({ ref: { ord: _ord, ...ref }, ...r }) => JSON.stringify({ ...r, ref }))
    .sort();

const firstDifference = <T>(a: T[], b: T[]) => {
  const at = a.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(b[i]));
  return at === -1 && a.length === b.length ? null : { at, base: a[at], skin: b[at], lengths: [a.length, b.length] };
};

const cases = (manifest().skins ?? []).map((s) => [s.pageName, s.engine, s.skin ?? "", s] as const);

describe("normalization across skins, on captured pages (S11)", () => {
  it("has pages captured in other skins, mobile included", () => {
    expect(cases.some(([, , skin]) => skin === "vector")).toBe(true);
    expect(cases.some(([, , skin]) => skin === "minerva")).toBe(true);
  });

  it.each(cases)("%s (%s), %s: the same blocks and hashes as Vector 2022", (pageName, engine, skin, page) => {
    const base = findPage(pageName, engine);
    expect(base, "a Vector 2022 capture of the same page and engine").toBeDefined();
    expect(page.rev, "captured at the same revision").toBe(base!.rev);
    const a = render(base!);
    const b = render(page);
    expect(a.length).toBeGreaterThan(0);
    const leadAsSet = skin === "minerva";
    expect(firstDifference(ordered(a, leadAsSet), ordered(b, leadAsSet)), "in order").toBeNull();
    if (leadAsSet) expect(firstDifference(leadSet(a), leadSet(b)), "the lead section, as a set").toBeNull();
  });
});

describe("the mobile lead exception is no wider than ruled", () => {
  const page = (body: string) => `<html><body><div class="mw-parser-output">${body}</div></body></html>`;
  const rows = (body: string) =>
    normalize(contentTree(page(body))).map((b) => ({ kind: b.kind, text: b.text, section: b.sectionPath.join(" > "), ref: blockRef(b) }));

  it("accepts the lead paragraph moved ahead of the infobox", () => {
    const desktop = rows(`<table class="infobox"><tr><th>A</th><td>1</td></tr></table><p>Lead.</p><h2>History</h2><p>Old.</p>`);
    const mobile = rows(`<p>Lead.</p><table class="infobox"><tr><th>A</th><td>1</td></tr></table><h2>History</h2><p>Old.</p>`);
    expect(firstDifference(ordered(desktop, true), ordered(mobile, true))).toBeNull();
    expect(firstDifference(leadSet(desktop), leadSet(mobile))).toBeNull();
  });

  it("still catches a changed lead block, and paragraphs moved outside the lead", () => {
    expect(firstDifference(leadSet(rows(`<p>Lead.</p><p>Two.</p>`)), leadSet(rows(`<p>Lead.</p><p>Too.</p>`)))).not.toBeNull();
    const a = rows(`<p>Lead.</p><h2>History</h2><p>One.</p><p>Two.</p>`);
    const b = rows(`<p>Lead.</p><h2>History</h2><p>Two.</p><p>One.</p>`);
    expect(firstDifference(ordered(a, true), ordered(b, true))).not.toBeNull();
  });
});
