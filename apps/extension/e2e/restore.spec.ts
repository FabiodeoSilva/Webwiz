// CI gate "restore" (extension doc, Sections 11 and 11.1): after a session and a
// dismiss, the fixture's DOM is byte-identical to before the summon, no highlight of
// ours is left and the page's computed looks are back (ADR-023). Also after a crash
// and after navigating away (M1 PR F).
import { readFileSync } from "node:fs";
import { TOAST_MS } from "../lib/timings";
import {
  articleUrl,
  expect,
  gameCall,
  gameStatus,
  htmlChildren,
  pageLooks,
  pierceTexts,
  pressMenu,
  WITH_GAME,
  serialize,
  test,
  toggleGame,
  workerState,
} from "./fixtures";

const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const KETTLE = articleUrl("Clockwork_kettle");

/** Runs, jumps and crouches, scrolls the page with the layer up, and resizes it. */
const play = async (page: import("@playwright/test").Page) => {
  await page.keyboard.down("ArrowRight");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(300);
  await page.keyboard.up("ArrowRight");
  await page.mouse.wheel(0, 600);
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(200);
};

for (const how of ["the pause menu", "the toolbar"] as const) {
  test(`summon, play, dismiss with ${how}: the page is byte-identical`, async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    const before = await serialize(page);
    const looks = await pageLooks(page);

    await toggleGame(serviceWorker, KETTLE);
    expect(await htmlChildren(page)).toBe(WITH_GAME); // the session really happened
    await play(page);

    if (how === "the pause menu") await pressMenu(page, "dismiss");
    else await toggleGame(serviceWorker, KETTLE);

    expect(await gameStatus(serviceWorker, KETTLE)).toBeNull();
    expect(await serialize(page)).toBe(before);
    expect(await pageLooks(page)).toBe(looks);
  });
}

test("a fault in a frame tears down, says the wizard tripped, and the page is byte-identical", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.goto(KETTLE);
  const before = await serialize(page);
  const looks = await pageLooks(page);
  const tripped = MESSAGES["toastTripped"]!.message;

  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  await play(page);
  await gameCall(serviceWorker, KETTLE, "injectFault");

  // The game ended as if dismissed: no game, no record, no relay; and the toast says why.
  await expect.poll(() => gameStatus(serviceWorker, KETTLE)).toBeNull();
  await expect.poll(() => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
  await expect.poll(() => pierceTexts(context, page)).toContain(tripped);
  expect(await htmlChildren(page)).toBe(3); // the toast alone

  // Gone after its time, and the page is as it was.
  await expect.poll(() => htmlChildren(page), { timeout: TOAST_MS + 2000 }).toBe(2);
  expect(await serialize(page)).toBe(before);
  expect(await pageLooks(page)).toBe(looks);
});

test.describe("with the back/forward cache, as players have it", () => {
  test.use({ backForwardCache: true });

  test("a page left in the cache restores byte-identical when it comes back to a game that ended", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.goto(KETTLE);
    const before = await serialize(page);
    const looks = await pageLooks(page);
    await page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1)); // page script state, to tell a restore from a reload

    await toggleGame(serviceWorker, KETTLE);
    await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
    await play(page);
    const whistle = articleUrl("Steam_whistle");
    await page.goto(whistle);
    // The game went along (the relay, ADR-016); ending it there keeps it from coming back.
    await expect.poll(async () => (await gameStatus(serviceWorker, whistle))?.playing).toBe(true);
    await toggleGame(serviceWorker, whistle);
    await expect.poll(() => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });

    // The cache kept the page with its game paused (M2 N1); back, the game hears it
    // ended (game.resume answers null) and tears down: the page restores.
    await page.goBack({ waitUntil: "commit" });
    expect(await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)).toBe(1);
    await expect.poll(() => serialize(page), { timeout: 15_000 }).toBe(before);
    expect(await pageLooks(page)).toBe(looks);
    expect(await gameStatus(serviceWorker, KETTLE)).toBeNull();
  });
});
