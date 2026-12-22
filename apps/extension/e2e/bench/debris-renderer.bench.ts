import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { rolldown } from "rolldown";
import { COUNTS, PROFILES, PAGE_HEIGHT, ratio, scenarioOf, summarize, type Mode, type Scenario } from "./debris-tape";
import type { RendererBenchmark, RendererResult } from "./debris-browser";
import { captureTrace, traceReport, type TraceReport } from "./trace";

const machine = { arch: arch(), os: platform(), release: release(), cpu: cpus()[0]?.model ?? "unknown", logicalCores: cpus().length, totalMemoryBytes: totalmem(), commit: process.env["GITHUB_SHA"] ?? null };
const REPEATS = 3;
const WARMUP = 30;
const FRAMES = 120;
type Memory = { jsHeapUsedBytes: number; nodes: number; documents: number; jsEventListeners: number };
type Sample = { repeat: number; result: RendererResult; memory: { before: Memory; live: Memory; after: Memory }; cleanup: { restored: boolean; layerRemoved: boolean } };

async function openPage(browser: Browser, s: Scenario, bundle: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: s.viewport.width, height: s.viewport.height }, deviceScaleFactor: s.viewport.dpr });
  const page = await context.newPage();
  await page.setContent(`<style>body{margin:0;font:14px Arial}main{height:${PAGE_HEIGHT}px;background:white}</style><main><p>Renderer benchmark fixture; not a live website.</p></main>`);
  await page.addScriptTag({ content: bundle + "\n//# sourceURL=webwiz-debris-bench.js" });
  return { context, page };
}

async function sample(browser: Browser, bundle: string, s: Scenario, mode: Mode, repeat: number): Promise<Sample> {
  const { context, page } = await openPage(browser, s, bundle);
  const cdp = await context.newCDPSession(page);
  const memory = async (): Promise<Memory> => {
    const heap = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    return { jsHeapUsedBytes: heap.usedSize, nodes: dom.nodes, documents: dom.documents, jsEventListeners: dom.jsEventListeners };
  };
  try {
    const before = await memory();
    // No trace or CDP sampling during the untraced measurement.
    const result = await page.evaluate(({ s, mode, warmup, frames }) => (window as unknown as { __wwDebrisBench: RendererBenchmark }).__wwDebrisBench.run(s, mode, warmup, frames), { s, mode, warmup: WARMUP, frames: FRAMES });
    const live = await memory();
    const cleanup = await page.evaluate(() => (window as unknown as { __wwDebrisBench: RendererBenchmark }).__wwDebrisBench.cleanup());
    const after = await memory();
    return { repeat, result, memory: { before, live, after }, cleanup };
  } finally { await context.close(); }
}

async function trace(browser: Browser, bundle: string, s: Scenario, mode: Mode): Promise<TraceReport> {
  const { context, page } = await openPage(browser, s, bundle);
  const cdp = await context.newCDPSession(page);
  try {
    const events = await captureTrace(cdp, async () => {
      await page.evaluate(({ s, mode }) => (window as unknown as { __wwDebrisBench: RendererBenchmark }).__wwDebrisBench.run(s, mode, 15, 60, true), { s, mode });
    });
    const restored = await page.evaluate(() => (window as unknown as { __wwDebrisBench: RendererBenchmark }).__wwDebrisBench.cleanup());
    expect(restored).toEqual({ restored: true, layerRemoved: true });
    return traceReport(events, "renderer");
  } finally { await context.close(); }
}

