// M3 combat prototype: bugs on a real page. They spawn on lines near the wizard (never
// more than five), a touch costs a heart, and at zero he's bugged out: back where he
// started with full hearts, the page, the bag and the hand untouched.
import type { Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;
type Bug = { x: number; y: number; w: number; h: number; falling: boolean };

test("bugs spawn near him, five at most, drawn in the layer; at zero hearts he's bugged out and respawns", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  const before = await workerState(serviceWorker);

  await gameCall(serviceWorker, TOASTER, "setCombat", { bugMax: 5, bugSpawnEvery: 0.2, bugSpeed: 10, bugChaseSpeed: 10 });
  await expect.poll(async () => (await status(serviceWorker)).combat.bugs, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < 10; i++) {
    expect((await status(serviceWorker)).combat.bugs).toBeLessThanOrEqual(5);
    await page.waitForTimeout(100);
  }
  const s = await status(serviceWorker);
  expect(s.layer.elements).toBeLessThanOrEqual(100); // the element budget holds with the bugs drawn

  // One heart: drop him onto a bug.
  await gameCall(serviceWorker, TOASTER, "setCombat", { hearts: 1, bugSpawnEvery: 1000 });
  for (let tries = 0; tries < 5 && (await status(serviceWorker)).combat.buggedOuts === 0; tries++) {
    const bugs = (await gameCall<Bug[]>(serviceWorker, TOASTER, "bugs")).filter((b) => !b.falling);
    const b = bugs[0];
    if (!b) break;
    await gameCall(serviceWorker, TOASTER, "placeWizard", { x: b.x - 2, y: b.y - 50 });
    await page.waitForTimeout(600);
  }
  const after = await status(serviceWorker);
  expect(after.combat.buggedOuts).toBe(1);
  expect(after.combat.hearts).toBe(1); // full again
  expect(page.url()).toBe(TOASTER); // no page action
  const now = await workerState(serviceWorker);
  expect(now.inventory).toEqual(before.inventory);
  expect(now.held).toEqual(before.held);
});

type Spider = { x: number; y: number; w: number; h: number; mode: string; ax: number; ay: number; len: number };

test("spiders: four at most, drawn with their silk within the element budget; one drops on its silk when he's beneath", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");

  await gameCall(serviceWorker, TOASTER, "setCombat", { bugMax: 5, bugSpawnEvery: 0.2, spiderMax: 4, spiderSpawnEvery: 0.2, spiderChaseLines: 0, hurtInvulnerable: 3 });
  await expect.poll(async () => (await status(serviceWorker)).combat.spiders, { timeout: 10_000 }).toBe(4);
  for (let i = 0; i < 10; i++) {
    expect((await status(serviceWorker)).combat.spiders).toBeLessThanOrEqual(4);
    await page.waitForTimeout(100);
  }
  expect((await status(serviceWorker)).layer.elements).toBeLessThanOrEqual(100); // 5 bugs, 4 spiders and their silk

  // A hanging one: stand him on the line below its line, under its silk, with every line counting (chase 6).
  await gameCall(serviceWorker, TOASTER, "setCombat", { bugMax: 0, spiderSpawnEvery: 1000, spiderChaseLines: 6 });
  let dropped = false;
  for (let tries = 0; tries < 8 && !dropped; tries++) {
    const s = (await gameCall<Spider[]>(serviceWorker, TOASTER, "spiders")).find((x) => x.mode === "hang");
    if (!s) {
      await gameCall(serviceWorker, TOASTER, "setCombat", { spiderSpawnEvery: 0.2 });
      await page.waitForTimeout(400);
      await gameCall(serviceWorker, TOASTER, "setCombat", { spiderSpawnEvery: 1000 });
      continue;
    }
    await gameCall(serviceWorker, TOASTER, "placeWizard", { x: s.ax - 9, y: s.ay + 60 });
    await page.waitForTimeout(800);
    dropped = (await gameCall<Spider[]>(serviceWorker, TOASTER, "spiders")).some((x) => x.mode === "hang" && x.len > 30);
  }
  expect(dropped).toBe(true);
  await toggleGame(serviceWorker, TOASTER);
});
