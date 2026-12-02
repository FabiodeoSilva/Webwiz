// The layout scan (extension doc, Section 5.5) on captured Wikipedia pages, in
// real Chromium with Wikipedia's stylesheets.
import { manifest } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

type Platform = { x0: number; x1: number; y: number; blockId: number; charStart: number; charEnd: number; kind: string };
type Solid = { x: number; y: number; w: number; h: number };
type Level = { platforms: Platform[]; solids: Solid[]; width: number; height: number; contentEmPx: number };

const scanned = async (sw: Parameters<typeof gameStatus>[0], url: string) => {
  await expect.poll(async () => {
    const s = (await gameStatus(sw, url))?.scan;
    return s !== undefined && s.total > 0 && s.scanned === s.total;
  }, { timeout: 15_000 }).toBe(true);
  return (await gameCall<Level>(sw, url, "level")) as Level;
};

const byBlock = (platforms: Platform[]) => {
  const map = new Map<number, Platform[]>();
  for (const p of platforms) map.set(p.blockId, [...(map.get(p.blockId) ?? []), p]);
  return map;
};

const insideSolid = (p: Platform, solids: Solid[]) =>
  solids.some((s) => (p.x0 + p.x1) / 2 > s.x + 1 && (p.x0 + p.x1) / 2 < s.x + s.w - 1 && p.y > s.y + 1 && p.y < s.y + s.h - 1);

for (const page of manifest().pages) {
  test.describe(`layout scan on ${page.pageName}`, () => {
    test("preset B: one top-edge platform per text block, none inside solids", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName);
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url);
      await toggleGame(serviceWorker, url);
      const level = await scanned(serviceWorker, url);

      expect(level.platforms.length).toBeGreaterThan(15);
      expect(level.platforms.every((p) => p.kind === "block-top" && p.charStart === 0 && p.charEnd > 0)).toBe(true);
      expect(new Set(level.platforms.map((p) => p.blockId)).size).toBe(level.platforms.length);
      expect(level.platforms.filter((p) => insideSolid(p, level.solids))).toEqual([]);
      expect(level.contentEmPx).toBeGreaterThan(10);

      // Every platform lies inside the article's column.
      const col = await tab.evaluate(() => {
        const r = document.querySelector("#mw-content-text .mw-parser-output")!.getBoundingClientRect();
        return { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY };
      });
      for (const p of level.platforms) {
        expect(p.x0).toBeGreaterThanOrEqual(col.left - 1);
        expect(p.x1).toBeLessThanOrEqual(col.right + 1);
        expect(p.y).toBeGreaterThanOrEqual(col.top - 1);
        expect(p.y).toBeLessThanOrEqual(col.bottom + 1);
      }
    });

    test("preset A: line platforms with contiguous characters and sane spacing", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName);
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url);
      await toggleGame(serviceWorker, url);
      const blockLevel = await scanned(serviceWorker, url);
      await gameCall(serviceWorker, url, "setDensity", "A");
      await expect.poll(async () => (await gameStatus(serviceWorker, url))?.scan.density).toBe("A");
      const level = await scanned(serviceWorker, url);

      expect(level.platforms.every((p) => p.kind === "line")).toBe(true);
      expect(level.platforms.length).toBeGreaterThan(blockLevel.platforms.length * 1.5); // most blocks wrap
      expect(level.platforms.filter((p) => insideSolid(p, level.solids))).toEqual([]);
      for (const [blockId, lines] of byBlock(level.platforms)) {
        expect(lines[0]?.charStart, `block ${blockId}`).toBe(0);
        for (let i = 1; i < lines.length; i++) {
          const [prev, cur] = [lines[i - 1] as Platform, lines[i] as Platform];
          expect(cur.charStart, `block ${blockId} line ${i}`).toBe(prev.charEnd); // contiguous
          expect(cur.charStart).toBeGreaterThan(prev.charStart);
          const gap = cur.y - prev.y;
          expect(gap, `block ${blockId} line spacing`).toBeGreaterThan(12);
          expect(gap).toBeLessThan(60);
        }
      }
      // Characters per pixel are consistent across a block's full lines: boundaries are where the text breaks.
      for (const lines of byBlock(level.platforms).values()) {
        const widest = Math.max(...lines.map((l) => l.x1 - l.x0));
        const full = lines.slice(0, -1).filter((l) => l.x1 - l.x0 > widest * 0.9);
        if (full.length < 3) continue;
        const ratios = full.map((l) => (l.charEnd - l.charStart) / (l.x1 - l.x0)).sort((a, b) => a - b);
        const median = ratios[Math.floor(ratios.length / 2)] as number;
        for (const r of ratios) expect(Math.abs(r - median) / median).toBeLessThan(0.35);
      }
    });

    test("tables and figures are solids", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName);
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url);
      const expected = await tab.evaluate(() => {
        const root = document.querySelector("#mw-content-text .mw-parser-output")!;
        return Array.from(root.querySelectorAll("figure, table, pre")).filter((el) => {
          const r = el.getBoundingClientRect();
          return !el.parentElement?.closest("figure, table, pre") && r.width > 0 && r.height > 0;
        }).length;
      });
      await toggleGame(serviceWorker, url);
      const level = await scanned(serviceWorker, url);
      expect(level.solids.length).toBe(expected);
      expect(expected).toBeGreaterThan(0);
    });
  });
}

test("the scan stays near its per-frame budget on the longest page", async ({ context, serviceWorker }) => {
  const url = articleUrl("Photosynthesis");
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 1280, height: 800 });
  await tab.goto(url);
  await toggleGame(serviceWorker, url);
  await gameCall(serviceWorker, url, "setDensity", "A"); // the costliest preset
  await scanned(serviceWorker, url);
  const { maxStepMs } = (await gameStatus(serviceWorker, url))!.scan;
  console.log(`longest scan step on Photosynthesis, preset A: ${maxStepMs.toFixed(2)} ms`);
  expect(maxStepMs).toBeLessThan(8); // 2 ms budget, plus at most one block finishing
});
