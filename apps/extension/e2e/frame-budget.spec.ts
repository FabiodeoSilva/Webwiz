// CI gate "frame budget" (extension doc, Sections 9 and 11.1), on the longest
// captured fixture while playing: at least 50 fps, summon → playable within
// 500 ms, and the game's own frame work (engine, drawing, camera) within 5 ms
// (engine 3 ms + drawing 2 ms; physics joins with slice 3). Scanning has its
// own 2 ms budget, checked in layout-scan.spec.ts.
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

// The longest captured page (legacy engine): United States while the long article is pinned (Section 15).
const LONGEST_FIXTURE = [...manifest().pages.filter((p) => p.engine === "legacy")].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;

test("the longest fixture runs at 50 fps or more while playing, within the frame budgets", async ({ context, serviceWorker }) => {
  const url = articleUrl(LONGEST_FIXTURE);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 10_000 }).toBe(true);

  await page.keyboard.down("ArrowRight"); // play while measuring
  const fps = await page.evaluate(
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
  await page.keyboard.up("ArrowRight");
  const { perf } = (await gameStatus(serviceWorker, url))!;
  console.log(`${LONGEST_FIXTURE}: ${fps.toFixed(1)} fps, playable after ${perf.playableAfterMs?.toFixed(0)} ms, longest frame ${perf.maxFrameMs.toFixed(2)} ms`);
  expect(fps).toBeGreaterThanOrEqual(50);
  expect(perf.playableAfterMs).toBeLessThanOrEqual(500);
  expect(perf.maxFrameMs).toBeLessThanOrEqual(5);
});
