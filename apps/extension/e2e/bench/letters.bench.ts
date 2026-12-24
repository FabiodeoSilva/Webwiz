// B4 (docs/plans/P2.md): letter budgets. Real extension, real kicks (no scripted breaks),
// on the longest fixture: for each renderer, the drawn cap goes up through 30, 60, 120 and
// 200; at each, he kicks until the loose letters reach it, then frame time, our elements
// and memory are measured while he keeps kicking. The one-page report is written at the
// end (letters-report.ts). A measurement lane, never a gate: run it on the reference machine.
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { execFileSync } from "node:child_process";
import type { Page, Worker } from "@playwright/test";
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "../fixtures";
import { summarize } from "./debris-tape";
import { LOADS, RENDERERS, report, type Machine, type Point, type Renderer } from "./letters-report";

const LONG = [...manifest().pages.filter((p) => p.engine === "legacy")].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;
const URL = articleUrl(LONG);
/** Kicks per measuring window, and the longest wait for a load to be reached. */
const WINDOW_KICKS = 20, REACH_MS = 240_000;
/** Paragraphs he kicks along: tall ones within this far of the first (farther, and loose letters go home as the zone moves on). */
const SPAN_PX = 1500;

type Status = NonNullable<Awaited<ReturnType<typeof gameStatus>>>;
const status = async (sw: Worker): Promise<Status> => {
  const s = await gameStatus(sw, URL);
  if (!s?.playing) throw new Error("the game ended during the benchmark");
  return s;
};
const looseAtoms = (s: Status) => s.props.props.reduce((n, p) => n + p.atoms, 0);

type Spot = { x: number; y: number };
const paragraphs = (page: Page) => page.evaluate((span) => {
  const tall = [...document.querySelectorAll(".mw-parser-output p")].filter((p) => p.getBoundingClientRect().height > 120)
    .map((p) => { const r = p.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; });
  return tall.filter((q) => q.y - tall[0]!.y < span);
}, SPAN_PX);

/** One kick: every tenth, he's placed on the next paragraph (four spots along it); then a step, a kick, sometimes a jump. */
const kick = async (page: Page, sw: Worker, spots: readonly Spot[], i: number) => {
  if (i % 10 === 0) {
    const p = spots[Math.floor(i / 10) % spots.length]!;
    await page.evaluate((y) => scrollTo(0, y - 300), p.y);
    await gameCall(sw, URL, "placeWizard", { x: p.x + 30 + (Math.floor(i / 10) % 4) * 60, y: p.y + 60 - WIZARD.h });
    await page.waitForTimeout(300);
  }
  const key = i % 2 ? "ArrowRight" : "ArrowLeft";
  await page.keyboard.down(key);
  await page.waitForTimeout(60);
  await page.keyboard.up(key);
  await page.waitForTimeout(80);
  await page.keyboard.press("KeyX");
  if (i % 3 === 0) await page.keyboard.press("Space");
  await page.waitForTimeout(250);
};

type RafProbe = { stop(): number[] };
const startRaf = (page: Page) => page.evaluate(() => {
  const times: number[] = [];
  let frame = 0;
  const tick = (t: number) => { times.push(t); frame = requestAnimationFrame(tick); };
  frame = requestAnimationFrame(tick);
  (window as unknown as { __wwLettersRaf?: RafProbe }).__wwLettersRaf = { stop: () => { cancelAnimationFrame(frame); return times; } };
});
const stopRaf = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __wwLettersRaf?: RafProbe };
  const times = w.__wwLettersRaf?.stop() ?? [];
  delete w.__wwLettersRaf;
  return times.slice(1).map((t, i) => t - times[i]!);
});

