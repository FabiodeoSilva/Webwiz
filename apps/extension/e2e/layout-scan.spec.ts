// The layout scan (extension doc, Section 5.5) on captured Wikipedia pages, in
// real Chromium with Wikipedia's stylesheets.
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";
import { probeScript } from "./support/probe";

type Platform = { x0: number; x1: number; y: number; blockId: number; charStart: number; charEnd: number; kind: string };
type Solid = { x: number; y: number; w: number; h: number };
type Level = { platforms: Platform[]; solids: Solid[]; width: number; height: number; contentEmPx: number };

const scanned = async (sw: Parameters<typeof gameStatus>[0], url: string) => {
  await expect.poll(async () => {
    const s = (await gameStatus(sw, url))?.scan;
    return s !== undefined && s.complete;
  }, { timeout: 20_000 }).toBe(true); // the whole page: seconds at the play budget on a slow machine
  return (await gameCall<Level>(sw, url, "level")) as Level;
};

/** Blocks of the rest of the page are numbered from here (adapters' REST_BLOCK_BASE; ADR-024, decision 6). */
const REST_BLOCK_BASE = 1_000_000;
/** The article's own text: the column and line-order checks below are about it, not the page around it. */
const inArticle = (p: Platform) => p.blockId >= 0 && p.blockId < REST_BLOCK_BASE;

const byBlock = (platforms: Platform[]) => {
  const map = new Map<number, Platform[]>();
  for (const p of platforms) map.set(p.blockId, [...(map.get(p.blockId) ?? []), p]);
  return map;
};

/** East Asian wide and fullwidth characters (Unicode's East_Asian_Width W and F), the common ranges. */
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}]/u;
/** A string's display width: wide characters count 2, others 1 (per code point). */
const displayWidth = (text: string) => [...text].reduce((w, c) => w + (WIDE.test(c) ? 2 : 1), 0);

const insideSolid = (p: Platform, solids: Solid[]) =>
  solids.some((s) => (p.x0 + p.x1) / 2 > s.x + 1 && (p.x0 + p.x1) / 2 < s.x + s.w - 1 && p.y > s.y + 1 && p.y < s.y + s.h - 1);

