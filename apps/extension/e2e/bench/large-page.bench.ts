// P2 C2 (docs/plans/P2.md): large pages. The release (p1) game on the three longest
// fixtures: summon to playable (the median of five summons), then two measured windows,
// a tour of the whole page and heavy damage along one stretch of it, each against the
// proposed targets (large-page-report.ts). A measurement lane, never a gate: run it on the
// reference machine. Dismissing must restore the page byte-identical.
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { execFileSync } from "node:child_process";
import type { Page, Worker } from "@playwright/test";
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "../fixtures";
import { summarize } from "./debris-tape";
import { gateFailures, report, TARGETS, type LongGap, type Machine, type Phase, type Playable, type Run } from "./large-page-report";

/** The three longest legacy fixtures. */
export const FIXTURES = [...manifest().pages.filter((p) => p.engine === "legacy")]
  .sort((a, b) => pageHtml(b).length - pageHtml(a).length).slice(0, 3).map((p) => p.pageName);
const SUMMONS = 5;
/** Paragraphs the tour visits, spread over the whole page; kicks in the damage window, along paragraphs within SPAN_PX of the first. */
const TOUR_STOPS = 12, DAMAGE_KICKS = 60, SPAN_PX = 1500;

type Status = NonNullable<Awaited<ReturnType<typeof gameStatus>>>;
type Spot = { x: number; y: number };
const tallParagraphs = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll(".mw-parser-output p")].filter((p) => p.getBoundingClientRect().height > 120)
    .map((p) => { const r = p.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; }));

/** The driver's current step, for the long-gap table: read by the frame probe, never by the game. */
const step = (page: Page, label: string) => page.evaluate((l) => { (window as unknown as { __wwLargeStep?: string }).__wwLargeStep = l; }, label);
const placeOn = async (page: Page, sw: Worker, url: string, p: Spot, dx: number, n: number) => {
  await step(page, `${n}: scroll`);
  await page.evaluate((y) => scrollTo(0, y - 300), p.y);
  await step(page, `${n}: place`);
  await gameCall(sw, url, "placeWizard", { x: p.x + 30 + dx, y: p.y + 60 - WIZARD.h });
  await step(page, `${n}: settle`);
  await page.waitForTimeout(300);
};
const tap = async (page: Page, key: string, ms: number) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
};

/** The tour: on each stop, a run right with a jump, then a run back. */
const tour = async (page: Page, sw: Worker, url: string, stops: readonly Spot[]) => {
  for (const [k, p] of stops.entries()) {
    await placeOn(page, sw, url, p, 0, k + 1);
    await step(page, `${k + 1}: run`);
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(250);
    await step(page, `${k + 1}: jump`);
    await page.keyboard.press("Space");
    await page.waitForTimeout(450);
    await page.keyboard.up("ArrowRight");
    await step(page, `${k + 1}: run back`);
    await tap(page, "ArrowLeft", 400);
    await page.waitForTimeout(200);
  }
};
/** Damage: B4's driver (letters.bench.ts), every tenth kick on the next paragraph. */
const damage = async (page: Page, sw: Worker, url: string, spots: readonly Spot[], kicks: number) => {
  for (let i = 0; i < kicks; i++) {
    if (i % 10 === 0) await placeOn(page, sw, url, spots[Math.floor(i / 10) % spots.length]!, (Math.floor(i / 10) % 4) * 60, i / 10 + 1);
    await step(page, `kick ${i + 1}`);
    await tap(page, i % 2 ? "ArrowRight" : "ArrowLeft", 60);
    await page.waitForTimeout(80);
    await page.keyboard.press("KeyX");
    if (i % 3 === 0) await page.keyboard.press("Space");
    await page.waitForTimeout(250);
  }
};

type Frame = { start: number; end: number; layoutMs: number; scripts: { file: string; ms: number }[] };
type RafProbe = { stop(): { times: number[]; steps: string[]; frames: Frame[] } };
/**
 * Frames between paints, the driver's step at each, and Chrome's long animation frames
 * (over 50 ms) with their scripts by file: ours by name, anything else as "page".
 */
