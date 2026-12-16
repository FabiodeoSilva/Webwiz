// Audio players (M2 A2; Section 5.13's third row), at 0 ms and, in the latency build,
// 250 ms. Kettle's article has a player (a kettle's whistle, as MediaWiki serves it:
// <audio controls data-mw-tmh>). Standing on it plays nothing; F plays it (the key
// press is the user activation), F again pauses it, and nothing travels.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame, WIZARD } from "./fixtures";

const KETTLE = articleUrl("Kettle");
/** The placeholder wizard's box (render's WIZARD_SIZE). */
const PLAYER = ".mw-parser-output audio[data-mw-tmh]";

const status = async (sw: Worker) => (await gameStatus(sw, KETTLE))!;
/** The media events the page saw, in its own world. */
const mediaEvents = (page: Page) => page.evaluate(() => (window as unknown as { __media: string[] }).__media);

test("standing on an audio player plays nothing; F plays it, F again pauses it", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(KETTLE);
  const before = await serialize(page);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __media: string[] }).__media = seen;
    for (const type of ["play", "pause"]) document.addEventListener(type, () => seen.push(type), true);
  });

  await toggleGame(sw, KETTLE);
  await expect.poll(async () => (await gameStatus(sw, KETTLE))?.wizard.ground, { timeout: 15_000 }).toBe("platform");

  // On the player, without F: nothing plays. (Measured each time: the page's layout
  // still settles while images load.)
  const stand = async () => {
    const top = await page.evaluate((sel) => {
      const a = document.querySelector(sel)!;
      a.scrollIntoView({ block: "center" });
      const r = a.getBoundingClientRect();
      return { x: r.right - 8 + scrollX, y: r.top + scrollY };
    }, PLAYER);
    // At the player's right end: in its middle his feet also touch the file's title link above it.
    expect(await gameCall(sw, KETTLE, "placeWizard", { x: top.x - WIZARD.w, y: top.y - WIZARD.h - 2 })).toBe(true);
    await expect.poll(async () => (await status(sw)).wizard, { timeout: 10_000 }).toMatchObject({ onGround: true, ground: "solid" });
  };
  await stand();
  await page.waitForTimeout(1000);
  expect(await mediaEvents(page)).toEqual([]);

  // F plays it; F again pauses it.
  await stand();
  await page.keyboard.press("KeyF");
  await expect.poll(() => mediaEvents(page), { timeout: 10_000 }).toEqual(["play"]);
  expect((await status(sw)).links.last).toMatchObject({ touched: "page", outcome: "played" });
  await stand();
  await page.keyboard.press("KeyF");
  await expect.poll(() => mediaEvents(page), { timeout: 10_000 }).toEqual(["play", "pause"]);
  expect((await status(sw)).links.last).toMatchObject({ touched: "page", outcome: "paused" });
  expect(page.url()).toBe(KETTLE);

  await toggleGame(sw, KETTLE); // dismiss
  expect(await gameStatus(sw, KETTLE)).toBeNull();
  expect(await serialize(page)).toBe(before);
});
