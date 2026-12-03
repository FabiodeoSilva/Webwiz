// Spike S11, geometry (ADR-020, decision 4): the adapters' exact anchors on captured
// pages in real Chromium, with Wikipedia's stylesheets. 200 seeded anchors per
// layout must pass all three checks: our round trip, the browser's own hit test,
// and resolving at high confidence. Pass bar: 100%. The full matrix (pages, widths,
// text sizes, skins, pixel ratios) arrives with 3c-5; this runs every full page at
// a desktop and a phone width.
import { manifest } from "@webwiz/test-fixtures";
import { rolldown } from "rolldown";
import { fileURLToPath } from "node:url";
import { articleUrl, expect, test } from "./fixtures";

const ANCHORS = 200;
const WIDTHS = [1280, 360];

let probe: string | undefined;
const probeScript = async () => {
  if (probe) return probe;
  const bundle = await rolldown({ input: fileURLToPath(new URL("./support/anchor-probe.ts", import.meta.url)), platform: "browser", logLevel: "silent" });
  const { output } = await bundle.generate({ format: "iife" });
  await bundle.close();
  probe = output[0].code;
  return probe;
};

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
          type Probe = { sample(n: number, s: number): { anchors: unknown[]; excluded: Record<string, number>; noSpans: number; unboxed: unknown[] }; check(a: unknown[]): { checked: number; failures: Failure[] } };
          const p = (globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe;
          const { anchors, excluded, noSpans, unboxed } = p.sample(count, seed);
          return { ...p.check(anchors), excluded, noSpans, unboxed };
        },
        [ANCHORS, width] as const,
      );
      // Reported, not gated: how many sampled characters were excluded, and why.
      console.log(`${page.pageName} (${page.engine}) ${width} px: excluded ${JSON.stringify(result.excluded)}`);
      const summary = result.failures.slice(0, 10).map((f) => `${f.check}: "${f.text}" ${JSON.stringify(f.got)} at ${JSON.stringify(f.where)}`);
      expect(result.unboxed, "characters with no box that aren't whitespace collapsed at a line wrap").toEqual([]);
      expect(result.noSpans, "text blocks without spans (anchored by box, not by character)").toBe(0);
      expect(result.checked).toBe(ANCHORS);
      expect(summary, `${result.failures.length} of ${result.checked} anchors failed`).toEqual([]);
    });
  }
}
