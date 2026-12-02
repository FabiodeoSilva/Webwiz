// The S1 playtest build (spike S1): the tuning panel opens on the backquote key and
// changes movement live, keyboard included, without the game taking its keys; the
// level inspector toggles on backslash.
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");

test("the tuning panel switches the preset live, and the game leaves its keys alone", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  // Settled: the first scan done and the wizard at rest. Until then a rescan (a late
  // font or image) can re-anchor the wizard, which moved it 39 px once on CI.
  let lastX: number | null = null;
  await expect
    .poll(
      async () => {
        const s = await gameStatus(serviceWorker, TOASTER);
        const x = s?.wizard.x ?? null;
        const settled = s !== null && s.wizard.ground === "platform" && !s.growing && s.scan.total > 0 && s.scan.scanned === s.scan.total && x === lastX;
        lastX = x;
        return settled;
      },
      { timeout: 15_000, intervals: [300] },
    )
    .toBe(true);
  const before = (await gameStatus(serviceWorker, TOASTER))!;
  expect(before.tuning.density).toBe("B");

  await page.keyboard.press("Backquote"); // open the panel: focus goes to the checked preset, B
  await page.keyboard.press("ArrowDown"); // the next preset, C
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.tuning.density).toBe("C");
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.scan.density).toBe("C");
  expect((await gameStatus(serviceWorker, TOASTER))!.wizard.x).toBe(before.wizard.x); // the arrow went to the panel, not the wizard

  await page.keyboard.press("Tab"); // the first slider: run speed
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.tuning.runSpeed).toBe(before.tuning.runSpeed + 10);

  await page.keyboard.press("Backquote"); // close the panel
  await page.keyboard.press("Backslash"); // the level inspector
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/playtest-tools.png" });
  expect(await gameStatus(serviceWorker, TOASTER)).not.toBeNull();
});
