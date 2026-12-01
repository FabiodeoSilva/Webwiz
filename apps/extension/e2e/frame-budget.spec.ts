// CI gate "frame budget" (extension doc, Sections 9 and 11.1): at least 50 fps
// on the longest fixture while the game is summoned. Per-frame trace budgets
// join this gate once the engine loop exists (skeleton slice 2).
import { articleUrl, expect, test, toggleGame } from "./fixtures";

const LONGEST_FIXTURE = "Clockwork_kettle";

test("the longest fixture runs at 50 fps or more while playing", async ({ context, serviceWorker }) => {
  const url = articleUrl(LONGEST_FIXTURE);
  const page = await context.newPage();
  await page.goto(url);
  await toggleGame(serviceWorker, url);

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
  expect(fps).toBeGreaterThanOrEqual(50);
});
