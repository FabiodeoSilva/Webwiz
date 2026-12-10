// ADR-016: the relay, registered only while a game is active, brings the game to
// each article the game tab loads, and every path that ends the game unregisters it.
import {
  OUTSIDE_URL,
  articleUrl,
  doubleClick,
  expect,
  gameStatus,
  htmlChildren,
  WITH_GAME,
  serveOutside,
  test,
  toggleGame,
  workerState,
  pressMenu,
} from "./fixtures";

const KETTLE = articleUrl("Clockwork_kettle");
const WHISTLE = articleUrl("Steam_whistle");

test.describe("the relay (ADR-016)", () => {
  test("a game registers it; Dismiss in the pause menu and the toolbar both unregister it", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);

    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);
    expect((await workerState(serviceWorker)).activeGame?.lastPage?.pageId).toBe(4212345);

    await pressMenu(page, "dismiss");
    await expect.poll(async () => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });

    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);
    await toggleGame(serviceWorker, KETTLE); // toolbar dismiss
    await expect.poll(async () => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
  });

  test("the game follows the game tab to the next article", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);

    await page.goto(WHISTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page?.pageId).toBe(4212346);
    await expect.poll(async () => (await workerState(serviceWorker)).activeGame?.lastPage?.pageId).toBe(4212346);
    expect(await htmlChildren(page)).toBe(WITH_GAME);
  });

  test("other tabs get no game, and each page load sends exactly one relay message", async ({ context, serviceWorker }) => {
    const gameTab = await context.newPage();
    await gameTab.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);
    const before = (await workerState(serviceWorker)).relayMessages;

    const reader = await context.newPage();
    await reader.goto(WHISTLE);
    await reader.reload();
    await reader.goto(articleUrl("Talk:Clockwork_kettle"));
    await expect.poll(async () => (await workerState(serviceWorker)).relayMessages - before).toBe(3);
    await reader.waitForTimeout(300);
    expect((await workerState(serviceWorker)).relayMessages - before).toBe(3); // one per load, no more
    expect(await htmlChildren(reader)).toBe(2);
    expect(await gameStatus(serviceWorker, KETTLE)).not.toBeNull(); // the game stays where it was
  });

  test("closing the game tab ends the game at the next Wikipedia page load", async ({ context, serviceWorker }) => {
    const gameTab = await context.newPage();
    await gameTab.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);

    await gameTab.close();
    const reader = await context.newPage();
    await reader.goto(WHISTLE);
    await expect.poll(async () => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
    expect(await htmlChildren(reader)).toBe(2);
  });

  test("leaving Wikipedia in the game tab ends the game at the next Wikipedia load elsewhere", async ({ context, serviceWorker }) => {
    await serveOutside(context);
    const gameTab = await context.newPage();
    await gameTab.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);

    await gameTab.goto(OUTSIDE_URL);
    const reader = await context.newPage();
    await reader.goto(WHISTLE);
    await expect.poll(async () => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
  });

  test("summoning in a second tab moves the wizard there, once the player brings him (M2 N3)", async ({ context, serviceWorker }) => {
    const first = await context.newPage();
    await first.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).activeGame?.lastPage?.pageId).toBe(4212345);

    const second = await context.newPage();
    await second.goto(WHISTLE);
    await toggleGame(serviceWorker, WHISTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.menu, { timeout: 15_000 }).toBe("claim");
    await second.keyboard.press("Enter"); // Bring him here
    await expect.poll(async () => (await workerState(serviceWorker)).activeGame?.lastPage?.pageId).toBe(4212346);
    await expect.poll(() => htmlChildren(first)).toBe(2); // game.stop reached the first tab
    expect(await gameStatus(serviceWorker, KETTLE)).toBeNull();
    expect(await htmlChildren(second)).toBe(WITH_GAME);
    expect((await workerState(serviceWorker)).registered).toEqual(["relay"]);
  });

  test("going back brings the game back (page hide never ends the game)", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);

    await page.goto(WHISTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page?.pageId).toBe(4212346);
    await page.goBack();
    await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.page?.pageId).toBe(4212345);
    expect((await workerState(serviceWorker)).registered).toEqual(["relay"]);
  });

  test("a double click at any speed leaves the game either fully on or fully off", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    // The 2–4 ms gaps once left the relay registered after the record was gone.
    for (const gapMs of [0, 2, 4, 6, 8, 10, 15, 20, 30, 60, 120, 250]) {
      await doubleClick(serviceWorker, KETTLE, gapMs);
      await page.waitForTimeout(400); // let game.ready and every check settle
      const running = (await gameStatus(serviceWorker, KETTLE)) !== null;
      const state = await workerState(serviceWorker);
      expect({ gapMs, recorded: state.activeGame !== null, relay: state.registered.length > 0 }).toEqual({ gapMs, recorded: running, relay: running });
      if (running) await toggleGame(serviceWorker, KETTLE); // back to off for the next round
      await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual([]);
    }
  });
});

