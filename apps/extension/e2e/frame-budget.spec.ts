// CI gate "frame budget" (extension doc, Sections 9 and 11.1; ADR-019), on the longest
// captured fixture while playing:
// - at least 50 fps, and summon → playable within 500 ms;
// - the game's frame (engine, drawing, camera) by wall clock: p95 ≤ 5 ms, p99 ≤ 8 ms,
//   over at least 1,000 play frames;
// - hard, every frame: at most 5 sim steps, one document-layer write per drawn entity
//   (the wizard), and no layout the game's code forces while playing (Chrome trace).
// Scanning has its own budgets, checked in layout-scan.spec.ts.
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

// The longest captured page (legacy engine): United States while the long article is pinned (Section 15).
const LONGEST_FIXTURE = [...manifest().pages.filter((p) => p.engine === "legacy")].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;
const MIN_GAME_FRAMES = 1_000;

const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * q) - 1)] as number;
type TraceEvent = { name: string; dur?: number; args?: { beginData?: { stackTrace?: { url: string }[] } } };

test("the longest fixture runs at 50 fps or more while playing, within the frame budgets", async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  const url = articleUrl(LONGEST_FIXTURE);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 10_000 }).toBe(true);

  // Forced layouts while playing, attributed to their script.
  const cdp = await context.newCDPSession(page);
  const events: TraceEvent[] = [];
  cdp.on("Tracing.dataCollected", (e) => events.push(...(e.value as unknown as TraceEvent[])));
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.stack,disabled-by-default-v8.gc,blink.user_timing", transferMode: "ReportEvents" });

  // Starting a trace makes the browser rebuild part of its layout (we saw elements named
  // "spinner" leave it, at the first frame after Tracing.start). Count from a mark set
  // after that has settled.
  await page.waitForTimeout(300);
  await page.evaluate(() => performance.mark("webwiz-play-check"));

  // Play: run back and forth and jump, measuring frames per second as we go.
  const fps = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const start = performance.now();
        const tick = () => {
          frames++;
          const elapsed = performance.now() - start;
          if (elapsed < 2000) requestAnimationFrame(tick);
          else resolve((frames * 1000) / elapsed);
        };
        requestAnimationFrame(tick);
      }),
  );
  for (let round = 0; round < 40; round++) {
    if (((await gameStatus(serviceWorker, url))!.perf.gameFrames.length) >= MIN_GAME_FRAMES) break;
    const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.down(key);
    await page.keyboard.press("Space");
    await page.waitForTimeout(500);
    await page.keyboard.up(key);
  }
  const framesPerSecond = await fps;
  const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
  await cdp.send("Tracing.end");
  await done;

  const { perf } = (await gameStatus(serviceWorker, url))!;
  const from = (events as unknown as { name: string; ts: number }[]).find((e) => e.name === "webwiz-play-check")?.ts ?? 0;
  // ADR-019: the frame reads no layout (the viewport comes from scroll and resize events),
  // so no layout may be forced from game.js while playing: neither the frame nor the scan,
  // which runs after the browser's own layout.
  const forced = (events as unknown as (TraceEvent & { ts: number })[]).filter(
    (e) => e.ts >= from && e.name === "Layout" && e.args?.beginData?.stackTrace?.some((f) => f.url.endsWith("/game.js")),
  );
  expect(from).toBeGreaterThan(0); // the mark is in the trace
  const collections = events.filter((e) => e.name === "MinorGC").length;
  const g = perf.gameFrames;
  console.log(
    `${LONGEST_FIXTURE}: ${framesPerSecond.toFixed(1)} fps, playable after ${perf.playableAfterMs?.toFixed(0)} ms; ` +
      `game frame over ${g.length} frames: p95 ${pct(g, 0.95).toFixed(2)} ms, p99 ${pct(g, 0.99).toFixed(2)} ms, max ${Math.max(...g).toFixed(2)} ms; ` +
      `most in a frame: ${perf.maxGameWork.steps} steps, ${perf.maxGameWork.draws} draws; forced layouts from game.js: ${forced.length}; minor collections while playing: ${collections}`,
  );
  expect(framesPerSecond).toBeGreaterThanOrEqual(50);
  expect(perf.playableAfterMs).toBeLessThanOrEqual(500);
  expect(g.length).toBeGreaterThanOrEqual(MIN_GAME_FRAMES);
  expect(pct(g, 0.95)).toBeLessThanOrEqual(5);
  expect(pct(g, 0.99)).toBeLessThanOrEqual(8);
  expect(perf.maxGameWork.steps).toBeLessThanOrEqual(5);
  expect(perf.maxGameWork.draws).toBeLessThanOrEqual(1);
  expect(forced).toHaveLength(0);
});
