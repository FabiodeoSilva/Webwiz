// Link travel with a held item (extension doc, Sections 5.11, 5.13 and 7.3; M1 PR H),
// at 0 ms and, in the latency build, 250 ms. Interact (F) on a touched link to a
// main-namespace article tells the worker (game.linkUsed, with the item in hand) and
// navigates only after it acknowledged; the relay brings the game to the next page,
// where the wizard appears holding the same item, kept in activeGame while held. Back on the item's own page, it
// takes its hole again, so it is never on the page twice. Blocked links show their
// toast and do nothing.
import { readFileSync } from "node:fs";
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const TOASTER = articleUrl("Toaster");
const KETTLE = articleUrl("Kettle");
/** The placeholder wizard's box (render's WIZARD_SIZE). */
const WIZARD = { w: 18, h: 44 };

const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

const playing = async (page: Page, sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};

/** Stand the wizard over the first link in the article matching `selector`, then press F. */
const interactWith = async (page: Page, sw: Worker, url: string, selector: string) => {
  const at = await page.evaluate((sel) => {
    const a = [...document.querySelectorAll(`.mw-parser-output ${sel}`)].find((el) => el.getClientRects().length > 0)!;
    a.scrollIntoView({ block: "center" });
    const r = document.createRange();
    r.selectNodeContents(a);
    const b = r.getClientRects()[0]!;
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  }, selector);
  expect(await gameCall(sw, url, "placeWizard", { x: at.x - WIZARD.w / 2, y: at.y - WIZARD.h / 2 })).toBe(true);
  await page.keyboard.press("KeyF");
};

test("Toaster → Kettle holding a heading, then back: the same item, never lost, never twice", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await playing(page, serviceWorker, TOASTER);

  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker, TOASTER)).props.props[0]?.phase).toBe("carried");
  const held = (await status(serviceWorker, TOASTER)).props.props[0]!;
  expect(held).toMatchObject({ kind: "heading", from: "page", home: true });
  expect((await status(serviceWorker, TOASTER)).props.holes.open).toBe(1);

  // To Kettle: the item goes into activeGame before the navigation, and comes out on arrival.
  await interactWith(page, serviceWorker, TOASTER, 'a[href="/wiki/Kettle"]');
  await page.waitForURL(KETTLE, { timeout: 15_000 });
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
  const there = await status(serviceWorker, KETTLE);
  expect(there.props.props).toHaveLength(1);
  expect(there.props.props[0]).toMatchObject({ kind: "heading", from: "link", home: false, item: held.item });
  expect(there.props.holes.open).toBe(0); // it has no home here
  const worker = await workerState(serviceWorker);
  expect(worker.activeGame).toMatchObject({ spawn: { kind: "fromLink", linkText: "Kettle" } });
  expect(worker.held).toMatchObject({ id: held.item }); // kept while held (ADR-024, decision 4), in the Store (M2 S1)

  // Back to Toaster: the same item, home again, so its hole opens and the heading isn't there twice.
  await playing(page, serviceWorker, KETTLE);
  await interactWith(page, serviceWorker, KETTLE, 'a[href="/wiki/Toaster"]');
  await page.waitForURL(TOASTER, { timeout: 15_000 });
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
  const back = await status(serviceWorker, TOASTER);
  expect(back.props.props).toHaveLength(1);
  expect(back.props.props[0]).toMatchObject({ kind: "heading", from: "link", home: true, item: held.item });
  expect(back.props.holes.open).toBe(1);
  expect(back.props.holes.hidden + back.props.holes.text).toBeGreaterThan(0);
});

test("blocked links show their toast and do nothing", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await playing(page, serviceWorker, TOASTER);

  for (const [selector, reason, toast] of [
    ['a.external[href^="https://"]', "leaves-wiki", "toastPortalOutside"],
    ['a[href^="/wiki/Special:BookSources"]', "special-page", "toastPortalSealed"],
  ] as const) {
    await interactWith(page, serviceWorker, TOASTER, selector);
    await expect.poll(async () => (await status(serviceWorker, TOASTER)).links.last?.reason).toBe(reason);
    const s = await status(serviceWorker, TOASTER);
    expect(s.links).toMatchObject({ last: { touched: "page", outcome: "blocked" }, travelling: false });
    expect(s.targeting.notice).toBe(MESSAGES[toast]!.message);
  }
  expect(page.url()).toBe(TOASTER);
  expect((await workerState(serviceWorker)).activeGame).toMatchObject({ spawn: { kind: "top" } }); // the worker heard nothing
});

test("a link prop: click it to follow its link, empty-handed", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await playing(page, serviceWorker, TOASTER);

  // A word of a paragraph link (the wizard grabs words, ADR-023 decision 5): a link prop that keeps the link's path.
  const word = await page.evaluate(() => {
    for (const a of document.querySelectorAll<HTMLAnchorElement>(".mw-parser-output > p a[href^='/wiki/']:not([href*=':'])")) {
      const n = a.firstChild;
      if (!(n instanceof Text) || !/^[A-Za-z]{5,}/.test(n.data)) continue;
      a.scrollIntoView({ block: "center" });
      const r = document.createRange();
      r.setStart(n, 0);
      r.setEnd(n, 5);
      const b = r.getClientRects()[0]!;
      return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height, href: a.getAttribute("href")! };
    }
    throw new Error("no paragraph link");
  });
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: word.x, y: word.y - 80 });
  await expect.poll(async () => (await status(serviceWorker, TOASTER)).wizard.onGround).toBe(true);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", { x: word.x + word.w / 2, y: word.y + word.h / 2 })).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker, TOASTER)).props.props[0]?.phase).toBe("carried");
  expect((await status(serviceWorker, TOASTER)).props.props[0]).toMatchObject({ kind: "link", linked: true });
  await gameCall(serviceWorker, TOASTER, "dropCarried");
  await expect.poll(async () => (await status(serviceWorker, TOASTER)).props.props[0]?.phase, { timeout: 15_000 }).toBe("resting");

  const at = (await status(serviceWorker, TOASTER)).props.props[0]!.at!;
  await page.evaluate((y) => window.scrollTo(0, y - 400), at.y);
  const view = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  // Not a saved page: a stand-in, so the navigation completes.
  await context.route(`https://en.wikipedia.org${word.href}`, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Elsewhere</title><p>Another article.</p>" }));
  await page.mouse.click(at.x - view.x, at.y - view.y);
  await page.waitForURL(`https://en.wikipedia.org${word.href}`, { timeout: 15_000 });
  const record = (await workerState(serviceWorker)).activeGame;
  expect(record).toMatchObject({ spawn: { kind: "fromLink" } });
  expect(record).not.toHaveProperty("held"); // nothing in hand: nothing goes along
});
