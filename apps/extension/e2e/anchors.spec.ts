// Spike S11, geometry (ADR-020, decision 4): the adapters' exact anchors on captured
// pages in real Chromium, with Wikipedia's stylesheets. 200 seeded anchors per
// layout must pass all three checks: our round trip, the browser's own hit test,
// and resolving at high confidence. Pass bar: 100%. This runs every full page at a
// desktop and a phone width in the main suite; the matrix of pages, widths, text
// sizes, skins and pixel ratios is anchors-matrix.spec.ts, in its own CI job.
import { manifest } from "@webwiz/test-fixtures";
import { articleUrl, expect, test } from "./fixtures";
import { MAIN_SUITE_MOST, overCeilings } from "./support/exclusion-ceilings";
import { probeScript } from "./support/probe";

const ANCHORS = 200;
/** Seeded points per layout where the preview's lookup must match the full search. */
const LOOKUPS = 300;
const WIDTHS = [1280, 360];

type Failure = { check: string; text: string; got: unknown; where?: unknown };

for (const page of manifest().pages) {
  for (const width of WIDTHS) {
    test(`exact anchors on ${page.pageName} (${page.engine}) at ${width} px`, async ({ context }, info) => {
      test.skip(info.project.name !== "e2e", "geometry doesn't depend on the authority's latency");
      test.setTimeout(120_000);
      const tab = await context.newPage();
      await tab.setViewportSize({ width, height: 800 });
      await tab.goto(articleUrl(page.pageName, page.engine));
      await tab.addScriptTag({ content: await probeScript() });
      const result = await tab.evaluate(
        ([count, seed]) => {
          type Probe = { sample(n: number, s: number): { anchors: unknown[]; excluded: Record<string, number>; noSpans: number; unboxed: unknown[] }; check(a: unknown[]): { checked: number; failures: Failure[]; runEdges: number; formulas: number } };
          const p = (globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe;
          const { anchors, excluded, noSpans, unboxed } = p.sample(count, seed);
          return { ...p.check(anchors), excluded, noSpans, unboxed };
        },
        [ANCHORS, width] as const,
      );
      // How many sampled characters were excluded, and why: reported, and held under ceilings (ruling 6).
      console.log(`${page.pageName} (${page.engine}) ${width} px: excluded ${JSON.stringify(result.excluded)}, bidi run edges ${result.runEdges}, formulas ${result.formulas}`);
      const summary = result.failures.slice(0, 10).map((f) => `${f.check}: "${f.text}" ${JSON.stringify(f.got)} at ${JSON.stringify(f.where)} wanted ${JSON.stringify((f as unknown as { anchor: unknown }).anchor)}`);
      expect(overCeilings(result.excluded, MAIN_SUITE_MOST[`${page.pageName}/${page.engine}`]), "excluded characters over their ceilings (ruling 6)").toEqual([]);
      expect(result.unboxed, "characters with no box that aren't whitespace collapsed at a line wrap").toEqual([]);
      expect(result.noSpans, "text blocks without spans (anchored by box, not by character)").toBe(0);
      expect(result.checked).toBe(ANCHORS);
      expect(summary, `${result.failures.length} of ${result.checked} anchors failed`).toEqual([]);
      // The outline preview's lookup (ruling 4 on #203): the same anchor as the full search, anywhere in a block.
      const lookup = await tab.evaluate(([n, seed]) => (globalThis as unknown as { __anchorProbe: { lookup(n: number, s: number): { compared: number; fastPaths: number; mismatches: unknown[] } } }).__anchorProbe.lookup(n, seed), [LOOKUPS, width] as const);
      expect(lookup.compared).toBeGreaterThan(LOOKUPS / 2);
      expect(lookup.mismatches, `preview lookup differs from the full search (${lookup.compared} points, ${lookup.fastPaths} on text)`).toEqual([]);
    });
  }
}

// Every formula, not only the few a random sample draws (week 4 rulings, 4; ADR-020,
// decision 4): each is one U+FFFC whose box is the whole formula; the round trip
// holds, it resolves at high confidence, and the browser's caret at its two halves
// lands inside its math element.
const FORMULA_PAGES = ["Pythagorean_theorem"];
for (const page of manifest().pages.filter((p) => FORMULA_PAGES.includes(p.pageName))) {
  for (const width of WIDTHS) {
    test(`every formula on ${page.pageName} (${page.engine}) at ${width} px`, async ({ context }, info) => {
      test.skip(info.project.name !== "e2e", "geometry doesn't depend on the authority's latency");
      test.setTimeout(120_000);
      const tab = await context.newPage();
      await tab.setViewportSize({ width, height: 800 });
      await tab.goto(articleUrl(page.pageName, page.engine));
      await tab.addScriptTag({ content: await probeScript() });
      const result = await tab.evaluate(() => {
        type Probe = { formulas(): { anchors: unknown[]; unseen: number }; check(a: unknown[]): { checked: number; failures: Failure[]; formulas: number } };
        const p = (globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe;
        const { anchors, unseen } = p.formulas();
        return { ...p.check(anchors), unseen };
      });
      console.log(`${page.pageName} (${page.engine}) ${width} px: ${result.formulas} formulas checked, ${result.unseen} not visible`);
      const summary = result.failures.slice(0, 10).map((f) => `${f.check}: "${f.text}" ${JSON.stringify(f.got)} at ${JSON.stringify(f.where)}`);
      expect(result.formulas).toBeGreaterThan(20);
      expect(result.formulas).toBe(result.checked);
      expect(summary, `${result.failures.length} of ${result.checked} formulas failed`).toEqual([]);
    });
  }
}
