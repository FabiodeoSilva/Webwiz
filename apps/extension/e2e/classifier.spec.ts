// The minimal classifier (extension doc, Section 5.4.1; slice 3): on every full-page
// fixture, a grab lifts headings, images, links in paragraphs and single paragraph
// words, with the right text and a box around the point; and nothing at citation
// markers, edit links, the spaces between words, or outside the article.
import { manifest } from "@webwiz/test-fixtures";
import { articleUrl, expect, test } from "./fixtures";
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
