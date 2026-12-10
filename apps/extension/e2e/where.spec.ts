// Where's my wizard (M2 N3, Section 6.3): one game at a time, across tabs. Summoning
// in a second tab while the game runs in the first shows the claim card; Yes brings
// him over holding his item (one wizard, one item), No leaves him. The badges notice
// shows once per profile, on the first stow. At 0 ms and, in the latency build, 250 ms.
import { readFileSync } from "node:fs";
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, pageLooks, pierceTexts, serialize, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const KETTLE = articleUrl("Kettle");
const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const text = (key: string) => MESSAGES[key]!.message;

const playing = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};
const open = async (context: import("@playwright/test").BrowserContext, url: string): Promise<Page> => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  return page;
};
/** Grabs the first heading and waits for the worker to hold it; returns its item ID. */
const grabHeading = async (sw: Worker, page: Page, url: string): Promise<string> => {
  expect(await gameCall(sw, url, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await workerState(sw)).held?.id, { timeout: 15_000 }).toBeTruthy();
  return (await workerState(sw)).held!.id;
};
/** Summons in `page`'s tab while the game runs elsewhere: the claim card, play paused. */
const summonElsewhere = async (sw: Worker, page: Page, url: string) => {
  await page.bringToFront();
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.menu, { timeout: 15_000 }).toBe("claim");
  expect((await gameStatus(sw, url))!.paused).toBe(true);
  expect(await pierceTexts(page.context(), page)).toContain(text("claimIntro"));
};
/** How many tabs run a game. */
const gamesRunning = async (sw: Worker, urls: string[]) => (await Promise.all(urls.map((u) => gameStatus(sw, u)))).filter((s) => s !== null).length;
const carried = async (sw: Worker, url: string) => (await gameStatus(sw, url))?.props.props.filter((p) => p.phase === "carried").map((p) => p.item) ?? [];

test("bring him here: the game moves holding its item (one wizard, one item); the badges notice shows on the first stow only", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(120_000);
  const toaster = await open(context, TOASTER);
  const kettle = await open(context, KETTLE);
  const toasterBefore = await serialize(toaster);

  await toaster.bringToFront();
  await toggleGame(sw, TOASTER);
  await playing(sw, TOASTER);
  const held = await grabHeading(sw, toaster, TOASTER);

  // The second tab asks; the first plays on, the worker unchanged.
  const recorded = (await workerState(sw)).activeGame;
  await summonElsewhere(sw, kettle, KETTLE);
  expect(await gamesRunning(sw, [TOASTER, KETTLE])).toBe(2);
  expect((await workerState(sw)).activeGame).toEqual(recorded);

  // Yes (the card's first button has the focus): one wizard, here, holding it.
  await kettle.keyboard.press("Enter");
  await expect.poll(() => gameStatus(sw, TOASTER), { timeout: 15_000 }).toBeNull();
  await expect.poll(() => carried(sw, KETTLE), { timeout: 15_000 }).toEqual([held]);
  const kettleNow = (await gameStatus(sw, KETTLE))!;
  expect(kettleNow.menu).toBeNull();
  expect(kettleNow.paused).toBe(false);
  expect(await gamesRunning(sw, [TOASTER, KETTLE])).toBe(1);
  expect((await workerState(sw)).activeGame?.lastPage?.pageId).toBe(kettleNow.page?.pageId);
  expect((await workerState(sw)).inventory.items.map((i) => [i.id, i.held])).toEqual([[held, true]]);
  await expect.poll(() => serialize(toaster), { timeout: 10_000 }).toBe(toasterBefore); // the first tab's page restores

  // The first stow: in the bag, and the notice, once.
  await kettle.keyboard.press("KeyI");
  await expect.poll(async () => (await workerState(sw)).held, { timeout: 15_000 }).toBeNull();
  await expect.poll(async () => (await gameStatus(sw, KETTLE))?.notices.shown, { timeout: 15_000 }).toEqual(["badges"]);
  expect(await pierceTexts(context, kettle)).toContain(text("noticeBadges"));
  const announced = (await gameStatus(sw, KETTLE))!.targeting.announced;
  expect(announced.startsWith("Put in the bag"), "the stow is still announced, the notice after it").toBe(true);
  expect(announced.endsWith(text("noticeBadges"))).toBe(true);

  // Back to the first tab, a second item stowed there: no notice this time.
  await summonElsewhere(sw, toaster, TOASTER);
  await toaster.keyboard.press("Enter");
  await expect.poll(() => gameStatus(sw, KETTLE), { timeout: 15_000 }).toBeNull();
  await playing(sw, TOASTER);
  expect(await carried(sw, TOASTER)).toEqual([]); // the bag kept the first one
  const second = await grabHeading(sw, toaster, TOASTER);
  await toaster.keyboard.press("KeyI");
  await expect.poll(async () => (await workerState(sw)).inventory.items.map((i) => [i.id, i.held]), { timeout: 15_000 }).toEqual([
    [held, false],
    [second, false],
  ]);
  await toaster.waitForTimeout(1500); // the worker's answer about the notice has come by now
  expect((await gameStatus(sw, TOASTER))!.notices.shown).toEqual([]);
  expect(await pierceTexts(context, toaster)).not.toContain(text("noticeBadges"));
});

test("leave him there: Esc on the card tears this tab down, byte-identical; the first tab keeps him and his item", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(90_000);
  const toaster = await open(context, TOASTER);
  const kettle = await open(context, KETTLE);
  const kettleBefore = await serialize(kettle);
  const kettleLooks = await pageLooks(kettle);

  await toaster.bringToFront();
  await toggleGame(sw, TOASTER);
  await playing(sw, TOASTER);
  const held = await grabHeading(sw, toaster, TOASTER);
  const recorded = (await workerState(sw)).activeGame;

  await summonElsewhere(sw, kettle, KETTLE);
  await kettle.keyboard.press("Escape");
  await expect.poll(() => gameStatus(sw, KETTLE), { timeout: 15_000 }).toBeNull();
  expect(await htmlChildren(kettle)).toBe(2);
  expect(await serialize(kettle)).toBe(kettleBefore);
  expect(await pageLooks(kettle)).toBe(kettleLooks);

  expect((await workerState(sw)).activeGame).toEqual(recorded);
  expect((await workerState(sw)).held?.id).toBe(held);
  expect(await carried(sw, TOASTER)).toEqual([held]);

  // Asked again, the card comes again: No didn't end anything.
  await summonElsewhere(sw, kettle, KETTLE);
});