const startRaf = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __wwLargeRaf?: RafProbe; __wwLargeStep?: string };
  const times: number[] = [], steps: string[] = [], frames: Frame[] = [];
  let frame = 0;
  const tick = (t: number) => { times.push(t); steps.push(w.__wwLargeStep ?? ""); frame = requestAnimationFrame(tick); };
  frame = requestAnimationFrame(tick);
  type Script = { sourceURL: string; duration: number };
  type Loaf = PerformanceEntry & { styleAndLayoutStart: number; scripts: Script[] };
  const file = (u: string) => (u.startsWith("chrome-extension:") ? u.slice(u.lastIndexOf("/") + 1) || "extension" : "page");
  const observer = new PerformanceObserver((list) => {
    for (const e of list.getEntries() as Loaf[]) {
      const end = e.startTime + e.duration;
      const byFile = new Map<string, number>();
      for (const x of e.scripts) byFile.set(file(x.sourceURL), (byFile.get(file(x.sourceURL)) ?? 0) + x.duration);
      frames.push({ start: e.startTime, end, layoutMs: e.styleAndLayoutStart > 0 ? end - e.styleAndLayoutStart : 0, scripts: [...byFile].map(([f, ms]) => ({ file: f, ms })).sort((a, b) => b.ms - a.ms) });
    }
  });
  observer.observe({ type: "long-animation-frame", buffered: false });
  w.__wwLargeRaf = { stop: () => { cancelAnimationFrame(frame); observer.disconnect(); return { times, steps, frames }; } };
});
const stopRaf = async (page: Page): Promise<{ gaps: number[]; longGaps: LongGap[] }> => {
  const { times, steps, frames } = await page.evaluate(() => {
    const w = window as unknown as { __wwLargeRaf?: RafProbe };
    const got = w.__wwLargeRaf?.stop() ?? { times: [], steps: [], frames: [] };
    delete w.__wwLargeRaf;
    return got;
  });
  const gaps = times.slice(1).map((t, i) => t - times[i]!);
  const longGaps = gaps.flatMap((ms, i): LongGap[] => {
    if (ms <= TARGETS.longestGapMs) return [];
    const from = times[i]!, to = times[i + 1]!;
    // The longest of Chrome's long frames inside this gap, if it reported one.
    const inside = frames.filter((f) => f.start < to && f.end > from).sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
    return [{ ms, step: steps[i]!, ...(inside ? { frame: { ms: inside.end - inside.start, layoutMs: inside.layoutMs, scripts: inside.scripts } } : {}) }];
  });
  return { gaps, longGaps };
};

const playing = async (sw: Worker, url: string): Promise<Status> => {
  const s = await gameStatus(sw, url);
  if (!s?.playing) throw new Error("the game ended during the benchmark");
  return s;
};
/** One measured window: frames between paints, and the game's and pre-paint work in the frames it covered. */
const window_ = async (page: Page, sw: Worker, url: string, fixture: string, phase: Phase, drive: () => Promise<void>): Promise<Run> => {
  const begin = await playing(sw, url);
  let elements = begin.layer.elements;
  await startRaf(page);
  await drive();
  const { gaps, longGaps } = await stopRaf(page);
  const end = await playing(sw, url);
  elements = Math.max(elements, end.layer.elements);
  const rafGapMs = summarize(gaps);
  return {
    fixture, phase, fps: 1000 / rafGapMs.mean, rafGapMs,
    gameFrameMs: summarize(end.perf.gameFrames.slice(begin.perf.gameFrames.length)),
    prePaintMs: summarize(end.perf.layoutFrames.slice(begin.perf.layoutFrames.length)),
    looseAtoms: end.props.props.reduce((n, p) => n + p.atoms, 0),
    layerElements: elements,
    longGaps,
  };
};

const summon = async (page: Page, sw: Worker, url: string) => {
  await page.goto(url);
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.perf.playableAfterMs ?? null, { timeout: 20_000 }).not.toBeNull();
};
const dismiss = async (sw: Worker, url: string) => {
  await toggleGame(sw, url);
  await expect.poll(() => gameStatus(sw, url)).toBeNull();
};

