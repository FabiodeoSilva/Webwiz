// Real extension workload, executed in a separate one-worker measurement lane.
// The same input tape is used in both modes, but rAF/input delivery can diverge;
// do not compare times as matched physics if the observed fragment loads differ.
import { writeFileSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import type { Page, Worker } from "@playwright/test";
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame } from "../fixtures";
import { summarize, ratio, type Mode } from "./debris-tape";
import { captureTrace, traceReport } from "./trace";

const machine = { arch: arch(), os: platform(), release: release(), cpu: cpus()[0]?.model ?? "unknown", logicalCores: cpus().length, totalMemoryBytes: totalmem(), commit: process.env["GITHUB_SHA"] ?? null };
const LONG = [...manifest().pages.filter((p) => p.engine === "legacy")].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;
const GAME_URL = articleUrl(LONG);
const ROUNDS = 40;
type Status = NonNullable<Awaited<ReturnType<typeof gameStatus>>>;
const status = async (sw: Worker): Promise<Status> => {
  const s = await gameStatus(sw, GAME_URL);
  if (!s?.playing) throw new Error("game ended during benchmark");
  return s;
};
const observe = (s: Status) => ({
  looseAtoms: s.props.props.reduce((n, p) => n + p.atoms, 0),
  looseBodies: s.props.pieces.loose,
  attachedAtoms: s.props.pieces.live,
  // P1's word fixtures: one fixture per attached/loose atom, not total solver fixtures.
  wordFixtures: s.props.pieces.live + s.props.props.reduce((n, p) => n + p.atoms, 0),
  freed: s.props.pieces.freed, healed: s.props.pieces.healed, aborted: s.props.pieces.aborted,
  canvasAtoms: s.props.debris.canvasAtoms, domAtoms: s.props.debris.domAtoms,
  backingPixels: s.props.debris.backingPixels, layerElements: s.layer.elements,
  pooledHoles: s.props.holes.pooledHoles, pooledRects: s.props.holes.pooledRects,
});
const scene = (page: Page) => page.evaluate(() => {
  const p = [...document.querySelectorAll(".mw-parser-output p")].find((el) => el.getBoundingClientRect().height > 140 && el.previousElementSibling?.localName === "p");
  if (!p) throw new Error("long fixture has no eligible paragraph");
  p.scrollIntoView({ block: "center", behavior: "instant" });
  const r = p.getBoundingClientRect();
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest("a, sup, sub, math, .reference")) continue;
    const m = /\b[A-Za-z]{5,}\b/.exec(n.data);
    if (!m) continue;
    const range = document.createRange();
    range.setStart(n, m.index);
    range.setEnd(n, m.index + m[0].length);
    const b = range.getClientRects()[0];
    if (b && b.width > 0 && b.height > 0) return {
      spawn: { x: r.left + scrollX + 30, y: r.top + scrollY + 90 - 44 },
      ordinary: { x: b.left + scrollX + b.width / 2, y: b.top + scrollY + b.height / 2 },
    };
  }
  throw new Error("no ordinary benchmark word");
});

const tape = async (page: Page, sw: Worker, spawn: { x: number; y: number }, rounds: number, sample?: (s: Status) => void) => {
  for (let i = 0; i < rounds; i++) {
    if (i % 5 === 0) await gameCall(sw, GAME_URL, "placeWizard", { x: spawn.x + (i % 10 ? 70 : 0), y: spawn.y });
    const key = i % 5 < 3 ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.down(key);
    await page.waitForTimeout(60);
    await page.keyboard.up(key);
    await page.waitForTimeout(110);
    await page.keyboard.press("KeyX");
    if (i % 4 === 3) await page.keyboard.press("Space");
    await page.waitForTimeout(380);
    if (sample) sample(await status(sw));
  }
};

