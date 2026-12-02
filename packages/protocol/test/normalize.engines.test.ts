import { manifest, pageHtml, type FixturePage } from "@webwiz/test-fixtures";
import { describe, expect, it } from "vitest";
import { blockRef, normalize } from "../src/index.js";
import { contentTree } from "./support/html.js";

// Spike S5 on captured pages (extension doc, Section 14; ADR-001's cross-engine
// requirement): every page captured in both HTML engines must normalize to the
// same blocks and hashes. The synthetic pairs in golden/ test the rules one at a
// time; these are real articles from tools/fixture-capture.

const render = (page: FixturePage) =>
  normalize(contentTree(pageHtml(page))).map((b) => ({
    kind: b.kind,
    text: b.text,
    section: b.sectionPath.join(" > "),
    ref: blockRef(b),
  }));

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
    const at = a.findIndex((block, i) => JSON.stringify(block) !== JSON.stringify(b[i]));
    expect(at === -1 ? null : { at, legacy: a[at], parsoid: b[at] }).toBeNull();
    expect(b.length).toBe(a.length);
  });
});
