// P3 A2, L7 stage 2 (docs/plans/P3.md): a layout change reconciles only the regions it
// affects. A late image above the damage (here a 300 px block put in above it, as an image
// that finishes loading would) shifts the blocks below it whole: the loose word kicked out of a
// paragraph down there stays loose, moved 300 px with its paragraph, and its hole moves with
// it. When the block goes again, everything moves back. Dismissing restores the page.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame, WIZARD } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const LATE_PX = 300;
/** How far a moved piece may settle again: about a word's width sideways; down, a leaning word falling flat (less than a line, 26 px). */
const SETTLE_X_PX = 12;
const SETTLE_Y_PX = 12;
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** A tall paragraph that follows another (where pieces.spec kicks), scrolled to the middle: its box, document px. */
const paragraph = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll(".mw-parser-output p")].find((e) => e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p")!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  });

test("a late image above the damage leaves it loose and shifted with its block (P3 A2)", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const para = await paragraph(page);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: para.x + 30, y: para.y + 90 - WIZARD.h });
  await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 5000 }).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.live, { timeout: 5000 }).toBeGreaterThan(10);
  // Kick until a word comes loose (between two words the boot meets nothing).
  for (let tries = 0; tries < 12 && (await status(serviceWorker)).props.pieces.freed === 0; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
  expect((await status(serviceWorker)).props.pieces.freed).toBeGreaterThan(0);
  const pieces = async () => (await status(serviceWorker)).props.props.filter((p) => p.from === "page" && p.kind === "word" && p.phase !== "carried");
  await expect.poll(async () => { const ps = await pieces(); return ps.length > 0 && ps.every((p) => p.phase === "resting"); }, { timeout: 15_000 }).toBe(true);
  // Out of the way, above the page's text, held there.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: para.x + para.w - 40, y: 40, hold: true });
  await page.waitForTimeout(500);
  const was = await status(serviceWorker);
  const loose = (await pieces()).map((p) => ({ obj: p.obj, at: p.at! }));
  const holes = was.props.holes.boxes;

  const epochs = was.props.pieces.epoch;
  await page.evaluate((h) => {
    const late = document.createElement("div");
    late.id = "late-image";
    late.style.height = `${h}px`;
    late.style.clear = "both";
    document.querySelector("#mw-content-text > .mw-parser-output")!.prepend(late);
  }, LATE_PX);
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.epoch, { timeout: 15_000 }).toBeGreaterThan(epochs);
  await expect.poll(async () => (await status(serviceWorker)).scan.complete, { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => { const ps = await pieces(); return ps.length > 0 && ps.every((p) => p.phase === "resting"); }, { timeout: 15_000 }).toBe(true);
  const now = await status(serviceWorker);
  info.annotations.push({ type: "epoch", description: JSON.stringify({ epochs: now.props.epochs, loose, after: (await pieces()).map((p) => ({ obj: p.obj, at: p.at })), holes, holesAfter: now.props.holes.boxes }) });
  expect(now.props.epochs.shifted, "kept and moved with its block").toBeGreaterThanOrEqual(loose.length);
  expect(now.props.epochs.stale, "kept pieces' sources belong to the new layout: they can still heal").toBe(0);
  // Moved, it wakes (ADR-030) and settles again: a word leaning on another may slide a little.
  for (const l of loose) {
    const p = now.props.props.find((q) => q.obj === l.obj);
    expect(p, `${l.obj} is still loose`).toBeDefined();
    expect(Math.abs(p!.at!.x - l.at.x)).toBeLessThan(SETTLE_X_PX);
    expect(Math.abs(p!.at!.y - (l.at.y + LATE_PX))).toBeLessThan(SETTLE_Y_PX);
  }
  // Its hole moved with its word.
  expect(now.props.holes.boxes.map((b) => Math.round(b.y - LATE_PX))).toEqual(holes.map((b) => Math.round(b.y)));

  // The block goes again: everything moves back.
  const e2 = now.props.pieces.epoch;
  await page.evaluate(() => document.getElementById("late-image")!.remove());
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.epoch, { timeout: 15_000 }).toBeGreaterThan(e2);
  await expect.poll(async () => { const ps = await pieces(); return ps.length > 0 && ps.every((p) => p.phase === "resting"); }, { timeout: 15_000 }).toBe(true);
  for (const l of loose) {
    const p = (await status(serviceWorker)).props.props.find((q) => q.obj === l.obj);
    expect(Math.abs(p!.at!.y - l.at.y)).toBeLessThan(SETTLE_Y_PX);
  }

  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => serialize(page), { timeout: 10_000 }).toBe(before);
});
