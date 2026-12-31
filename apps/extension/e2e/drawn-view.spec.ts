// P3 A3, ruling 2 (docs/plans/P3.md): drawn slots are counted per view, the view plus one
// screen on each side. Loose words left behind go dormant and release their elements, so the
// slots they took where they lie are free for breaking words elsewhere; back in view, they are
// drawn again from their records, where they were. Nothing heals to make room.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame, WIZARD } from "./fixtures";

const TOASTER = articleUrl("Toaster");
/** Drawn slots beyond what's loose near the start. */
const SPARE = 24;
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** Tall paragraphs that follow another: the first, and the first one at least `gap` px below it (document px). */
const paragraphs = (page: Page, gap: number) =>
  page.evaluate((g) => {
    const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };
    const all = [...document.querySelectorAll(".mw-parser-output p")].filter((e) => e.getBoundingClientRect().height > 100 && e.previousElementSibling?.localName === "p").map(box);
    const near = all[0]!;
    return { near, far: all.find((b) => b.y > near.y + g) ?? null };
  }, gap);

const kickLoose = async (page: Page, sw: Worker, para: { x: number; y: number }, more: number) => {
  await gameCall(sw, TOASTER, "placeWizard", { x: para.x + 30, y: para.y + 90 - WIZARD.h });
  await expect.poll(async () => (await status(sw)).wizard.ground, { timeout: 5000 }).not.toBeNull();
  const start = (await status(sw)).props.pieces.freed;
  for (let tries = 0; tries < 16 && (await status(sw)).props.pieces.freed < start + more; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
  return (await status(sw)).props.pieces.freed - start;
};

test("out of view, dormant words release their elements and their slots; back in view they're drawn again (P3 A3)", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(150_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const { near, far } = await paragraphs(page, 2 * 800 + 400);
  expect(far, "a paragraph more than two screens further down").not.toBeNull();
  await page.evaluate((y) => scrollTo(0, y - 300), near.y);
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.live, { timeout: 5000 }).toBeGreaterThan(10);
  expect(await kickLoose(page, serviceWorker, near, 1)).toBeGreaterThan(0);
  const loose = async () => (await status(serviceWorker)).props.props.filter((p) => p.from === "page" && p.kind === "word" && p.phase !== "carried");
  await expect.poll(async () => { const ps = await loose(); return ps.length > 0 && ps.every((p) => p.phase === "resting"); }, { timeout: 15_000 }).toBe(true);
  const left = await loose();
  const atoms = (await status(serviceWorker)).props.debris.domAtoms;
  expect(atoms).toBeGreaterThan(0);
  // A small cap: what lies here takes its share of it.
  await gameCall(serviceWorker, TOASTER, "setDrawnCap", atoms + SPARE);
  expect((await status(serviceWorker)).props.room.atoms).toBe(SPARE);

  // He goes two screens down: what he left goes dormant and releases its elements.
  await page.evaluate((y) => scrollTo(0, y - 300), far!.y);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: far!.x + 30, y: far!.y + 90 - WIZARD.h });
  await expect.poll(async () => (await status(serviceWorker)).props.released.now, { timeout: 15_000 }).toBe(left.length);
  const away = await status(serviceWorker);
  expect(away.props.debris.domAtoms, "no elements for the words left behind").toBe(0);
  expect(away.props.props.filter((p) => left.some((l) => l.obj === p.obj)).every((p) => p.dormant)).toBe(true);
  // The view here is empty, so a word breaks here although the page holds the cap's worth.
  expect(away.props.room.atoms, "the words left behind take no slot in this view").toBe(atoms + SPARE);
  expect(await kickLoose(page, serviceWorker, far!, 1), "room in this view").toBeGreaterThan(0);
  expect((await status(serviceWorker)).props.pieces.healed, "nothing healed to make room").toBe(0);

  // Back: they're drawn again where they lay.
  await page.evaluate((y) => scrollTo(0, y - 300), near.y);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: near.x + near.w - 40, y: near.y - 200, hold: true });
  await expect.poll(async () => (await status(serviceWorker)).props.released.now, { timeout: 15_000 }).toBe(0);
  const back = await status(serviceWorker);
  info.annotations.push({ type: "drawn-view", description: JSON.stringify({ atoms, left: left.map((p) => [p.obj, p.at]), released: back.props.released, back: back.props.props.map((p) => [p.obj, p.at, p.dormant]) }) });
  expect(back.props.released.total).toBeGreaterThanOrEqual(left.length);
  for (const l of left) {
    const p = back.props.props.find((q) => q.obj === l.obj);
    expect(p, `${l.obj} still loose`).toBeDefined();
    expect(Math.hypot(p!.at!.x - l.at!.x, p!.at!.y - l.at!.y), "drawn from its record, where it lay").toBeLessThan(2);
  }
  expect(back.props.debris.domAtoms).toBeGreaterThanOrEqual(atoms);
  expect(back.props.pieces.healed).toBe(0);

  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => await gameStatus(serviceWorker, TOASTER), { timeout: 10_000 }).toBeNull();
  expect(await serialize(page)).toBe(before);
});
