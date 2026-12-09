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
  // Settled: the scan done and the wizard at rest. Until then a rescan (a late font or
  // image, or a new preset's level) can re-anchor the wizard, which moved it 39 px on CI.
  const settle = async () => {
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
    return (await gameStatus(serviceWorker, TOASTER))!;
  };
  const before = await settle();
  expect(before.tuning.density).toBe("A"); // the default (S1 round 1)

  // Each arrow goes to the panel and never to the game: the game counts the key presses
  // it takes (the wizard's position can't tell: a new preset's level re-anchors it).
  await page.keyboard.press("Backquote"); // open the panel: focus goes to the checked preset, A
  await page.keyboard.press("ArrowDown"); // the next preset, B (to the game: crouch)
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.tuning.density).toBe("B");
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.scan.density).toBe("B");
  expect((await gameStatus(serviceWorker, TOASTER))!.keysTaken).toBe(before.keysTaken);

  await page.keyboard.press("Tab"); // the first slider: run speed
  await page.keyboard.press("ArrowRight"); // (to the game: run right)
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.tuning.runSpeed).toBe(before.tuning.runSpeed + 10);
  expect((await gameStatus(serviceWorker, TOASTER))!.keysTaken).toBe(before.keysTaken);

  await page.keyboard.press("Backquote"); // close the panel
  await page.keyboard.press("ArrowRight"); // now the game's: the count does move
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.keysTaken).toBe(before.keysTaken + 1);
  await page.keyboard.press("Backslash"); // the level inspector
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/playtest-tools.png" });
  expect(await gameStatus(serviceWorker, TOASTER)).not.toBeNull();
});
