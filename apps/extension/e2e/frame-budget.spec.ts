// CI gate "frame budget" (extension doc, Sections 9 and 11.1; ADR-019), on the longest
// captured fixture while playing:
// - at least 50 fps (summon → playable: startup.spec.ts, ADR-019 amendment 1);
// - the game's frame (engine, drawing, camera) by wall clock: p95 ≤ 5 ms, p99 ≤ 8 ms,
//   over at least 1,000 play frames;
// - hard, every frame: at most 5 sim steps, one document-layer write per drawn entity
//   (the wizard), and no layout the game's code forces while playing (Chrome trace).
// Scanning has its own budgets, checked in layout-scan.spec.ts.
import { longestLegacyFixture } from "./support/longest-fixture";
import { CONTROL_END, CONTROL_START, createTraceSummary, PLAY_MARK, type TraceEvent } from "./support/trace-summary";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";
import { wallClock } from "./wall-clock";

// The longest captured page (legacy engine): United States while the long article is pinned (Section 15).
const LONGEST_FIXTURE = longestLegacyFixture();
const MIN_GAME_FRAMES = 1_000;

const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * q) - 1)] as number;


test("the longest fixture runs at 50 fps or more while playing, within the frame budgets", { tag: "@timing" }, async ({ context, serviceWorker, timing }) => {
  test.setTimeout(120_000);
  const url = articleUrl(LONGEST_FIXTURE);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 10_000 }).toBe(true);
  // M3: bugs and spiders on, at their caps, so the count includes their movement and drawing.
  await gameCall(serviceWorker, url, "setCombat", { bugMax: 5, bugSpawnEvery: 0.5, spiderMax: 4, spiderSpawnEvery: 0.5 });

  // 1. Frames per second, measured as before ADR-019: running, right after the game is
  // playable, with nothing else attached. A Chrome trace costs the browser time of its
  // own, so it never overlaps this count. (The only CI count under 50, 47.6 fps, is the
  // one that overlapped a trace started 300 ms before; untraced counts on the same page
  // read 60.3 and 60.4. Locally, at up to 4x slowdown, the trace made no difference.)
  await page.keyboard.down("ArrowRight");
  const { framesPerSecond, longestGapMs } = await page.evaluate(
    () =>
      new Promise<{ framesPerSecond: number; longestGapMs: number }>((resolve) => {
        let frames = 0;
        let longestGapMs = 0;
        const start = performance.now();
        let last = start;
        const tick = (now: number) => {
          frames++;
          longestGapMs = Math.max(longestGapMs, now - last);
          last = now;
          const elapsed = performance.now() - start;
          if (elapsed < 2000) requestAnimationFrame(tick);
          else resolve({ framesPerSecond: (frames * 1000) / elapsed, longestGapMs });
        };
        requestAnimationFrame(tick);
      }),
  );
  await page.keyboard.up("ArrowRight");

  // 2. Play until there are enough game frames: run back and forth and jump.
  const play = async () => {
    // Slow CI is allowed more rounds to gather the counts, not a new FPS gate.
    for (let round = 0; round < 60; round++) {
      if ((await gameStatus(serviceWorker, url))!.perf.gameFrames.length >= MIN_GAME_FRAMES) return;
      const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
      await page.keyboard.down(key);
      await page.keyboard.press("Space");
      await page.waitForTimeout(500);
      await page.keyboard.up(key);
    }
  };
  await play();
  // Require the original untraced sample count before the positive control or
  // traced interval can contribute additional frames.
  expect((await gameStatus(serviceWorker, url))!.perf.gameFrames.length).toBeGreaterThanOrEqual(MIN_GAME_FRAMES);

  // 3. Forced layouts while playing, attributed to their script, by Chrome trace.
  const cdp = await context.newCDPSession(page);
  const trace = createTraceSummary(new URL("game.js", serviceWorker.url()).href);
  cdp.on("Tracing.dataCollected", (e) => trace.ingest(e.value as unknown as TraceEvent[]));
  let tracing = false;
  const stopTrace = async () => {
    if (!tracing) return;
    const done = new Promise<{ dataLossOccurred?: boolean }>(resolve => cdp.once("Tracing.tracingComplete", resolve));
    await cdp.send("Tracing.end");
    tracing = false;
    const completed = await done;
    expect(completed.dataLossOccurred, "Chromium trace lost data").not.toBe(true);
  };
  try {
    await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.stack,disabled-by-default-v8.gc,blink.user_timing", transferMode: "ReportEvents" });
    tracing = true;
    // Plant a known bad read in the actual injected script, outside the measured
    // play window. Without this check a missing stack category or a wrong URL
    // could silently report zero forced layouts.
    await page.evaluate(mark => performance.mark(mark), CONTROL_START);
    expect(await gameCall(serviceWorker, url, "forceLayoutProbe")).toEqual({ before: 7, after: 17 });
    await page.evaluate(mark => performance.mark(mark), CONTROL_END);
    // Preserve the trace warm-up before measuring play.
    await page.waitForTimeout(300);
    await page.evaluate(mark => performance.mark(mark), PLAY_MARK);
    for (let round = 0; round < 6; round++) {
      const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
      await page.keyboard.down(key);
      try {
        await page.keyboard.press("Space");
        await page.waitForTimeout(500);
      } finally { await page.keyboard.up(key); }
    }
    await stopTrace();
  } finally {
    try { await stopTrace(); } finally { await cdp.detach(); }
  }

  const { perf, steps } = (await gameStatus(serviceWorker, url))!;
  const measured = trace.result();
  for (const f of measured.samples) console.log("forced layout from:", JSON.stringify(f.stack));
  expect(measured.markerOrder, "missing or misordered trace markers").toBe(true);
  expect(measured.planted, "trace must detect the planted game.js forced layout").toBeGreaterThan(0);
  expect(measured.invalid, "attributed layouts without timestamps").toBe(0);
  expect(measured.overflow, "trace candidate cap exceeded; measurement is inconclusive").toBe(0);
  const collections = measured.minor;
  const g = perf.gameFrames;
  const layout = perf.layoutFrames;
  expect(layout.length).toBeGreaterThan(0);
  console.log(`pre-paint layout phase: ${layout.length} callbacks, p95 ${pct(layout, 0.95).toFixed(2)} ms, p99 ${pct(layout, 0.99).toFixed(2)} ms, max ${Math.max(...layout).toFixed(2)} ms`);
  console.log(
    `${LONGEST_FIXTURE}: ${framesPerSecond.toFixed(1)} fps (longest gap ${longestGapMs.toFixed(0)} ms), playable after ${perf.playableAfterMs?.toFixed(0)} ms; ` +
      `game frame over ${g.length} frames: p95 ${pct(g, 0.95).toFixed(2)} ms, p99 ${pct(g, 0.99).toFixed(2)} ms, max ${Math.max(...g).toFixed(2)} ms; ` +
      `most in a frame: ${perf.maxGameWork.steps} steps, ${perf.maxGameWork.draws} draws; forced layouts from game.js: ${measured.forced}; minor collections in 3 s of traced play: ${collections}`,
  );
  // Summon → playable is gated in startup.spec.ts (ADR-019 amendment 1: a median of 5 summons).
  expect(g.length).toBeGreaterThanOrEqual(MIN_GAME_FRAMES);
  // Wall clock: nightly and on the reference machine only (ADR-022, decision 3).
  if (timing) {
    wallClock("fps", framesPerSecond, { atLeast: 50 });
    wallClock("game p95 ms", pct(g, 0.95), { atMost: 5 });
    wallClock("game p99 ms", pct(g, 0.99), { atMost: 8 });
  }
  // Counted, every run (ADR-019): work per frame and no forced layout.
  // An idle or permanently held loop cannot satisfy the work gate vacuously.
  expect(steps).toBeGreaterThan(0);
  expect(perf.maxGameWork.steps).toBeGreaterThan(0);
  expect(perf.maxGameWork.draws).toBeGreaterThan(0);
  expect(perf.maxGameWork.steps).toBeLessThanOrEqual(5);
  expect(perf.maxGameWork.draws).toBeLessThanOrEqual(1);
  expect(measured.forced).toBe(0);
});