test("paired renderer-only stress matrix (DOM vs candidate)", async ({ browser }, info) => {
  test.setTimeout(600_000);
  const built = await rolldown({ input: fileURLToPath(new URL("./debris-browser.ts", import.meta.url)), platform: "browser" });
  const { output } = await built.generate({ format: "iife", name: "WebwizDebrisBench" });
  const chunk = output.find((x) => x.type === "chunk");
  if (!chunk || chunk.type !== "chunk" || output.length !== 1) throw new Error("benchmark must be one self-contained script");
  const samples: Sample[] = [];
  const traces: { scenario: Scenario; mode: Mode; report: TraceReport }[] = [];
  const path = info.outputPath("debris-renderer-results.json");
  const save = () => writeFileSync(path, JSON.stringify({ machine, scope: "renderer-only synthetic tape, no simulation", browser: browser.version(), repeats: REPEATS, warmup: WARMUP, frames: FRAMES, samples, traces }, null, 2));
  for (const profile of PROFILES) for (const count of COUNTS) {
    const s = scenarioOf(count, profile);
    for (let repeat = 0; repeat < REPEATS; repeat++) {
      // Counterbalance order instead of always warming Chromium on the baseline.
      const modes: Mode[] = (repeat + COUNTS.indexOf(count)) % 2 ? ["hybrid", "dom"] : ["dom", "hybrid"];
      for (const mode of modes) {
        const a = await sample(browser, chunk.code, s, mode, repeat);
        samples.push(a);
        save();
        expect(a.cleanup).toEqual({ restored: true, layerRemoved: true });
        expect(a.result.drawMs).toHaveLength(FRAMES);
        expect(a.result.rafGapMs).toHaveLength(FRAMES);
        expect(a.result.canvasAtomFrames + a.result.domAtomFrames).toBe(count * FRAMES);
        expect(a.result.peakBackingPixels).toBeLessThanOrEqual(8 * 1024 * 1024);
        if (mode === "dom") expect(a.result.peakCanvasAtoms).toBe(0);
        else expect(a.result.peakCanvasAtoms).toBeGreaterThan(0); // actual paints required
      }
    }
    if (count === 30 || count === 512) for (const mode of ["dom", "hybrid"] as const) {
      const report = await trace(browser, chunk.code, s, mode);
      traces.push({ scenario: s, mode, report });
      save();
      expect(report.drawSpans).toBe(60);
      expect(report.drawFrameIds).toEqual(Array.from({ length: 60 }, (_, i) => i));
      expect(report.invalidDrawFrames).toEqual([]);
      expect(report.forcedLayoutsInDraw).toBe(0);
    }
  }
  const pairs = samples.filter((x) => x.result.mode === "dom").map((dom) => {
    const hybrid = samples.find((x) => x.repeat === dom.repeat && x.result.mode === "hybrid" && x.result.scenario.count === dom.result.scenario.count && x.result.scenario.profile === dom.result.scenario.profile)!;
    return { scenario: dom.result.scenario, repeat: dom.repeat, syntheticGroups: Math.ceil(dom.result.scenario.count / dom.result.scenario.groupSize),
      dom: { draw: summarize(dom.result.drawMs), fps: dom.result.fps, layer: dom.result.peakLayerElements },
      hybrid: { draw: summarize(hybrid.result.drawMs), fps: hybrid.result.fps, layer: hybrid.result.peakLayerElements, canvasAtoms: hybrid.result.peakCanvasAtoms, nominalBackingBytes: hybrid.result.peakBackingPixels * 4 },
      p95Ratio: ratio(summarize(dom.result.drawMs).p95, summarize(hybrid.result.drawMs).p95) };
  });
  writeFileSync(path, JSON.stringify({ machine, scope: "renderer-only synthetic tape, no simulation", browser: browser.version(), repeats: REPEATS, warmup: WARMUP, frames: FRAMES, samples, pairs, traces }, null, 2));
  await info.attach("debris-renderer-results", { path, contentType: "application/json" });
  for (const p of pairs) console.log(`renderer ${p.scenario.profile} ${p.scenario.count} repeat ${p.repeat}: DOM p95 ${p.dom.draw.p95.toFixed(2)} ms / ${p.dom.fps.toFixed(1)} fps; hybrid p95 ${p.hybrid.draw.p95.toFixed(2)} ms / ${p.hybrid.fps.toFixed(1)} fps, ${p.hybrid.canvasAtoms} canvas atoms, ${p.hybrid.nominalBackingBytes} nominal backing bytes`);
});
