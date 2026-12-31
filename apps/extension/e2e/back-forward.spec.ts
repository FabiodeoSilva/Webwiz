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

test("an element hole open while the page is in the cache: back, it's still hidden and still follows the page; dismiss restores exactly (H2)", async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = { doc: await serialize(page), looks: await pageLooks(page) };
  await keep(page);
  const img = await page.evaluate(async () => {
    const el = document.querySelector<HTMLImageElement>(".mw-parser-output figure img")!;
    el.scrollIntoView({ block: "center" });
    await el.decode().catch(() => undefined);
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY, left: b.left + scrollX, top: b.top + scrollY };
  });
  /** The figure's image: hidden or not, and our sheet in the page's list, read at the next frame. */
  const look = () =>
    page.evaluate(
      () =>
        new Promise<{ visibility: string; adopted: number }>((resolve) =>
          requestAnimationFrame(() =>
            resolve({ visibility: getComputedStyle(document.querySelector(".mw-parser-output figure img")!).visibility, adopted: document.adoptedStyleSheets.length }),
          ),
        ),
    );
  await toggleGame(serviceWorker, TOASTER);
  await playing(serviceWorker, TOASTER);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: img.left - 40, y: img.top });
  await expect.poll(async () => { const { wizard } = (await gameStatus(serviceWorker, TOASTER))!; return wizard.onGround || wizard.hanging; }).toBe(true);
  await page.evaluate((y) => window.scrollTo(0, y - 300), img.top);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", { x: img.x, y: img.y })).not.toBeNull();
  await inHand(serviceWorker, TOASTER);
  // Away from the pictures above: held over his head, the picture would be inside them, and a
  // release inside a wall is refused (ADR-031, triage ruling 3).
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: img.left - 330, y: img.top });
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))!.wizard.onGround).toBe(true);
  // Put it down: a prop lying on its page stays across the cache, and so does its hole. A hard landing may
  // break the picture into pieces (image pieces), and may knock words loose from the line it lands on (an
  // impact fracture, L1–L8: the sweep of 2026-12-27 saw it in 7 runs of 12); the picture is there, and
  // everything on the page is at rest.
  await gameCall(serviceWorker, TOASTER, "dropCarried");
  await expect
    .poll(async () => { const ps = (await gameStatus(serviceWorker, TOASTER))!.props.props; return ps.some((p) => p.kind === "image") && ps.every((p) => p.phase === "resting"); }, { timeout: 15_000 })
    .toBe(true);
  expect(await look()).toEqual({ visibility: "hidden", adopted: 1 });
  expect((await gameStatus(serviceWorker, TOASTER))!.props.holes).toMatchObject({ hidden: 1, sheet: true, observing: true });

  // A → B: Kettle's game starts (the relay, ADR-016), then Back to Toaster from the cache.
  await page.goto(KETTLE);
  await playing(serviceWorker, KETTLE);
  await pausedThenResumed(page, serviceWorker, TOASTER, 1, () => page.goBack({ waitUntil: "commit" }));
  expect(await look()).toEqual({ visibility: "hidden", adopted: 1 });
  expect((await gameStatus(serviceWorker, TOASTER))!.props.holes).toMatchObject({ hidden: 1, sheet: true, observing: true, dropped: false });
  // Still following the page: the site inserts a node before the figure; the same image stays hidden.
  const tracked = (await gameStatus(serviceWorker, TOASTER))!.props.holes.tracked;
  await page.evaluate(() => document.querySelector(".mw-parser-output figure")!.before(document.createElement("p")));
  expect(await look()).toEqual({ visibility: "hidden", adopted: 1 });
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))!.props.holes.tracked).toBe(tracked + 1);
  await page.evaluate(() => document.querySelector(".mw-parser-output figure")!.previousElementSibling!.remove());

  await toggleGame(serviceWorker, TOASTER); // dismiss
  await expect.poll(look).toEqual({ visibility: "visible", adopted: 0 });
  await expect.poll(() => serialize(page)).toBe(before.doc);
  await expect.poll(() => pageLooks(page)).toBe(before.looks);
});
