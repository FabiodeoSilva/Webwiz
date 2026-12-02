// CI gate "zero idle cost", page half (extension doc, Sections 1.2 and 11.1):
// browsing without summoning injects nothing. Each page must be byte-identical
// to the same page in a browser without the extension.
// (The service-worker half is test/zero-idle-listeners.test.ts.)
import { chromium } from "@playwright/test";
import { articleUrl, expect, serialize, serveWikipedia, test, toggleGame, workerState } from "./fixtures";

const TITLES = ["Clockwork_kettle", "Steam_whistle", "Clockwork_kettle"];

test("browsing without a summon leaves every page untouched", async ({ context, serviceWorker }) => {
  const control = await chromium.launch();
  const controlContext = await control.newContext();
  await serveWikipedia(controlContext);
  try {
    const page = await context.newPage();
    const plain = await controlContext.newPage();
    for (const title of TITLES) {
      await page.goto(articleUrl(title));
      await plain.goto(articleUrl(title));
      await page.waitForTimeout(500); // room for anything that would inject late
      expect(await serialize(page)).toBe(await serialize(plain));
      expect(await page.evaluate(() => document.documentElement.children.length)).toBe(2); // <head> and <body> only
    }
    // Nothing registered, so nothing ran and nothing messaged the worker (ADR-016).
    expect(await workerState(serviceWorker)).toMatchObject({ registered: [], relayMessages: 0 });
  } finally {
    await control.close();
  }
});

test("after a summon and a dismiss, no content scripts remain registered", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.goto(url);
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual(["relay"]);
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
});
