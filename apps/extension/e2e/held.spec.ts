// What's in hand goes everywhere the wizard goes (ADR-024, decisions 4 and 5), at
// 0 ms and, in the latency build, 250 ms. Every confirmed grab writes the item to
// activeGame through the worker, so a plain mouse click on a page link and then
// Back both arrive holding it, and on its own page it takes its hole again: one
// item, never two. An image carries its picture, so on another page it draws as
// the image and throws like anything else.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const KETTLE = articleUrl("Kettle");

const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

const playing = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};

const carriedOn = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
  return status(sw, url);
};

/**
 * A plain mouse click on the first visible link to Kettle, nowhere near the wizard's
 * reach ring: the page's own navigation. The wizard stands on the link's line, far
 * to the side, and the link is measured only once he's down (the camera follows him).
 */
const clickKettleLink = async (page: Page, sw: Worker, url: string) => {
  const doc = await page.evaluate(() => {
    const a = [...document.querySelectorAll('.mw-parser-output a[href="/wiki/Kettle"]')].find((el) => el.getClientRects().length > 0)!;
    a.scrollIntoView({ block: "center" });
    const b = a.getClientRects()[0]!;
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  });
  expect(await gameCall(sw, url, "placeWizard", { x: doc.x > 640 ? doc.x - 300 : doc.x + 300, y: doc.y - 60 })).toBe(true);
  await expect.poll(async () => (await status(sw, url)).wizard.onGround, { timeout: 15_000 }).toBe(true);
  // Measured once the camera has stopped, and inside the viewport.
  const measure = () =>
    page.evaluate(() => {
      const a = [...document.querySelectorAll('.mw-parser-output a[href="/wiki/Kettle"]')].find((el) => el.getClientRects().length > 0)!;
      const b = a.getClientRects()[0]!;
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2), sy: scrollY, vh: innerHeight };
    });
  let at = await measure();
  await expect
    .poll(async () => {
      const before = at;
      at = await measure();
      return at.sy === before.sy && at.y > 0 && at.y < at.vh;
    }, { intervals: [200], timeout: 15_000 })
    .toBe(true);
  await page.mouse.click(at.x, at.y);
};

test("holding a heading, a mouse click on a page link and then Back both arrive holding it, never twice", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await playing(serviceWorker, TOASTER);

  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  const held = (await carriedOn(serviceWorker, TOASTER)).props.props[0]!;
  // Written on the grant, before anything follows a link.
  await expect.poll(async () => (await workerState(serviceWorker)).held?.id).toBe(held.item);

  await clickKettleLink(page, serviceWorker, TOASTER);
  await page.waitForURL(KETTLE, { timeout: 15_000 });
  const there = await carriedOn(serviceWorker, KETTLE);
  expect(there.props.props).toHaveLength(1);
  expect(there.props.props[0]).toMatchObject({ kind: "heading", from: "link", home: false, item: held.item });
  expect((await workerState(serviceWorker)).held?.id).toBe(held.item); // kept while held

  // Back: home again, so its hole opens and the heading isn't on the page twice.
  await page.goBack();
  await page.waitForURL(TOASTER, { timeout: 15_000 });
  const back = await carriedOn(serviceWorker, TOASTER);
  expect(back.props.props).toHaveLength(1);
  expect(back.props.props[0]).toMatchObject({ kind: "heading", from: "link", home: true, item: held.item });
  expect(back.props.holes.open).toBe(1);

  // Put down: out of the hands, so a reload starts empty-handed.
  await page.keyboard.press("KeyR");
  await expect.poll(async () => (await workerState(serviceWorker)).activeGame).not.toHaveProperty("held");
});

test("an image carried Toaster → Kettle draws as the image, and can be thrown", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await playing(serviceWorker, TOASTER);

  const at = await page.evaluate(() => {
    const img = [...document.querySelectorAll<HTMLImageElement>(".mw-parser-output figure img")].find((el) => el.getClientRects().length > 0)!;
    img.scrollIntoView({ block: "center" });
    const b = img.getBoundingClientRect();
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  });
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", at)).not.toBeNull();
  const held = (await carriedOn(serviceWorker, TOASTER)).props.props[0]!;
  expect(held).toMatchObject({ kind: "image", from: "page", look: "image" });
  // Written by the hand operation, one round trip after the grab (H1c): wait for it, as above.
  await expect.poll(async () => (await workerState(serviceWorker)).held?.id).toBe(held.item);
  const record = (await workerState(serviceWorker)).held;
  expect(record?.snapshot.img?.src).toMatch(/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//);

  await clickKettleLink(page, serviceWorker, TOASTER);
  await page.waitForURL(KETTLE, { timeout: 15_000 });
  const there = await carriedOn(serviceWorker, KETTLE);
  expect(there.props.props[0]).toMatchObject({ kind: "image", from: "link", home: false, item: held.item, look: "image" });

  await playing(serviceWorker, KETTLE);
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await status(serviceWorker, KETTLE)).props.props[0]?.phase, { timeout: 15_000 }).not.toBe("carried");
  await expect.poll(async () => (await workerState(serviceWorker)).activeGame).not.toHaveProperty("held");
});
