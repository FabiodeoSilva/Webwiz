// An update while playing (M2 N2, Section 7.4): the running game is orphaned, so it
// tears down and says so; the new worker's onInstalled puts the item in hand into
// the bag before it clears the game, so an update loses nothing. At 0 ms and, in the
// latency build, 250 ms.
import { readFileSync } from "node:fs";
import type { Worker } from "@playwright/test";
import { TOAST_MS } from "../lib/timings";
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, pageLooks, pierceTexts, reloadExtension, serialize, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

const KETTLE = articleUrl("Kettle");
const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;

const playing = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};

test("reloading the extension mid-game with an item in hand: the toast, a byte-identical page, the item in the bag at the next summon", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const updated = MESSAGES["toastUpdated"]!.message;
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(KETTLE);
  const before = await serialize(page);
  const looks = await pageLooks(page);

  await toggleGame(serviceWorker, KETTLE);
  await playing(serviceWorker, KETTLE);
  expect(await gameCall(serviceWorker, KETTLE, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await workerState(serviceWorker)).held?.id, { timeout: 15_000 }).toBeTruthy();
  const held = (await workerState(serviceWorker)).held!.id;

  // The update: the extension is reloaded, a new worker starts.
  const worker = await reloadExtension(context);
  await page.bringToFront();

  // The orphaned game notices on its own (no request needed), tears down and says so.
  await expect.poll(() => pierceTexts(context, page), { timeout: 10_000 }).toContain(updated);
  expect(await htmlChildren(page)).toBe(3); // the toast alone
  await expect.poll(() => htmlChildren(page), { timeout: TOAST_MS + 2000 }).toBe(2);
  expect(await serialize(page)).toBe(before);
  expect(await pageLooks(page)).toBe(looks);

  // The new worker: no game, no relay, the item in the bag.
  await expect.poll(() => workerState(worker), { timeout: 10_000 }).toMatchObject({ registered: [], activeGame: null, held: null });
  expect((await workerState(worker)).inventory.items).toEqual([expect.objectContaining({ id: held, held: false })]);

  // The next summon: empty hands, and the bag shows it.
  await toggleGame(worker, KETTLE);
  await playing(worker, KETTLE);
  expect((await gameStatus(worker, KETTLE))!.props.props).toEqual([]);
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await gameStatus(worker, KETTLE))?.bag.shown, { timeout: 15_000 }).toEqual([held]);
});
