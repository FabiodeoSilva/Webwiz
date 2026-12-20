// Regression: URL-based test routing must not conceal a second copy of the same
// article. Explicitly identify both actual tabs before exercising ownership.
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, pageLooks, serialize, tabIdsAt, test, toggleGame, workerState } from "./fixtures";

test("two copies of the same article maintain one authoritative wizard", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(60_000);
  const url = articleUrl("Clockwork_kettle");
  const first = await context.newPage();
  await first.goto(url);
  const original = await tabIdsAt(sw, url);
  expect(original).toHaveLength(1);
  const a = original[0]!;
  const firstBefore = await serialize(first);
  const firstLooks = await pageLooks(first);

  const second = await context.newPage();
  await second.goto(url);
  const both = await tabIdsAt(sw, url);
  expect(both).toHaveLength(2);
  const b = both.find((id) => id !== a)!;
  expect(b).toBeDefined();
  await expect(gameStatus(sw, url)).rejects.toThrow("expected one tab");
  await expect(gameCall(sw, url, "level")).rejects.toThrow("expected one tab");

  await first.bringToFront();
  await toggleGame(sw, a);
  await expect.poll(async () => (await gameStatus(sw, a))?.playing).toBe(true);
  expect(await gameStatus(sw, b)).toBeNull();
  expect((await workerState(sw)).activeGame?.tabId).toBe(a);

  await second.bringToFront();
  await toggleGame(sw, b);
  await expect.poll(async () => (await gameStatus(sw, b))?.menu).toBe("claim");
  expect((await workerState(sw)).activeGame?.tabId).toBe(a);
  await second.keyboard.press("Enter");

  await expect.poll(() => gameStatus(sw, a), { timeout: 15_000 }).toBeNull();
  await expect.poll(async () => (await gameStatus(sw, b))?.playing, { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await workerState(sw)).activeGame?.tabId).toBe(b);
  expect(await serialize(first)).toBe(firstBefore);
  expect(await pageLooks(first)).toBe(firstLooks);
  expect(await htmlChildren(first)).toBe(2);

  await toggleGame(sw, b);
  await expect.poll(() => workerState(sw)).toMatchObject({ registered: [], activeGame: null });
  expect(await gameStatus(sw, a)).toBeNull();
  expect(await gameStatus(sw, b)).toBeNull();
});
