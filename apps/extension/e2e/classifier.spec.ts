// The minimal classifier (extension doc, Section 5.4.1; slice 3): on every full-page
// fixture, a grab lifts headings, images, links in paragraphs and single paragraph
// words, with the right text and a box around the point; and nothing at citation
// markers, edit links, the spaces between words, or outside the article.
import { manifest } from "@webwiz/test-fixtures";
import { articleUrl, expect, test } from "./fixtures";
import { wallClock } from "./wall-clock";
import { probeScript } from "./support/probe";

const PER_KIND = 12;

for (const page of manifest().pages) {
  test(`grab targets on ${page.pageName} (${page.engine})`, async ({ context }, info) => {
    test.skip(info.project.name !== "e2e", "classification doesn't depend on the authority's latency");
    test.setTimeout(120_000);
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.goto(articleUrl(page.pageName, page.engine));
    await tab.addScriptTag({ content: await probeScript("grab-probe.ts") });
    const result = await tab.evaluate(([n, seed]) => {
      type Probe = { run(n: number, s: number): { counts: Record<string, number>; skipped: Record<string, number>; failures: unknown[] } };
      return (globalThis as unknown as { __grabProbe: Probe }).__grabProbe.run(n, seed);
    }, [PER_KIND, 1] as const);
    console.log(`${page.pageName} (${page.engine}): checked ${JSON.stringify(result.counts)}, covered ${JSON.stringify(result.skipped)}`);
    expect(result.failures).toEqual([]);
    expect(result.counts["paragraph word"] ?? 0, "paragraph words checked").toBeGreaterThan(0);
  });
}

// S10's coverage gate (extension doc, Section 5.4.1; plan C): every element inside the
// article content is classified, with 0 errors; unknown elements become crates. The
// per-element time (at most 0.2 ms at p95) is wall-clock, asserted only in the nightly
// timing project (ADR-022, decision 3).
const MAX_P95_MS = 0.2;
type Coverage = { elements: number; classified: number; errors: string[]; kinds: Record<string, number>; unknownTags: Record<string, number>; p95: number; max: number };

for (const page of manifest().pages) {
  test(`classifier coverage on ${page.pageName} (${page.engine})`, { tag: "@timing" }, async ({ context, timing }, info) => {
    test.skip(info.project.name.startsWith("latency"), "classification doesn't depend on the authority's latency");
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.goto(articleUrl(page.pageName, page.engine));
    await tab.addScriptTag({ content: await probeScript("coverage-probe.ts") });
    const r = await tab.evaluate(() => (globalThis as unknown as { __coverageProbe: { run(): Coverage } }).__coverageProbe.run());
    console.log(
      `${page.pageName} (${page.engine}): ${r.classified} of ${r.elements} elements classified, p95 ${r.p95.toFixed(3)} ms, max ${r.max.toFixed(3)} ms; ` +
        `kinds ${JSON.stringify(r.kinds)}; unknown tags ${JSON.stringify(r.unknownTags)}`,
    );
    expect(r.errors).toEqual([]);
    expect(r.elements).toBeGreaterThan(100);
    expect(r.classified).toBe(r.elements);
    if (timing) wallClock("classification p95 ms", r.p95, { atMost: MAX_P95_MS }, "classification time per element, p95");
  });
}