for (const page of manifest().pages) {
  test.describe(`layout scan on ${page.pageName} (${page.engine})`, () => {
    test("preset B (tag-based geometry): one top-edge platform per text block, none inside solids", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName, page.engine);
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url);
      await toggleGame(serviceWorker, url);
      await scanned(serviceWorker, url);
      await gameCall(serviceWorker, url, "setDensity", "B");
      await expect.poll(async () => (await gameStatus(serviceWorker, url))?.scan.density).toBe("B");
      const level = await scanned(serviceWorker, url);

      expect(level.platforms.length).toBeGreaterThan(15);
      expect(level.platforms.every((p) => p.kind === "block-top" && p.charStart === 0 && p.charEnd > 0)).toBe(true);
      expect(new Set(level.platforms.map((p) => p.blockId)).size).toBe(level.platforms.length);
      expect(level.platforms.filter((p) => insideSolid(p, level.solids))).toEqual([]);
      expect(level.contentEmPx).toBeGreaterThan(10);

      // Every platform of the article's text lies inside its column (the rest of the page has its own).
      const col = await tab.evaluate(() => {
        const r = document.querySelector("#mw-content-text .mw-parser-output")!.getBoundingClientRect();
        return { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY };
      });
      expect(level.platforms.some((p) => !inArticle(p)), "the rest of the page is scanned too").toBe(true);
      for (const p of level.platforms.filter(inArticle)) {
        expect(p.x0).toBeGreaterThanOrEqual(col.left - 1);
        expect(p.x1).toBeLessThanOrEqual(col.right + 1);
        expect(p.y).toBeGreaterThanOrEqual(col.top - 1);
        expect(p.y).toBeLessThanOrEqual(col.bottom + 1);
      }
    });

    test("preset A (visible surfaces, the default): line platforms with contiguous characters and sane spacing", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName, page.engine);
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url);
      await toggleGame(serviceWorker, url);
      expect((await gameStatus(serviceWorker, url))?.scan.density).toBe("A");
      const scannedA = await scanned(serviceWorker, url);
      // Thin drawn lines are one-way rules (ADR-023, decision 4): no characters, checked here and set aside.
      const rules = scannedA.platforms.filter((p) => p.kind === "rule");
      expect(rules.every((p) => p.blockId === -1 && p.charStart === 0 && p.charEnd === 0 && p.x1 > p.x0)).toBe(true);
      const lines_ = scannedA.platforms.filter((p) => p.kind !== "rule");
      expect(lines_.filter((p) => insideSolid(p, scannedA.solids))).toEqual([]);
      // The line checks are about the article's text; the page around it has its own layout.
      const level = { ...scannedA, platforms: lines_.filter(inArticle) };
      await gameCall(serviceWorker, url, "setDensity", "B");
      await expect.poll(async () => (await gameStatus(serviceWorker, url))?.scan.density).toBe("B");
      const blockLevel = await scanned(serviceWorker, url).then((l) => ({ ...l, platforms: l.platforms.filter(inArticle) }));

      expect(level.platforms.every((p) => p.kind === "line")).toBe(true);
      // Every block has at least one line; some wrap (a list page's items are mostly one line each).
      expect(level.platforms.length).toBeGreaterThanOrEqual(blockLevel.platforms.length);
      expect(Math.max(...[...byBlock(level.platforms).values()].map((l) => l.length))).toBeGreaterThanOrEqual(3);
      expect(level.platforms.filter((p) => insideSolid(p, level.solids))).toEqual([]);
      for (const [blockId, all] of byBlock(level.platforms)) {
        // A line an inline image cuts keeps both sides, with the same characters: one per line here.
        const lines = all.filter((p, i) => i === 0 || p.charStart !== all[i - 1]!.charStart);
        // From the block's start, unless a solid covers its first surface or that text is placed off the page.
        expect(lines[0]?.charStart, `block ${blockId}`).toBeGreaterThanOrEqual(0);
        for (let i = 1; i < lines.length; i++) {
          const [prev, cur] = [lines[i - 1] as Platform, lines[i] as Platform];
          // Contiguous, except where a solid covers a whole surface (an image over a formula): then in order.
          expect(cur.charStart, `block ${blockId} line ${i}`).toBeGreaterThanOrEqual(prev.charEnd);
          expect(cur.charStart).toBeGreaterThan(prev.charStart);
          const gap = cur.y - prev.y;
          // Down to the next line, or up to the head of the next column (reference lists).
          // No upper bound: a block's own lines can have nested blocks between them.
          // Side by side on one line: text with a gap (a table row's label and value) has a surface each.
          // Cells side by side: the next cell's first surface is to the right, higher or lower.
          if (cur.x0 >= prev.x1 - 1) continue;
          if (gap < 0) expect(cur.x0, `block ${blockId} line ${i}: up, so into the next column`).toBeGreaterThan(prev.x0 + 100);
          else expect(gap, `block ${blockId} line spacing`).toBeGreaterThan(12);
        }
      }
      // Characters per pixel are consistent across a block's full lines: boundaries are where the text
      // breaks. A prose check: on pages with MathML it doesn't hold (each MathML element adds a space
      // under ADR-001's spacing rule), so those pages skip it.
      // Line length is in display-width units, where an East Asian wide character (a
      // Chinese character, say) counts as 2 (owner ruling, week 4): it's about twice
      // as wide as a Latin letter.
      await tab.addScriptTag({ content: await probeScript() });
      const texts = await tab.evaluate(() => (globalThis as unknown as { __anchorProbe: { blockTexts(): string[] } }).__anchorProbe.blockTexts());
      if (!pageHtml(page).includes("<math")) for (const [blockId, all] of byBlock(level.platforms)) {
        const lines = all.filter((p, i) => i === 0 || p.charStart !== all[i - 1]!.charStart);
        const widest = Math.max(...lines.map((l) => l.x1 - l.x0));
        const full = lines.slice(0, -1).filter((l) => l.x1 - l.x0 > widest * 0.9);
        if (full.length < 3) continue;
        const text = texts[blockId] ?? "";
        const ratios = full.map((l) => displayWidth(text.slice(l.charStart, l.charEnd)) / (l.x1 - l.x0)).sort((a, b) => a - b);
        const median = ratios[Math.floor(ratios.length / 2)] as number;
        for (const r of ratios) expect(Math.abs(r - median) / median).toBeLessThan(0.35);
      }
    });

    test("preset B (tag-based geometry): tables and figures are solids", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName, page.engine);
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
      await scanned(serviceWorker, url);
      await gameCall(serviceWorker, url, "setDensity", "B");
      await expect.poll(async () => (await gameStatus(serviceWorker, url))?.scan.density).toBe("B");
      const level = await scanned(serviceWorker, url);
      expect(level.solids.length).toBe(expected);
      expect(expected).toBeGreaterThan(0);
    });

    test("preset A (visible surfaces): images are solids, drawn frames' top edges are rules, and text inside tables has lines", async ({ context, serviceWorker }) => {
      const url = articleUrl(page.pageName, page.engine);
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url);
      await toggleGame(serviceWorker, url);
      const level = await scanned(serviceWorker, url);
      const drawn = await tab.evaluate(() => {
        const root = document.querySelector("#mw-content-text .mw-parser-output")!;
        const box = (el: Element) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
        };
        const images = [...root.querySelectorAll("img")].filter((el) => el.getBoundingClientRect().width > 0).map(box);
        // Tables with a visible top border and text: their frame.
        const framed = [...root.querySelectorAll("table")].filter((el) => {
          const cs = getComputedStyle(el);
          return el.getBoundingClientRect().width > 0 && cs.borderTopStyle !== "none" && parseFloat(cs.borderTopWidth) > 0 && (el.textContent ?? "").trim() !== "";
        }).map(box);
        // Text the reading excludes (maintenance notices, navigation boxes, collapsed content: normalization's skip list) has no lines.
        const excluded = ".navbox, .vertical-navbox, .ambox, .metadata, .mw-collapsed, .collapsed, .nomobile, .toc, .reference, .mw-editsection";
        // A cell's own text, without what the reading skips inside it (citation markers, styles): read from a detached copy.
        const ownText = (el: Element) => {
          const copy = el.cloneNode(true) as Element;
          for (const n of copy.querySelectorAll(`${excluded}, style, script`)) n.remove();
          return (copy.textContent ?? "").trim();
        };
        const tableText = [...root.querySelectorAll("td, th")].filter((el) => el.getBoundingClientRect().width > 0 && !el.closest(excluded) && ownText(el).length > 3).map(box);
        return { images, framed, tableText };
      });
      const near = (a: number, b: number) => Math.abs(a - b) <= 1;
      const missing = drawn.images.filter((i) => !level.solids.some((s) => near(s.x, i.x) && near(s.y, i.y) && near(s.w, i.w) && near(s.h, i.h)));
      expect(missing, "images without a solid").toEqual([]);
      for (const t of drawn.framed) {
        expect(level.platforms.some((p) => p.kind === "rule" && near(p.y, t.y) && p.x0 <= t.x + 1 && p.x1 >= t.x + t.w - 1), `a rule along the top of the table at ${t.x},${t.y}`).toBe(true);
      }
      if (drawn.tableText.length > 0) {
        const inCells = drawn.tableText.filter((c) => level.platforms.some((p) => p.kind === "line" && p.y >= c.y - 1 && p.y <= c.y + c.h + 1 && p.x0 >= c.x - 1 && p.x1 <= c.x + c.w + 1));
        expect(inCells.length / drawn.tableText.length, "table cells with text that have a line").toBeGreaterThan(0.9);
      }
      // No solid where nothing is drawn: no solid is a whole paragraph.
      const paragraphs = await tab.evaluate(() => [...document.querySelectorAll("#mw-content-text .mw-parser-output p")].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
      }));
      expect(level.solids.filter((s) => paragraphs.some((p) => near(s.x, p.x) && near(s.y, p.y) && near(s.w, p.w) && near(s.h, p.h) && p.h > 4))).toEqual([]);
    });
  });
}

