// Diagnostics only (never merged): the steps of "after the game ends, each page from it wakes the
// worker once at most", logging the summon page's isolated world and the relay count at each step.
import { articleUrl, expect, gameStatus, test, toggleGame, workerState } from "./fixtures";
const KETTLE = articleUrl("Clockwork_kettle");
const WHISTLE = articleUrl("Steam_whistle");
test.use({ backForwardCache: true });
const flags = (sw: import("@playwright/test").Worker, url: string) =>
  sw.evaluate(async (u) => {
    const g = globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id?: number }[]> } }; __webwizE2E: { worldFlags(id: number): Promise<unknown> } };
    const [tab] = await g.chrome.tabs.query({ url: u });
    return tab?.id === undefined ? "no tab" : g.__webwizE2E.worldFlags(tab.id);
  }, url);
test("diag", async ({ context, serviceWorker }) => {
  const log: string[] = [];
  const t0 = Date.now();
  const note = (s: string) => log.push(`${Date.now() - t0} ms ${s}`);
  const page = await context.newPage();
  await page.goto(KETTLE);
  await page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1));
  await toggleGame(serviceWorker, KETTLE);
  note(`after toggle: kettle ${JSON.stringify(await flags(serviceWorker, KETTLE))}, msgs ${(await workerState(serviceWorker)).relayMessages}`);
  await page.goto(WHISTLE);
  note(`whistle loaded: msgs ${(await workerState(serviceWorker)).relayMessages}`);
  await expect.poll(async () => (await gameStatus(serviceWorker, WHISTLE))?.page.pageId).toBe(4212346);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await workerState(serviceWorker)).registered).toEqual([]);
  const before = (await workerState(serviceWorker)).relayMessages;
  note(`game ended: msgs ${before}`);
  await page.goBack({ waitUntil: "commit" });
  const kept = await page.evaluate(() => (window as unknown as { __kept?: number }).__kept === 1);
  await page.waitForTimeout(1000);
  note(`back on kettle: from cache ${kept}, kettle ${JSON.stringify(await flags(serviceWorker, KETTLE))}, msgs ${(await workerState(serviceWorker)).relayMessages}`);
  console.log(`DIAG ${log.join(" | ")}`);
});
