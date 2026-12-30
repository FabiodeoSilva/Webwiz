// R1 (external review 2026-12-30, finding 1) in the real extension: the worker's
// Store write fails three times in a row (storage throws, so the router answers
// `internal`). The game asks the same operation again, gives up after three tries,
// renews its claim (a fresh namespace) and reads the Store; the next grab saves.
// Control: with no fault, the same grab saves in the claim it started in.
import type { Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");

/** The worker's chrome.storage.local (no chrome types in the e2e project). */
type Local = { set(items: Record<string, unknown>): Promise<void>; __tries?: number; __failed?: number };
/** The namespace of the worker's current claim. */
const nsOf = async (sw: Worker) => ((await workerState(sw)).activeGame as { ns?: string } | null)?.ns;

/** The next `n` writes of the inventory throw; counts the writes tried. */
const failInventoryWrites = (sw: Worker, n: number) =>
  sw.evaluate((count) => {
    const local = (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local;
    const set = local.set.bind(local);
    let left = count;
    local.__tries = 0;
    local.__failed = 0;
    local.set = (items: Record<string, unknown>) => {
      if ("inventory" in items) {
        local.__tries = (local.__tries ?? 0) + 1;
        if (left > 0) {
          left--;
          local.__failed = (local.__failed ?? 0) + 1;
          return Promise.reject(new Error("e2e: storage failed"));
        }
      }
      return set(items);
    };
  }, n);
/** How many writes the fault made fail: the fault fired (architect, 12-30). */
const failedWrites = (sw: Worker) => sw.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local.__failed ?? 0);
const triedWrites = (sw: Worker) => sw.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: Local } } }).chrome.storage.local.__tries ?? 0);

const start = async (context: import("@playwright/test").BrowserContext, sw: Worker) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
  return page;
};

test("control: a grab saves in the claim it started in", async ({ context, serviceWorker }) => {
  const page = await start(context, serviceWorker);
  const ns = await nsOf(serviceWorker);
  await failInventoryWrites(serviceWorker, 0);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await workerState(serviceWorker)).held, { timeout: 10_000 }).not.toBeNull();
  expect(await nsOf(serviceWorker)).toBe(ns);
  expect(await triedWrites(serviceWorker)).toBe(1);
});

test("three failed writes: the game gives up on that operation, renews its claim, and the next grab saves", async ({ context, serviceWorker }) => {
  const page = await start(context, serviceWorker);
  const ns = await nsOf(serviceWorker);
  expect(ns).toBeTruthy();
  await failInventoryWrites(serviceWorker, 3);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  // Asked three times, the same operation, and then a fresh claim.
  await expect.poll(() => nsOf(serviceWorker), { timeout: 10_000 }).not.toBe(ns);
  expect(await triedWrites(serviceWorker)).toBe(3);
  expect(await failedWrites(serviceWorker)).toBe(3);
  expect((await workerState(serviceWorker)).held).toBeNull(); // nothing was saved
  // The hand shows what's saved: empty. A grab now saves, in the new claim, with no reload.
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.props.props.some((p) => p.phase === "carried"), { timeout: 10_000 }).toBe(false);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await workerState(serviceWorker)).held, { timeout: 10_000 }).not.toBeNull();
  expect(await triedWrites(serviceWorker)).toBe(4);
});

// The reviewer's case (triage follow-up, 12-30): one write fails, once. The game asks
// the same operation again, which saves; a later operation saves too, with no reload;
// and after a reload the Store holds exactly what was confirmed. Before R1 the failed
// operation settled as expired and every later one was refused as a gap: this test
// failed there.
test("one failed write is asked again: it saves, a later stow saves, and a reload finds exactly that", async ({ context, serviceWorker }) => {
  const page = await start(context, serviceWorker);
  const ns = await nsOf(serviceWorker);
  await failInventoryWrites(serviceWorker, 1);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await workerState(serviceWorker)).held, { timeout: 10_000 }).not.toBeNull();
  const held = (await workerState(serviceWorker)).held!;
  expect(await triedWrites(serviceWorker)).toBe(2); // the failure, then the same operation again
  expect(await failedWrites(serviceWorker)).toBe(1);
  expect(await nsOf(serviceWorker)).toBe(ns); // no recovery was needed
  // A later operation: I stows the held item in the bag.
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await workerState(serviceWorker)).inventory.items.map((i) => [i.id, i.held === true]), { timeout: 10_000 }).toEqual([[held.id, false]]);
  // Reload: the relay brings the game back (a toggle here would race it, and dismiss it).
  // The Store is what was confirmed, nothing more.
  await page.reload();
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
  const after = await workerState(serviceWorker);
  expect(after.inventory.items.map((i) => [i.id, i.held === true])).toEqual([[held.id, false]]);
  expect(after.held).toBeNull();
});

// At most one renewal per 30 s (architect, 12-30): a second run of failures soon after the
// first leaves the game suspended, in the claim it renewed, and it sends nothing more.
test("a second run of failures within 30 s: no second renewal, and nothing more is sent", async ({ context, serviceWorker }) => {
  const page = await start(context, serviceWorker);
  const ns = await nsOf(serviceWorker);
  await failInventoryWrites(serviceWorker, 6);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(() => nsOf(serviceWorker), { timeout: 10_000 }).not.toBe(ns);
  const renewed = await nsOf(serviceWorker);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.props.props.some((p) => p.phase === "carried"), { timeout: 10_000 }).toBe(false);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(() => failedWrites(serviceWorker), { timeout: 10_000 }).toBe(6);
  // Suspended: the hand shows nothing saved, and a later grab sends no write.
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.store.suspended, { timeout: 10_000 }).toBe(true);
  expect(await nsOf(serviceWorker)).toBe(renewed);
  await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page));
  await page.waitForTimeout(1500); // a write would have been tried by now (the control saves in under 1 s)
  expect(await triedWrites(serviceWorker)).toBe(6);
  expect(await nsOf(serviceWorker)).toBe(renewed);
  expect((await workerState(serviceWorker)).held).toBeNull();
});
