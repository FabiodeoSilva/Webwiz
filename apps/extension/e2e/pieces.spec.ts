// Physics P1 (docs/plans/physics.md): one live paragraph. The words around the wizard
// are live (dynamic bodies welded to the page and their neighbours); walking and
// jumping break none of them; a kick breaks the word at the boot, which leaves through
// an atomic local fracture and leaves exactly its hole; dismiss restores the page.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const WIZARD_H = 44;

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** A paragraph that follows another and is tall enough to stand inside, scrolled to the middle: its box, document px. */
const paragraph = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll(".mw-parser-output p")].find((e) => e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p")!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    return { left: r.left + scrollX, top: r.top + scrollY };
  });

const summon = async (page: Page, sw: Worker) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = { dom: await serialize(page), looks: await pageLooks(page) };
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const r = await paragraph(page);
  await gameCall(sw, TOASTER, "placeWizard", { x: r.left + 30, y: r.top + 90 - WIZARD_H });
  await expect.poll(async () => (await status(sw)).wizard.ground, { timeout: 5000 }).not.toBeNull();
  await expect.poll(async () => (await status(sw)).props.pieces.live, { timeout: 5000 }).toBeGreaterThan(10);
  return before;
};

test("the words around the wizard are live, and walking and jumping break none of them", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(90_000);
  const page = await context.newPage();
  await summon(page, serviceWorker);
  for (let round = 0; round < 6; round++) {
    const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.down(key);
    await page.keyboard.press("Space");
    await page.waitForTimeout(450);
    await page.keyboard.up(key);
  }
  await page.waitForTimeout(500);
  const s = await status(serviceWorker);
  expect(s.props.pieces.reads).toBeGreaterThan(1); // the zone followed him
  expect(s.props.pieces.freed).toBe(0);
  expect(s.props.holes.open).toBe(0);
});

test("a kick breaks the word at the boot: it leaves exactly its hole, and dismiss restores the page", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(90_000);
  const page = await context.newPage();
  const before = await summon(page, serviceWorker);
  // Face right, then kick; between two words the boot meets nothing, so step on a little and kick again.
  for (let tries = 0; tries < 12 && (await status(serviceWorker)).props.pieces.freed === 0; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.freed, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
  // Detached locally: a loose glyph must settle, unless the bond graph still
  // physically suspends it from the page. Every freed glyph owns one hole.
  const settled = async () => {
    const st = await status(serviceWorker);
    const words = st.props.props.filter((p) => p.material && p.kind === "word");
    return words.length > 0 && words.every((p) => p.phase === "resting" || p.suspended) && st.props.pieces.freed === st.props.props.filter(p => p.material).length;
  };
  await expect.poll(settled, { timeout: 15_000 }).toBe(true);
  const s = await status(serviceWorker);
  const words = s.props.props.filter((p) => p.material && p.kind === "word");
  expect(words.every(p => p.chars === 1)).toBe(true); // material is individual graphemes
  expect(s.props.holes.open).toBe(s.props.props.filter(p => p.material).length);
  expect(s.props.holes.text).toBe(words.length);
  // Exactly its hole: the hidden text is the word's characters, no more, no less.
  expect([...s.props.holes.textChars].sort()).toEqual(words.map((p) => p.chars).sort());
  // Never an item: the hand stays empty.
  expect(s.props.props.every((p) => p.phase !== "carried")).toBe(true);
  // A short ordinary-prop healing timer must not restore detached material.
  await gameCall(serviceWorker, TOASTER, "setHealAfter", 1);
  await page.waitForTimeout(3000);
  const later = await status(serviceWorker);
  expect(later.props.props.filter(p => p.material).length).toBeGreaterThanOrEqual(words.length);
  expect(later.props.holes.open).toBeGreaterThanOrEqual(words.length);
  // Dismiss: the page is as it was, byte for byte, and looks the same.
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing ?? false, { timeout: 5000 }).toBe(false);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});