type RafProbe = { stop(): number[] };
const startRaf = (page: Page) => page.evaluate(() => {
  const times: number[] = [];
  let frame = 0;
  const tick = (t: number) => { times.push(t); frame = requestAnimationFrame(tick); };
  frame = requestAnimationFrame(tick);
  (window as unknown as { __wwDebrisRaf?: RafProbe }).__wwDebrisRaf = { stop: () => { cancelAnimationFrame(frame); return times; } };
});
const stopRaf = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __wwDebrisRaf?: RafProbe };
  const times = w.__wwDebrisRaf?.stop() ?? [];
  delete w.__wwDebrisRaf;
  return times.slice(1).map((t, i) => t - times[i]!);
});

const run = async (page: Page, sw: Worker, mode: Mode, latency: number, onMeasured: (result: unknown) => void) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(GAME_URL);
  const before = await serialize(page), looks = await pageLooks(page);
  await toggleGame(sw, GAME_URL);
  await expect.poll(async () => (await gameStatus(sw, GAME_URL))?.playing, { timeout: 20_000 }).toBe(true);
  expect(await gameCall(sw, GAME_URL, "setDebrisCanvas", mode === "hybrid")).toBe(true);
  await gameCall(sw, GAME_URL, "setHealAfter", 60); // ordinary prop only, not a change to piece healing
  const at = await scene(page);
  await gameCall(sw, GAME_URL, "placeWizard", at.spawn);
  await expect.poll(async () => (await status(sw)).props.pieces.live).toBeGreaterThan(10);

  // Exercise actual local authority at this project's latency, not fake latency
  // in the renderer. A normal prop remains present during physical debris play.
  const obj = await gameCall<string | null>(sw, GAME_URL, "grabAt", at.ordinary);
  expect(obj).not.toBeNull();
  await expect.poll(async () => (await status(sw)).props.props.find((p) => p.obj === obj)?.phase).toBe("carried");
  const grab = (await status(sw)).props.grabs.find((g) => g.obj === obj);
  expect(grab?.granted).toBe(true);
  const ackMs = grab && grab.answeredAt !== null ? grab.answeredAt - grab.requestedAt : null;
  await gameCall(sw, GAME_URL, "dropCarried");
  await expect.poll(async () => (await status(sw)).props.props.find((p) => p.obj === obj)?.phase).not.toBe("carried");
  await tape(page, sw, at.spawn, 4); // warm-up, not measured

  const begin = await status(sw);
  const loads: ReturnType<typeof observe>[] = [];
  await startRaf(page);
  await tape(page, sw, at.spawn, ROUNDS, (s) => loads.push(observe(s)));
  const gaps = await stopRaf(page);
  const end = await status(sw);
  const frames = end.perf.gameFrames.slice(begin.perf.gameFrames.length);
  const frameSummary = summarize(frames), rafSummary = summarize(gaps);
  const result = {
    mode, latency, fixture: LONG, rounds: ROUNDS, ackMs, begin: observe(begin), end: observe(end), loads,
    gameFrameMs: frames, rafGapMs: gaps, frameSummary, rafSummary, fps: 1000 / rafSummary.mean,
    maxGameWork: end.perf.maxGameWork, maxLayerElements: end.layer.maxElements,
    maxCanvasAtoms: end.props.debris.maxCanvasAtoms, maxBackingPixels: end.props.debris.maxBackingPixels,
    playableAfterMs: end.perf.playableAfterMs, maxScanWork: end.perf.maxScanWork, scanFrames: end.perf.scanFrames,
    peakObservedAtoms: Math.max(0, ...loads.map((x) => x.looseAtoms)),
    referenceTiming: { fps50: 1000 / rafSummary.mean >= 50, p95_5ms: frameSummary.p95 <= 5, p99_8ms: frameSummary.p99 <= 8 },
  };
  onMeasured(result); // save untraced evidence even if the following trace/gate fails
  const cdp = await page.context().newCDPSession(page);
  const memory = async () => ({ heap: await cdp.send("Runtime.getHeapUsage"), dom: await cdp.send("Memory.getDOMCounters") });
  const liveMemory = await memory();
  const events = await captureTrace(cdp, async () => {
    await page.waitForTimeout(300); // trace startup is excluded, as in the frame gate
    await page.evaluate(() => performance.mark("ww-debris-game-trace"));
    await tape(page, sw, at.spawn, 6);
  });
  const report = traceReport(events, "game");
  await toggleGame(sw, GAME_URL);
  await expect.poll(() => gameStatus(sw, GAME_URL)).toBeNull();
  const afterMemory = await memory();
  await cdp.detach();
  const restored = await serialize(page) === before && await pageLooks(page) === looks;
  return { ...result, trace: report, liveMemory, afterMemory, restored };
};