const measure = async (page: Page, sw: Worker, renderer: Renderer): Promise<{ points: Point[]; restored: boolean }> => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(URL);
  const before = await serialize(page), looks = await pageLooks(page);
  await toggleGame(sw, URL);
  await expect.poll(async () => (await gameStatus(sw, URL))?.playing, { timeout: 20_000 }).toBe(true);
  if (renderer !== "dom") {
    expect(await gameCall(sw, URL, "setDebrisCanvas", renderer === "preview-canvas")).toBe(true);
    expect(await gameCall(sw, URL, "setPieceRenderer", renderer === "preview-body" ? "body" : renderer === "preview-bake" ? "bake" : "atom")).toBe(true);
  }
  const spots = await paragraphs(page);
  expect(spots.length).toBeGreaterThan(1);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.enable");
  const points: Point[] = [];
  let i = 0;
  // Warm-up, not measured: a visit to every paragraph, so the first window doesn't carry the
  // first scrolls and kicks (a one-off gap of 130–220 ms on a 4-core runner, not the letters).
  await gameCall(sw, URL, "setDrawnCap", LOADS[0]);
  while (i < spots.length * 10) await kick(page, sw, spots, i++);
  for (const load of LOADS) {
    await gameCall(sw, URL, "setDrawnCap", load);
    const deadline = Date.now() + REACH_MS;
    while (looseAtoms(await status(sw)) < 0.9 * load && Date.now() < deadline) await kick(page, sw, spots, i++);
    const reached = looseAtoms(await status(sw)) >= 0.9 * load;
    const begin = await status(sw);
    const atoms: number[] = [], elements: number[] = [], canvas: number[] = [];
    await startRaf(page);
    for (let k = 0; k < WINDOW_KICKS; k++) {
      await kick(page, sw, spots, i++);
      const s = await status(sw);
      atoms.push(looseAtoms(s));
      elements.push(s.layer.elements);
      canvas.push((s.props.debris?.canvasAtoms ?? 0) + (s.props.debris?.bakedAtoms ?? 0));
    }
    const gaps = await stopRaf(page);
    const end = await status(sw);
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    const rafGapMs = summarize(gaps);
    points.push({
      renderer, load, reached,
      atoms: { min: Math.min(...atoms), mean: atoms.reduce((n, x) => n + x, 0) / atoms.length, max: Math.max(...atoms) },
      fps: 1000 / rafGapMs.mean,
      gameFrameMs: summarize(end.perf.gameFrames.slice(begin.perf.gameFrames.length)),
      rafGapMs,
      layerElements: Math.max(...elements),
      heapMb: heap.usedSize / 1024 / 1024,
      domNodes: dom.nodes,
      canvasAtoms: Math.max(...canvas),
      rebuilds: (end.props.debris?.viewBuilds ?? 0) - (begin.props.debris?.viewBuilds ?? 0),
    });
    console.log(`${renderer} at ${load}: ${reached ? "" : "NOT REACHED, "}${Math.round(points.at(-1)!.atoms.mean)} loose letters, ${points.at(-1)!.fps.toFixed(1)} fps, game p95 ${points.at(-1)!.gameFrameMs.p95.toFixed(2)} ms`);
  }
  await cdp.detach();
  await toggleGame(sw, URL);
  await expect.poll(() => gameStatus(sw, URL)).toBeNull();
  return { points, restored: (await serialize(page)) === before && (await pageLooks(page)) === looks };
};

const chromeOf = (page: Page) => page.evaluate(() => /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "unknown");
const commit = () => { try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } };

test("B4: letter budgets, one renderer", async ({ context, serviceWorker }, info) => {
  test.setTimeout(30 * 60_000);
  const renderer = info.project.metadata["renderer"] as Renderer;
  const page = await context.newPage();
  const { points, restored } = await measure(page, serviceWorker, renderer);
  const machine: Machine = {
    cpu: cpus()[0]?.model ?? "unknown", logicalCores: cpus().length, totalMemoryGb: totalmem() / 1024 ** 3,
    os: `${platform()} ${release()}`, chrome: await chromeOf(page), commit: commit(), reference: process.env["WEBWIZ_REFERENCE"] === "1",
  };
  // Every renderer's results, and the report over all run so far in this lane (the projects run in order).
  const dir = info.project.outputDir;
  writeFileSync(`${dir}/letters-${renderer}.json`, JSON.stringify({ machine, points, restored }, null, 2));
  const done = RENDERERS.flatMap((r) => {
    try { return (JSON.parse(readFileSync(`${dir}/letters-${r}.json`, "utf8")) as { points: Point[] }).points; } catch { return []; }
  });
  writeFileSync(`${dir}/letters-report.md`, report(machine, done));
  console.log(`report: ${dir}/letters-report.md`);
  expect(restored).toBe(true); // dismissing restores the page, at every load
});
