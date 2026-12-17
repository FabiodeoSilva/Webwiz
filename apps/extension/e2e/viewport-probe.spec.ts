// ADR-019, amendment 3: the camera reads the viewport and scrolls in a ResizeObserver
// callback, from a sentinel toggled only in the frame callback. Toggling it inside the
// observer's callback would loop the observer, and the browser reports that to the
// page's window as "ResizeObserver loop …". None may ever reach it: through running,
// jumping, the page scrolled by the wheel and by a script, and the window resized.
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const PAGE = articleUrl("Toaster");

test("no ResizeObserver loop error ever reaches the page's window while playing", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  const seen: string[] = [];
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __roErrors: string[] };
    w.__roErrors = [];
    window.addEventListener("error", (e) => w.__roErrors.push(String(e.message)), true);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(PAGE);
  await toggleGame(serviceWorker, PAGE);
  await expect.poll(async () => (await gameStatus(serviceWorker, PAGE))?.playing, { timeout: 15_000 }).toBe(true);

  const scrollBefore = await page.evaluate(() => scrollY);
  for (let round = 0; round < 6; round++) {
    const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.down(key);
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
    await page.keyboard.up(key);
    await page.mouse.wheel(0, round % 2 === 0 ? 400 : -250);
    await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), 200 + round * 150);
    await page.setViewportSize({ width: 1280 - round * 40, height: 800 - round * 20 });
    await page.waitForTimeout(200);
  }
  // The camera still works: the page moved while he played.
  expect(await page.evaluate(() => scrollY)).not.toBe(scrollBefore);
  await page.waitForTimeout(500);

  const inWindow = await page.evaluate(() => (window as unknown as { __roErrors: string[] }).__roErrors);
  const loops = [...inWindow, ...seen].filter((m) => /ResizeObserver/i.test(m));
  expect(loops).toEqual([]);
  expect((await gameStatus(serviceWorker, PAGE))?.playing).toBe(true); // no crash took the game down
});