// Ruling 4 on the week 2 report: the unit of work is a line; up to 8 ms a frame
// before the game is playable, 2 ms during play. Checked as written: the 95th
// percentile of scan frames within the budget, and no frame over twice it. The
// frames of 8 summons are pooled: one summon of the longest fixture is playable
// after 6–7 frames (ruling 3), where a 95th percentile is just the slowest frame
// (clarification proposed with the week 2 rulings; the numbers are unchanged).
const LONGEST = [...manifest().pages.filter((p) => p.engine === "legacy")].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;
// Ruling 1 on the week 3 report: at least 60 loading frames and 1,000 play frames; enough
// for the counted checks every lane asserts. Answer 5 on the week 6 report, for the
// wall-clock percentiles (the nightly `timing` project): pool summons until the play p99
// is stable, not rerun the job. At least 3,000 play frames, then stop once the running
// play p99 after each of the last 3 summons lies within ±0.1 ms (a spread of at most
// 0.2 ms). If it hasn't settled by 40 summons, the test fails: the sample is too noisy to
// judge, which is a finding, not a pass. The 4 ms cap is unchanged.
const MIN_LOADING_FRAMES = 60;
const MIN_PLAYING_FRAMES = 1_000;
const MAX_SUMMONS = 20;
const TIMING_MIN_PLAYING_FRAMES = 3_000;
const STABLE_SUMMONS = 3;
const STABLE_SPREAD_MS = 0.2;
const TIMING_MAX_SUMMONS = 40;
// ADR-017 and its amendment 1: the scan's own work per frame, counted the same on every
// machine (the hard check of ruling 2): layout reads and elements walked, not "units"
// (a block placement and a line measurement differ ~100x in cost). Calibrated on the
// longest fixture with a 2x margin; a new longest fixture recalibrates in its own PR.
// Most seen on United States (4 summons x 2 runs): before playable 1,066 reads and 1,994 elements;
// during play 395 reads and 0 elements (text is read during play only after a content change,
// which this test doesn't make: that cap is the loading one scaled to the 1.5 ms play plan).
const WORK_CAP = { loading: { layoutReads: 2_200, elementsWalked: 4_000 }, playing: { layoutReads: 800, elementsWalked: 1_000 } };

