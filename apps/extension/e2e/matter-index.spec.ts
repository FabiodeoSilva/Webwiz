// P3 A1 step 2 (docs/plans/P3.md): the page's matter record. On the longest fixture, every
// plain word on the article's text lines gets a place in it, after the game is playable, a
// slice at a time after the frame; it stays within its memory budget, and a zone read that
// takes its words from it finds the same live words as one that walks the page.
import type { Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame, WIZARD } from "./fixtures";

const US = articleUrl("United_States");
/** The record's budget on the longest fixture (the Architect, P3 A1). */
const BUDGET_BYTES = 4 * 1024 * 1024;
const status = async (sw: Worker) => (await gameStatus(sw, US))!;

test("the whole page's words fit one compact record, built after start-up (P3 A1)", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(180_000);
  const page = await context.newPage();
  await page.goto(US);
  const before = await serialize(page);
  await toggleGame(serviceWorker, US);
  await expect.poll(async () => (await gameStatus(serviceWorker, US))?.wizard.ground, { timeout: 30_000 }).toBe("platform");
  // A paragraph near the top: his zone is read before the record covers it, and again after.
  const para = await page.evaluate(() => {
    const el = [...document.querySelectorAll(".mw-parser-output > p")].find((e) => e.getBoundingClientRect().height > 100)!;
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY };
  });
  const stand = { x: para.x + 30, y: para.y + 60 - WIZARD.h, hold: true };
  await gameCall(serviceWorker, US, "placeWizard", stand);
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.live, { timeout: 10_000 }).toBeGreaterThan(10);
  const early = await status(serviceWorker);
  const liveBefore = early.props.pieces.live;

  await expect.poll(async () => (await status(serviceWorker)).props.matterIndex.complete, { timeout: 120_000, intervals: [250] }).toBe(true);
  const m = (await status(serviceWorker)).props.matterIndex;
  info.annotations.push({ type: "matter index", description: JSON.stringify({ ...m, bytesPerWord: m.bytes / m.words, startedComplete: early.props.matterIndex.complete }) });
  expect(early.props.matterIndex.complete, "built after start-up, not before").toBe(false);
  expect(m.words).toBeGreaterThan(20_000);
  expect(m.bytes).toBeLessThanOrEqual(BUDGET_BYTES);
  // Each slice stays near its 2 ms budget (one line past it at most).
  expect(m.sliceMaxMs).toBeLessThan(8);

  // Read his zone again, now from the record: the same words are live.
  const pieces = async () => (await status(serviceWorker)).props.pieces;
  const at = await pieces();
  await gameCall(serviceWorker, US, "placeWizard", { ...stand, y: stand.y + 2000 });
  await expect.poll(async () => (await pieces()).reads, { timeout: 10_000 }).toBeGreaterThan(at.reads);
  const away = await pieces();
  await gameCall(serviceWorker, US, "placeWizard", stand);
  await expect.poll(async () => (await pieces()).reads, { timeout: 10_000 }).toBeGreaterThan(away.reads);
  const back = await pieces();
  info.annotations.push({ type: "reads", description: JSON.stringify({ at, away, back }) });
  expect(back.recordLines, "the read back home took its lines from the record").toBeGreaterThan(away.recordLines);
  expect(back.pageLines - away.pageLines, "and walked no line of the page").toBe(0);
  expect(back.live).toBe(liveBefore);

  await toggleGame(serviceWorker, US);
  await expect.poll(() => serialize(page), { timeout: 10_000 }).toBe(before);
});
