// The back/forward cache (M2 N1, Section 7.4), as players have it. A page going into
// the cache keeps its game, paused; coming back, the game asks the worker before it
// plays again (game.resume) and holds what the Store holds. Once the game ends,
// every page left restores byte-identical when it comes back. At 0 ms and, in the
// latency build, 250 ms.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const KETTLE = articleUrl("Kettle");

test.use({ backForwardCache: true });

/** Page script state survives only a restore from the cache, never a reload. */
const keep = (page: Page) => page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1));
const restored = (page: Page) => page.evaluate(() => (window as unknown as { __kept?: number }).__kept === 1);

const playing = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};
/** The prop in hand on this page, once there is one. */
const inHand = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.props.props.find((p) => p.phase === "carried")?.item, { timeout: 15_000 }).toBeTruthy();
  return (await gameStatus(sw, url))!.props.props.find((p) => p.phase === "carried")!;
};
/** Keeps the worker busy, so a restored page waits for game.resume's answer a while. */
const holdWorker = (sw: Worker, ms: number) =>
  sw.evaluate((ms) => {
    const until = Date.now() + ms;
    while (Date.now() < until);
  }, ms);
/**
 * The page's own game, the one that went into the cache (`times` times so far), resumed
 * once the worker answered: the wizard paused, then played on. The worker is held busy
 * meanwhile, so the game really waits for game.resume's answer.
 */
const pausedThenResumed = async (page: Page, sw: Worker, url: string, times: number, go: () => Promise<unknown>) => {
  const busy = holdWorker(sw, 600);
  await go();
  expect(await restored(page)).toBe(true); // really from the cache
  expect(await page.evaluate(() => location.href)).toBe(url);
  await busy;
  await expect.poll(async () => (await gameStatus(sw, url))?.cache, { timeout: 15_000 }).toEqual({ stored: times, resumed: times });
  expect((await gameStatus(sw, url))?.parked).toBe(false);
};

test("Toaster → Kettle, Back, Forward: paused then resumed on each, holding the same item; every page left restores", async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(KETTLE);
  const kettleBefore = { doc: await serialize(page), looks: await pageLooks(page) };
  await page.goto(TOASTER);
  const toasterBefore = { doc: await serialize(page), looks: await pageLooks(page) };
  await keep(page);
  await toggleGame(serviceWorker, TOASTER);
  await playing(serviceWorker, TOASTER);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  const held = (await inHand(serviceWorker, TOASTER)).item;
  await expect.poll(async () => (await workerState(serviceWorker)).held?.id).toBe(held);

  // A → B: Kettle's game starts holding it (the relay, ADR-016).
  await page.goto(KETTLE);
  await keep(page);
  expect((await inHand(serviceWorker, KETTLE)).item).toBe(held);

  // Back: Toaster from the cache, paused until the worker answers, then playing on, the
  // heading in hand where it was lifted: one hole, one prop, nothing arriving twice.
  await pausedThenResumed(page, serviceWorker, TOASTER, 1, () => page.goBack({ waitUntil: "commit" }));
  const back = (await gameStatus(serviceWorker, TOASTER))!;
  expect(back.props.props).toHaveLength(1);
  expect(back.props.props[0]).toMatchObject({ phase: "carried", item: held, home: true, from: "page" });
  expect(back.props.holes.open).toBe(1);
  expect(back.playing).toBe(true);
  expect((await workerState(serviceWorker)).activeGame).toMatchObject({ lastPage: { pageId: back.page!.pageId } });

  // Forward: Kettle from the cache, the same.
  await pausedThenResumed(page, serviceWorker, KETTLE, 1, () => page.goForward({ waitUntil: "commit" }));
  const forward = (await gameStatus(serviceWorker, KETTLE))!;
  expect(forward.props.props).toHaveLength(1);
  expect(forward.props.props[0]).toMatchObject({ phase: "carried", item: held, home: false });
  expect((await workerState(serviceWorker)).held?.id).toBe(held);

  // Dismissed on Kettle: it restores at once; Toaster, back from the cache, finds the
  // game over and restores too, its hole closed. The item stays in the Store's hand.
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(() => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
  expect(await serialize(page)).toBe(kettleBefore.doc);
  expect(await pageLooks(page)).toBe(kettleBefore.looks);
  await page.goBack({ waitUntil: "commit" });
  expect(await restored(page)).toBe(true);
  await expect.poll(() => serialize(page), { timeout: 15_000 }).toBe(toasterBefore.doc);
  expect(await pageLooks(page)).toBe(toasterBefore.looks);
  expect(await gameStatus(serviceWorker, TOASTER)).toBeNull();
  expect((await workerState(serviceWorker)).activeGame).toBeNull();
});

test("an item that changed hands while the page was away: the Store's hand wins on the way back", async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await keep(page);
  await toggleGame(serviceWorker, TOASTER);
  await playing(serviceWorker, TOASTER);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  const held = (await inHand(serviceWorker, TOASTER)).item;
  await expect.poll(async () => (await workerState(serviceWorker)).held?.id).toBe(held);

  // On Kettle, the heading goes into the bag (I).
  await page.goto(KETTLE);
  await inHand(serviceWorker, KETTLE);
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await workerState(serviceWorker)).held ?? null, { timeout: 15_000 }).toBeNull();

  // Back: Toaster's page still showed it in hand; the Store says the hands are empty, so
  // it leaves them and its hole closes. Nothing is in hand, nothing on the page.
  await pausedThenResumed(page, serviceWorker, TOASTER, 1, () => page.goBack({ waitUntil: "commit" }));
  const back = (await gameStatus(serviceWorker, TOASTER))!;
  expect(back.props.props).toEqual([]);
  expect(back.props.holes.open).toBe(0);
  expect(back.playing).toBe(true);
});