test("real extension debris tape: paired DOM/candidate at existing capacities", async ({ context, serviceWorker, expectedLatencyMs }, info) => {
  test.setTimeout(240_000);
  const path = info.outputPath("debris-game-results.json");
  const measured: unknown[] = [];
  const complete: Awaited<ReturnType<typeof run>>[] = [];
  const save = () => writeFileSync(path, JSON.stringify({ machine, scope: "real extension, same input tape (not fixed physics replay)", latency: expectedLatencyMs, measured, complete }, null, 2));
  // Alternate the order across latency projects. No comparison with synthetic 512.
  const modes: Mode[] = expectedLatencyMs ? ["hybrid", "dom"] : ["dom", "hybrid"];
  for (const mode of modes) {
    const page = await context.newPage();
    try {
      const r = await run(page, serviceWorker, mode, expectedLatencyMs, (m) => { measured.push(m); save(); });
      complete.push(r);
      save();
      console.log(`game ${expectedLatencyMs}ms ${mode}: peak observed ${r.peakObservedAtoms} loose atoms, ${r.fps.toFixed(1)} fps; p95 ${r.frameSummary.p95.toFixed(2)} ms, p99 ${r.frameSummary.p99.toFixed(2)} ms; forced layouts ${r.trace.gameForcedLayouts}`);
    } finally { await page.close(); }
  }
  const dom = complete.find((r) => r.mode === "dom")!, hybrid = complete.find((r) => r.mode === "hybrid")!;
  const comparable = JSON.stringify(dom.loads.map((x) => [x.looseAtoms, x.looseBodies, x.attachedAtoms])) === JSON.stringify(hybrid.loads.map((x) => [x.looseAtoms, x.looseBodies, x.attachedAtoms]));
  writeFileSync(path, JSON.stringify({ machine, scope: "real extension, same input tape (not fixed physics replay)", latency: expectedLatencyMs, comparableSampledLoads: comparable, p95Ratio: comparable ? ratio(dom.frameSummary.p95, hybrid.frameSummary.p95) : null, complete }, null, 2));
  await info.attach("debris-game-results", { path, contentType: "application/json" });
  // Keep the original counted gates. Wall-clock flags are evidence, not a new
  // acceptance threshold on a non-reference runner.
  for (const r of complete) {
    expect(r.restored).toBe(true);
    expect(r.peakObservedAtoms).toBeGreaterThan(0);
    expect(r.peakObservedAtoms).toBeLessThanOrEqual(30);
    expect(r.gameFrameMs.length).toBeGreaterThanOrEqual(1000);
    expect(r.maxGameWork.steps).toBeLessThanOrEqual(5);
    expect(r.maxGameWork.draws).toBeLessThanOrEqual(1);
    expect(r.maxLayerElements).toBeLessThanOrEqual(100);
    expect(r.trace.gameForcedLayouts).toBe(0);
    expect(r.maxBackingPixels).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(r.loads.every((s) => s.looseAtoms === s.pooledHoles && s.looseAtoms === s.domAtoms + s.canvasAtoms && s.aborted === 0)).toBe(true);
  }
  expect(hybrid.maxCanvasAtoms).toBeGreaterThan(0);
});
