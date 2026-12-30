// R3 (external review 2026-12-30, finding 4) in the real extension: a page restored
// from the back/forward cache shows the worker's consent, not what it showed when it
// went into the cache. Here the player turns stats on while the page is away (on the
// next page, or in another tab); back on it, Privacy shows stats on, and the game
// shares them. Control: with nothing changed, it shows what it showed before.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const KETTLE = articleUrl("Kettle");

test.use({ backForwardCache: true });

const setConsent = (sw: Worker, change: { telemetry?: boolean; crashReports?: boolean }) =>
  sw.evaluate((c) => (globalThis as unknown as { __webwizE2E: { setConsent(change: unknown): Promise<unknown> } }).__webwizE2E.setConsent(c), change);
const playing = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};
const restored = (page: Page) => page.evaluate(() => (window as unknown as { __kept?: number }).__kept === 1);

/** Summons on Toaster, follows to Kettle (Toaster into the cache), changes consent there if asked, and comes back. */
const awayAndBack = async (page: Page, sw: Worker, meanwhile: () => Promise<unknown>) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1));
  await toggleGame(sw, TOASTER);
  await playing(sw, TOASTER);
  expect((await gameStatus(sw, TOASTER))!.privacy).toEqual({ shown: { telemetry: false, crashReports: false }, sharesStats: false });
  await page.goto(KETTLE);
  await playing(sw, KETTLE);
  await meanwhile();
  await page.goBack({ waitUntil: "commit" });
  expect(await restored(page)).toBe(true); // really from the cache
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.cache.resumed, { timeout: 15_000 }).toBe(1);
};

test("control: nothing changed while away, and Privacy shows what it showed", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await awayAndBack(page, serviceWorker, async () => undefined);
  expect((await gameStatus(serviceWorker, TOASTER))!.privacy).toEqual({ shown: { telemetry: false, crashReports: false }, sharesStats: false });
});

test("stats turned on while the page was away: back on it, Privacy shows them on, and the game shares them", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await awayAndBack(page, serviceWorker, () => setConsent(serviceWorker, { telemetry: true }));
  expect((await gameStatus(serviceWorker, TOASTER))!.privacy).toEqual({ shown: { telemetry: true, crashReports: false }, sharesStats: true });
});