const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * q) - 1)] as number;

test(`scan frames stay within budget on the longest fixture (${LONGEST}), pooled over summons`, { tag: "@timing" }, async ({ context, serviceWorker, timing }) => {
  test.setTimeout(timing ? 1_200_000 : 600_000);
  const url = articleUrl(LONGEST);
  const loading: number[] = [];
  const playing: number[] = [];
  const work = { loading: { units: 0, layoutReads: 0, elementsWalked: 0 }, playing: { units: 0, layoutReads: 0, elementsWalked: 0 } };
  let summons = 0;
  const minPlaying = timing ? TIMING_MIN_PLAYING_FRAMES : MIN_PLAYING_FRAMES;
  const maxSummons = timing ? TIMING_MAX_SUMMONS : MAX_SUMMONS;
  const runningP99: number[] = []; // the pooled play p99 after each summon
  const settled = () => {
    const last = runningP99.slice(-STABLE_SUMMONS);
    return last.length === STABLE_SUMMONS && Math.max(...last) - Math.min(...last) <= STABLE_SPREAD_MS;
  };
  const enough = () => loading.length >= MIN_LOADING_FRAMES && playing.length >= minPlaying && (!timing || settled());
  while (!enough() && summons < maxSummons) {
    summons++;
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.goto(url);
    await toggleGame(serviceWorker, url);
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 15_000 }).toBe(true);
    await scanned(serviceWorker, url);
    // No deliberate trigger so far: the first scan restarted at most twice (the ruling 3 stall watch).
    expect((await gameStatus(serviceWorker, url))!.rescans.restarts).toBeLessThanOrEqual(2);
    // Scanning during play: switch to the costliest preset, then reflow the page.
    await gameCall(serviceWorker, url, "setDensity", "A");
    await scanned(serviceWorker, url);
    await tab.setViewportSize({ width: 1000, height: 800 });
    await tab.waitForTimeout(400);
    await scanned(serviceWorker, url);
    const st = (await gameStatus(serviceWorker, url))!;
    expect(st.rescans.restarts).toBeLessThanOrEqual(3); // the resize: one more
    loading.push(...st.perf.scanFrames.loading);
    playing.push(...st.perf.scanFrames.playing);
    for (const phase of ["loading", "playing"] as const) {
      work[phase].units = Math.max(work[phase].units, st.perf.maxScanWork[phase].units);
      work[phase].layoutReads = Math.max(work[phase].layoutReads, st.perf.maxScanWork[phase].layoutReads);
      work[phase].elementsWalked = Math.max(work[phase].elementsWalked, st.perf.maxScanWork[phase].elementsWalked);
    }
    if (playing.length > 0) runningP99.push(pct(playing, 0.99));
    await toggleGame(serviceWorker, url); // dismiss
    await tab.close();
  }

  const summary = (xs: number[]) => `${xs.length} frames, p95 ${pct(xs, 0.95).toFixed(2)} ms, p99 ${pct(xs, 0.99).toFixed(2)} ms, max ${Math.max(...xs).toFixed(2)} ms`;
  console.log(`${LONGEST} scan over ${summons} summons: before playable ${summary(loading)}; during play ${summary(playing)}; running play p99 ${runningP99.map((x) => x.toFixed(2)).join(", ")} ms; most work in a frame ${JSON.stringify(work)}`);
  expect(loading.length).toBeGreaterThanOrEqual(MIN_LOADING_FRAMES);
  expect(playing.length).toBeGreaterThanOrEqual(minPlaying);
  // Wall clock (ruling 4; ruling 2 on the week 3 report): nightly and on the reference
  // machine only (ADR-022, decision 3). The work caps below run every time.
  if (timing) {
    expect(settled(), `play p99 didn't settle within ±${STABLE_SPREAD_MS / 2} ms over ${STABLE_SUMMONS} summons in ${TIMING_MAX_SUMMONS}`).toBe(true);
    expect(pct(loading, 0.95)).toBeLessThanOrEqual(8);
    expect(Math.max(...loading)).toBeLessThanOrEqual(16);
    expect(pct(playing, 0.95)).toBeLessThanOrEqual(2);
    expect(pct(playing, 0.99)).toBeLessThanOrEqual(4);
  }
  // The scan's own work, every frame (ADR-017).
  for (const phase of ["loading", "playing"] as const) {
    expect(work[phase].layoutReads, `${phase} layout reads`).toBeLessThanOrEqual(WORK_CAP[phase].layoutReads);
    expect(work[phase].elementsWalked, `${phase} elements walked`).toBeLessThanOrEqual(WORK_CAP[phase].elementsWalked);
  }
});

// The ruling 3 stall (week 3): on a slow machine the play-frame plan once shrank below
// zero and the first scan of Photosynthesis took 18-44 s at a 4x CPU slowdown.
// Pinned to Photosynthesis, where the stall was found (18-44 s, against 4-6 s now): on a
// larger page the time grows with the page, which is not what this checks.
test("the first scan finishes on a 4x slower CPU (Photosynthesis)", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const url = articleUrl("Photosynthesis");
  const tab = await context.newPage();
  await (await context.newCDPSession(tab)).send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await tab.setViewportSize({ width: 1280, height: 800 });
  await tab.goto(url);
  const t0 = Date.now();
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.growing, { timeout: 15_000 }).toBe(false);
  const st = (await gameStatus(serviceWorker, url))!;
  console.log(`Photosynthesis at 4x slower: first scan complete after ${Date.now() - t0} ms, ${st.rescans.restarts} restarts`);
  expect(st.rescans.restarts).toBeLessThanOrEqual(2);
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
