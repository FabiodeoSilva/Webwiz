// P3 A1, matter everywhere (docs/plans/P3.md): a blow anywhere on the page behaves as one
// beside Jay. The live zone is only where bodies wake: a body moving far from him brings its
// own zone, so the words it lands on are attached matter there too, and break by the same laws.
// He throws a heading at the words beside him; the second time he is far away before it lands,
// and words break all the same. Bodies scale with what is awake, not with the page.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame, WIZARD } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;
/** The n-th second-level heading's first line, scrolled into view: its middle, document px. */
const headingAt = (page: Page, n: number) =>
  page.evaluate((n) => {
    const h = document.querySelectorAll(".mw-parser-output h2")[n]!;
    h.scrollIntoView({ block: "center", behavior: "instant" });
    const r = document.createRange();
    r.selectNodeContents(h);
    const b = r.getClientRects()[0]!;
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  }, n);
/** His zone's cap and two strike zones' (DEFAULT_PIECE_PHYSICS, DEFAULT_STRIKE_ZONES). */
const AWAKE = 60 + 2 * 24;

type Box = { x: number; y: number; w: number; h: number };
/** Tall paragraphs, document px: one to throw in, and one far enough below it to be out of his zone. */
const paragraphs = (page: Page) =>
  page.evaluate(() => {
    const ps = [...document.querySelectorAll(".mw-parser-output > p")].filter((e) => e.getBoundingClientRect().height > 140);
    const el = ps.find((e) => e.previousElementSibling?.localName === "p")!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };
    const boxes = ps.map(box);
    const home = box(el);
    return { home, away: boxes.find((b) => b.y > home.y + home.h + 900)! };
  });

test("a blow far from him breaks words as one beside him does (P3 A1)", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const { home, away } = await paragraphs(page);
  let most = 0;

  /** He takes the n-th heading, stands at the paragraph's left and throws it right; `then` runs as it leaves his hand. Words broken. */
  const throwIn = async (n: number, para: Box, then: () => Promise<unknown>) => {
    const obj = (await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", await headingAt(page, n)))!;
    expect(obj).not.toBeNull();
    const prop = async () => (await status(serviceWorker)).props.props.find((p) => p.obj === obj);
    await expect.poll(async () => (await prop())?.phase, { timeout: 5000 }).toBe("carried");
    await gameCall(serviceWorker, TOASTER, "placeWizard", { x: para.x + 20, y: para.y + 60 - WIZARD.h });
    await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 5000 }).not.toBeNull();
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(60);
    await page.keyboard.up("ArrowRight");
    await expect.poll(async () => (await status(serviceWorker)).props.pieces.live, { timeout: 5000 }).toBeGreaterThan(10);
    const { freed, cracked } = (await status(serviceWorker)).props.pieces;
    await page.keyboard.press("KeyE"); // throw
    // Out of his hand: past "throwing" too, which holds it until the throw is confirmed (250 ms in latency runs).
    await expect.poll(async () => ["carried", "throwing"].includes((await prop())?.phase ?? "carried"), { timeout: 5000 }).toBe(false);
    await then();
    let broke = 0;
    await expect.poll(async () => {
      const s = (await status(serviceWorker)).props.pieces;
      most = Math.max(most, s.live);
      broke = s.freed - freed + s.cracked - cracked;
      return broke > 0 || (await prop())?.phase === "resting";
    }, { timeout: 10_000, intervals: [16] }).toBe(true);
    await page.waitForTimeout(1000);
    return broke;
  };

  const near = await throwIn(0, home, async () => {});
  // The second time he is far below before it lands: where it lands is out of his zone.
  const far = await throwIn(1, home, () => gameCall(serviceWorker, TOASTER, "placeWizard", { x: away.x + 20, y: away.y + 60 - WIZARD.h, hold: true }));
  info.annotations.push({ type: "broke", description: JSON.stringify({ near, far, most }) });
  expect(near, "beside him").toBeGreaterThan(0);
  expect(far, "far from him").toBeGreaterThan(0);
  // Bodies scale with what is awake: his zone and two strike zones at most were ever live.
  expect(most).toBeLessThanOrEqual(AWAKE);
  // With nothing moving, only his zone is awake again.
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.live, { timeout: 10_000 }).toBeLessThanOrEqual(60);

  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => serialize(page), { timeout: 10_000 }).toBe(before);
});
