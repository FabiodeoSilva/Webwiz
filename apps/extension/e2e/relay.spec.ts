// ADR-016: the relay, registered only while a game is active, brings the game to
// each article the game tab loads, and every path that ends the game unregisters it.
import {
  OUTSIDE_URL,
  articleUrl,
  expect,
  gameStatus,
  htmlChildren,
  serveOutside,
  test,
  toggleGame,
  workerState,
} from "./fixtures";

const KETTLE = articleUrl("Clockwork_kettle");
const WHISTLE = articleUrl("Steam_whistle");

test.describe("the relay (ADR-016)", () => {
  test("a game registers it; Escape and the toolbar both unregister it", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);

    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);
    expect((await workerState(serviceWorker)).activeGame?.lastPage.pageId).toBe(4212345);

    await page.keyboard.press("Escape");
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
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page.pageId).toBe(4212346);
    await expect.poll(async () => (await workerState(serviceWorker)).activeGame?.lastPage.pageId).toBe(4212346);
    expect(await htmlChildren(page)).toBe(3);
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

  test("summoning in a second tab moves the wizard there", async ({ context, serviceWorker }) => {
    const first = await context.newPage();
    await first.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).activeGame?.lastPage.pageId).toBe(4212345);

    const second = await context.newPage();
    await second.goto(WHISTLE);
    await toggleGame(serviceWorker, WHISTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).activeGame?.lastPage.pageId).toBe(4212346);
    await expect.poll(() => htmlChildren(first)).toBe(2); // game.stop reached the first tab
    expect(await gameStatus(serviceWorker, KETTLE)).toBeNull();
    expect(await htmlChildren(second)).toBe(3);
    expect((await workerState(serviceWorker)).registered).toEqual(["relay"]);
  });

  test("going back brings the game back (page hide never ends the game)", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);

    await page.goto(WHISTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page.pageId).toBe(4212346);
    await page.goBack();
    await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.page.pageId).toBe(4212345);
    expect((await workerState(serviceWorker)).registered).toEqual(["relay"]);
  });
});
