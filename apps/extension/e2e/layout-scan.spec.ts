// The layout scan (extension doc, Section 5.5) on captured Wikipedia pages, in
// real Chromium with Wikipedia's stylesheets.
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

type Platform = { x0: number; x1: number; y: number; blockId: number; charStart: number; charEnd: number; kind: string };
type Solid = { x: number; y: number; w: number; h: number };
type Level = { platforms: Platform[]; solids: Solid[]; width: number; height: number; contentEmPx: number };

const scanned = async (sw: Parameters<typeof gameStatus>[0], url: string) => {
  await expect.poll(async () => {
    const s = (await gameStatus(sw, url))?.scan;
    return s !== undefined && s.total > 0 && s.scanned === s.total;
  }, { timeout: 20_000 }).toBe(true); // the whole page: seconds at the play budget on a slow machine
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

// Ruling 4 on the week 2 report: the unit of work is a line; up to 8 ms a frame
// before the game is playable, 2 ms during play. Checked as written: the 95th
// percentile of scan frames within the budget, and no frame over twice it. The
// frames of 8 summons are pooled: one summon of the longest fixture is playable
// after 6–7 frames (ruling 3), where a 95th percentile is just the slowest frame
// (clarification proposed with the week 2 rulings; the numbers are unchanged).
const LONGEST = [...manifest().pages].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;
const SUMMONS = 8;

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * 0.95) - 1)] as number;

test(`scan frames stay within budget on the longest fixture (${LONGEST}), over ${SUMMONS} summons`, async ({ context, serviceWorker }) => {
  test.setTimeout(300_000);
  const url = articleUrl(LONGEST);
  const loading: number[] = [];
  const playing: number[] = [];
  for (let i = 0; i < SUMMONS; i++) {
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.goto(url);
    await toggleGame(serviceWorker, url);
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 15_000 }).toBe(true);
    await scanned(serviceWorker, url);
    // Scanning during play: switch to the costliest preset, then reflow the page.
    await gameCall(serviceWorker, url, "setDensity", "A");
    await scanned(serviceWorker, url);
    await tab.setViewportSize({ width: 1000, height: 800 });
    await tab.waitForTimeout(400);
    await scanned(serviceWorker, url);
    const frames = (await gameStatus(serviceWorker, url))!.perf.scanFrames;
    loading.push(...frames.loading);
    playing.push(...frames.playing);
    await toggleGame(serviceWorker, url); // dismiss
    await tab.close();
  }

  const summary = (xs: number[]) => `${xs.length} frames, p95 ${p95(xs).toFixed(2)} ms, max ${Math.max(...xs).toFixed(2)} ms`;
  console.log(`${LONGEST} scan over ${SUMMONS} summons: before playable ${summary(loading)}; during play ${summary(playing)}`);
  expect(loading.length).toBeGreaterThanOrEqual(40);
  expect(playing.length).toBeGreaterThanOrEqual(100);
  expect(p95(loading)).toBeLessThanOrEqual(8);
  expect(Math.max(...loading)).toBeLessThanOrEqual(16);
  expect(p95(playing)).toBeLessThanOrEqual(2);
  expect(Math.max(...playing)).toBeLessThanOrEqual(4);
});

// Ruling 3 on the week 2 report: play starts once the viewport and one screen
// above and below are measured; the rest of the page joins while the wizard plays.
test(`play starts before the whole page is scanned, and the level grows (${LONGEST})`, async ({ context, serviceWorker }) => {
  const url = articleUrl(LONGEST);
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 1280, height: 800 });
  await tab.goto(url);
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 15_000 }).toBe(true);
  const first = (await gameStatus(serviceWorker, url))!;
  expect(first.growing).toBe(true);
  expect(first.scan.scanned).toBeLessThan(first.scan.total);
  try {
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.growing, { timeout: 15_000 }).toBe(false);
  } catch (e) {
    // Say why: still scanning, held, or restarting (the scan's progress and frame counts).
    const st = await gameStatus(serviceWorker, url);
    console.log("FIRST SCAN NOT DONE", JSON.stringify(st && { scan: st.scan, held: st.held, growing: st.growing, steps: st.steps, loadingFrames: st.perf.scanFrames.loading.length, playingFrames: st.perf.scanFrames.playing.length }));
    throw e;
  }
  const done = (await gameStatus(serviceWorker, url))!;
  expect(done.scan.scanned).toBe(done.scan.total);
  expect(done.held).toBe(false);
  console.log(`${LONGEST}: playable after ${done.perf.playableAfterMs?.toFixed(0)} ms with ${first.scan.scanned} of ${first.scan.total} blocks measured`);
});