// The same flows with Chrome's back/forward cache on, as players have it.
test.describe("the relay with the back/forward cache (ADR-016)", () => {
  test.use({ backForwardCache: true });
  // A restore fires no load event, so navigations wait only for the commit.

  /** True if the page came back from the cache: its own script state survived. */
  const restored = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __kept?: number }).__kept === 1);
  const keep = (page: import("@playwright/test").Page) => page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1));

  test("going back to the page the game was summoned on brings it back", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    await keep(page);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);

    await page.goto(WHISTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page?.pageId).toBe(4212346);
    await page.goBack({ waitUntil: "commit" });
    expect(await restored(page)).toBe(true); // really from the cache, where no content script runs again
    await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.page?.pageId).toBe(4212345);
  });

  test("a link followed before the worker has handled game.ready still leaves the summon page its relay", async ({ context, serviceWorker }) => {
    // The cause of #23's CI failure: the relay reached the summon page only after
    // game.ready and the worker's check, so a link followed sooner (CI's slower
    // machine: 335–393 ms after the toolbar) could win, and Back never brought the
    // game back. Here the worker is held busy for 500 ms while the link is followed.
    const page = await context.newPage();
    await page.goto(KETTLE);
    await keep(page);
    await toggleGame(serviceWorker, KETTLE);
    const busy = serviceWorker.evaluate(() => {
      const until = Date.now() + 500;
      while (Date.now() < until);
    });
    await page.goto(WHISTLE);
    await busy;
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page?.pageId).toBe(4212346);
    await page.goBack({ waitUntil: "commit" });
    expect(await restored(page)).toBe(true);
    await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.page?.pageId).toBe(4212345);
  });

  test("after the game ends, each page from it wakes the worker once at most", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    await keep(page);
    await toggleGame(serviceWorker, KETTLE);
    await page.goto(WHISTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page?.pageId).toBe(4212346);
    await keep(page);
    await pressMenu(page, "dismiss");
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual([]);

    const before = (await workerState(serviceWorker)).relayMessages;
    await page.goBack({ waitUntil: "commit" }); // Kettle: its relay (injected at the summon) reports once, hears "stale", stops
    expect(await restored(page)).toBe(true);
    await expect.poll(async () => (await workerState(serviceWorker)).relayMessages).toBe(before + 1);
    await page.goForward({ waitUntil: "commit" }); // Whistle: the same, once
    expect(await restored(page)).toBe(true);
    await expect.poll(async () => (await workerState(serviceWorker)).relayMessages).toBe(before + 2);
    await page.goBack({ waitUntil: "commit" });
    await page.goForward({ waitUntil: "commit" });
    await page.waitForTimeout(300);
    expect((await workerState(serviceWorker)).relayMessages).toBe(before + 2); // never again
    expect(await gameStatus(serviceWorker, WHISTLE)).toBeNull();
    expect((await workerState(serviceWorker)).activeGame).toBeNull();
  });
});
