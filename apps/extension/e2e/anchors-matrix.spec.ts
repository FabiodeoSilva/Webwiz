// Spike S11, the layout matrix (ADR-020, decision 5): exact anchors checked in every
// layout of the matrix: page × engine × skin × width × text size × device pixel
// ratio. The same seed per page draws the same anchors in every layout, and each
// layout pins each anchor to the browser's own caret at its glyph, so an anchor made
// in one layout lands on the same character in every other. Pass bar: 100%.
//
// A pairwise cover on pull requests (S11_MATRIX unset); the full matrix on pushes to
// main (S11_MATRIX=full), split over four CI jobs (Playwright's --shard). Run with
// `pnpm test:matrix`.
import { articleUrl, expect, test } from "./fixtures";
import { MATRIX_MOST, overCeilings } from "./support/exclusion-ceilings";
import { fullMatrix, layoutName, pairwiseMatrix, PAGES, textSizeClass } from "./support/matrix";
import { probeScript } from "./support/probe";

const ANCHORS = 200;
const HEIGHT = 800;
const matrix = process.env["S11_MATRIX"] === "full" ? fullMatrix() : pairwiseMatrix();

type Failure = { check: string; text: string; got: unknown; where?: unknown; anchor?: unknown };

for (const layout of matrix) {
  test(`exact anchors on ${layoutName(layout)}`, async ({ context }) => {
    test.setTimeout(180_000);
    const tab = await context.newPage();
    const cdp = await context.newCDPSession(tab);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: layout.width, height: HEIGHT, deviceScaleFactor: layout.dpr, mobile: false });
    await tab.goto(articleUrl(layout.page, layout.engine, layout.skin));
    expect(await tab.evaluate(() => [innerWidth, devicePixelRatio])).toEqual([layout.width, layout.dpr]);
    const size = textSizeClass(layout.skin, layout.textSize);
    if (size) {
      // As the reader's own setting would; the game never sets it.
      const set = await tab.evaluate(({ pattern, name }) => {
        const html = document.documentElement;
        const re = new RegExp(pattern);
        const had = [...html.classList].filter((c) => re.test(c));
        html.classList.remove(...had);
        html.classList.add(name);
        return had.length;
      }, { pattern: size.pattern.source, name: size.name });
      expect(set, "the skin's text-size class is on the page, to be replaced").toBe(1);
    }
    if (layout.skin === "minerva") {
      // The reader's "expand all sections" setting: below 640 px the mobile skin
      // collapses every section but the lead, and text in a collapsed section has no
      // layout to point at (the sampler would only reach the lead).
      const expanded = await tab.evaluate(() => {
        const html = document.documentElement;
        const had = html.classList.contains("mf-expand-sections-clientpref-0");
        html.classList.replace("mf-expand-sections-clientpref-0", "mf-expand-sections-clientpref-1");
        return had;
      });
      expect(expanded, "the mobile skin's expand-sections class is on the page, to be replaced").toBe(true);
    }
    await tab.addScriptTag({ content: await probeScript() });
    const result = await tab.evaluate(
      ([count, seed]) => {
        type Probe = { sample(n: number, s: number): { anchors: unknown[]; excluded: Record<string, number>; noSpans: number; unboxed: unknown[] }; check(a: unknown[]): { checked: number; failures: Failure[]; runEdges: number; formulas: number } };
        const p = (globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe;
        const { anchors, excluded, noSpans, unboxed } = p.sample(count, seed);
        return { ...p.check(anchors), excluded, noSpans, unboxed };
      },
      [ANCHORS, PAGES.indexOf(layout.page) + 1] as const,
    );
    console.log(`${layoutName(layout)}: excluded ${JSON.stringify(result.excluded)}, bidi run edges ${result.runEdges}, formulas ${result.formulas}`);
    const summary = result.failures.slice(0, 10).map((f) => `${f.check}: "${f.text}" ${JSON.stringify(f.got)} at ${JSON.stringify(f.where)} wanted ${JSON.stringify(f.anchor)}`);
    expect(overCeilings(result.excluded, MATRIX_MOST[`${layout.page}/${layout.engine}/${layout.skin}`]), "excluded characters over their ceilings (ruling 6)").toEqual([]);
    expect(result.unboxed, "characters with no box that aren't a defined exclusion").toEqual([]);
    expect(result.noSpans, "text blocks without spans (anchored by box, not by character)").toBe(0);
    expect(result.checked).toBe(ANCHORS);
    expect(summary, `${result.failures.length} of ${result.checked} anchors failed`).toEqual([]);
    await tab.close();
  });
}