const measure = async (page: Page, sw: Worker, fixture: string): Promise<{ playable: Playable; runs: Run[]; restored: boolean }> => {
  const url = articleUrl(fixture);
  await page.setViewportSize({ width: 1280, height: 800 });
  const times: number[] = [];
  for (let i = 0; i < SUMMONS; i++) {
    await summon(page, sw, url);
    times.push((await gameStatus(sw, url))!.perf.playableAfterMs!);
    if (i < SUMMONS - 1) await dismiss(sw, url);
  }
  // The last summon stays for play; the page as it was before it, for the restore check.
  await dismiss(sw, url);
  await page.goto(url);
  const before = await serialize(page), looks = await pageLooks(page);
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.playing, { timeout: 20_000 }).toBe(true);
  const all = await tallParagraphs(page);
  expect(all.length).toBeGreaterThan(1);
  const stops = Array.from({ length: Math.min(TOUR_STOPS, all.length) }, (_, k) => all[Math.round((k * (all.length - 1)) / Math.max(1, Math.min(TOUR_STOPS, all.length) - 1))]!);
  const near = all.filter((q) => q.y - all[0]!.y < SPAN_PX);
  // Warm-up, not measured: one pass of the tour (first scrolls and the first kicks carry one-off costs).
  await tour(page, sw, url, stops);
  await damage(page, sw, url, near, near.length * 2);
  const runs = [
    await window_(page, sw, url, fixture, "tour", () => tour(page, sw, url, stops)),
    await window_(page, sw, url, fixture, "damage", () => damage(page, sw, url, near, DAMAGE_KICKS)),
  ];
  await dismiss(sw, url);
  const sorted = [...times].sort((a, b) => a - b);
  return { playable: { fixture, times, medianMs: sorted[Math.floor(sorted.length / 2)]! }, runs, restored: (await serialize(page)) === before && (await pageLooks(page)) === looks };
};

const chromeOf = (page: Page) => page.evaluate(() => /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "unknown");
const commit = () => { try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } };

for (const fixture of FIXTURES) {
  test(`C2: large page, ${fixture}`, async ({ context, serviceWorker }, info) => {
    test.setTimeout(20 * 60_000);
    const page = await context.newPage();
    const { playable, runs, restored } = await measure(page, serviceWorker, fixture);
    for (const r of runs) console.log(`${fixture} ${r.phase}: ${r.fps.toFixed(1)} fps, game p95 ${r.gameFrameMs.p95.toFixed(2)} ms, pre-paint p95 ${r.prePaintMs.p95.toFixed(2)} ms, longest gap ${r.rafGapMs.max.toFixed(0)} ms`);
    console.log(`${fixture}: playable median ${playable.medianMs.toFixed(0)} ms`);
    const machine: Machine = {
      cpu: cpus()[0]?.model ?? "unknown", logicalCores: cpus().length, totalMemoryGb: totalmem() / 1024 ** 3,
      os: `${platform()} ${release()}`, chrome: await chromeOf(page), commit: commit(), reference: process.env["WEBWIZ_REFERENCE"] === "1",
    };
    // Every fixture's results, and the report over all fixtures run so far in this lane (the tests run in order).
    const dir = info.project.outputDir;
    writeFileSync(`${dir}/large-${fixture}.json`, JSON.stringify({ machine, playable, runs, restored }, null, 2));
    const done = FIXTURES.flatMap((f) => {
      try { return [JSON.parse(readFileSync(`${dir}/large-${f}.json`, "utf8")) as { playable: Playable; runs: Run[] }]; } catch { return []; }
    });
    writeFileSync(`${dir}/large-page-report.md`, report(machine, done.map((d) => d.playable), done.flatMap((d) => d.runs)));
    console.log(`report: ${dir}/large-page-report.md`);
    expect(restored).toBe(true); // dismissing restores the page after heavy damage
    // The gate (owner decision 3): on the longest fixture, every target, when asked for.
    if (process.env["WEBWIZ_GATE"] === "1" && fixture === FIXTURES[0]) expect(gateFailures(fixture, [playable], runs), report(machine, [playable], runs)).toEqual([]);
  });
}
