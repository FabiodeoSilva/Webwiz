// The bag (M2 S2): I stows the held item, the browser closes and opens again on the
// same profile, the game is summoned, I opens the bag and the item comes out: the
// same item (its id) with the same look. Keyboard in one test, the mouse in the
// other; the loop is paused while the bag is open, and every step is announced in
// the live region. Runs at 0 ms and, in the latency core, at 250 ms.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, launchExtension, pierceBox, test, toggleGame, workerOf, workerState } from "./fixtures";

const WIZARD = { w: 18, h: 44 };
const URL_TOASTER = articleUrl("Toaster");

const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

const summon = async (context: BrowserContext, sw: Worker, url: string): Promise<Page> => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.playing, { timeout: 20_000 }).toBe(true);
  return page;
};

/** E on the article's first sizeable image, standing on it: the carried prop's status. */
const liftImage = async (page: Page, sw: Worker, url: string) => {
  const img = await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLImageElement>(".mw-parser-output img")].find((e) => e.getBoundingClientRect().width >= 80)!;
    el.scrollIntoView({ block: "center" });
    const b = el.getBoundingClientRect();
    return { x: b.left + scrollX, y: b.top + scrollY, w: b.width };
  });
  expect(await gameCall(sw, url, "placeWizard", { x: img.x + img.w / 2 - WIZARD.w / 2, y: img.y - WIZARD.h - 4 })).toBe(true);
  await expect.poll(async () => (await status(sw, url)).wizard.onGround, { timeout: 15_000 }).toBe(true);
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.phase === "carried")?.kind, { timeout: 15_000 }).toBe("image");
  // In hand in the Store too (a hand operation), before I asks to stow it.
  await expect.poll(async () => (await workerState(sw)).held?.snapshot.kind, { timeout: 15_000 }).toBe("image");
  return (await status(sw, url)).props.props.find((p) => p.phase === "carried")!;
};

/** What "the same look" means: kind, drawn as an image or text, size and text style. */
const lookOf = (p: { kind: string; look: string | null; size: { w: number; h: number }; chars: number; style: unknown }) => ({
  kind: p.kind,
  look: p.look,
  w: Math.round(p.size.w),
  h: Math.round(p.size.h),
  chars: p.chars,
  style: p.style,
});

const stow = async (page: Page, sw: Worker, url: string, itemId: string) => {
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await status(sw, url)).props.props.some((p) => p.item === itemId), { timeout: 15_000 }).toBe(false);
  const w = await workerState(sw);
  expect(w.held).toBeNull();
  expect(w.inventory.items.map((i) => i.id)).toContain(itemId);
  const s = await status(sw, url);
  expect(s.targeting.announced).toContain("Put in the bag");
  expect(s.props.holes.open, "the stowed image's hole closed").toBe(0);
  expect(s.bag.state).toBe("closed");
};

const openBag = async (page: Page, sw: Worker, url: string, itemId: string) => {
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await status(sw, url)).bag.state, { timeout: 15_000 }).toBe("open");
  const s = await status(sw, url);
  expect(s.paused, "the loop is paused while the bag is open").toBe(true);
  expect(s.bag.shown).toContain(itemId);
  expect(s.targeting.announced).toMatch(/^Bag open/);
};

const tookOut = async (sw: Worker, url: string, itemId: string) => {
  await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.item === itemId)?.phase, { timeout: 15_000 }).toBe("carried");
  const s = await status(sw, url);
  expect(s.bag.state).toBe("closed");
  expect(s.paused).toBe(false);
  expect(s.targeting.announced).toContain("In hand");
  await expect.poll(async () => (await workerState(sw)).held?.id, { timeout: 15_000 }).toBe(itemId);
  return s.props.props.find((p) => p.item === itemId)!;
};

test.describe("the bag (M2 S2)", () => {
  test("grab, stow, close the browser, summon, take it out: same id, same look (keyboard)", async ({ extensionPath, expectedLatencyMs }, info) => {
    test.skip(info.project.name === "timing", "no time budget here");
    test.setTimeout(120_000 + expectedLatencyMs * 120);
    const profile = mkdtempSync(join(tmpdir(), "webwiz-bag-"));
    try {
      let context = await launchExtension(extensionPath, profile);
      let sw = await workerOf(context, true);
      let page = await summon(context, sw, URL_TOASTER);
      const before = await liftImage(page, sw, URL_TOASTER);
      await stow(page, sw, URL_TOASTER, before.item);
      await context.close();

      context = await launchExtension(extensionPath, profile);
      try {
        sw = await workerOf(context, false); // answered before the restart, and kept
        expect((await workerState(sw)).inventory.items.map((i) => i.id)).toEqual([before.item]);
        page = await summon(context, sw, URL_TOASTER);
        await openBag(page, sw, URL_TOASTER, before.item);
        await page.keyboard.press("Enter"); // the first cell has focus
        const after = await tookOut(sw, URL_TOASTER, before.item);
        expect(lookOf(after)).toEqual(lookOf(before));
      } finally {
        await context.close();
      }
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  });

  test("the mouse takes an item out; I and Esc close the bag; an empty bag says so", async ({ context, serviceWorker: sw }) => {
    test.setTimeout(90_000);
    const page = await summon(context, sw, URL_TOASTER);
    // Empty: I opens it, Esc closes it, and the game plays on.
    await page.keyboard.press("KeyI");
    await expect.poll(async () => (await status(sw, URL_TOASTER)).bag.state, { timeout: 15_000 }).toBe("open");
    const empty = await status(sw, URL_TOASTER);
    expect(empty.bag.shown).toEqual([]);
    expect(empty.paused).toBe(true);
    expect(empty.targeting.announced).toBe("Bag open. Items: 0");
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await status(sw, URL_TOASTER)).bag.state).toBe("closed");
    expect((await status(sw, URL_TOASTER)).menu, "Esc closed the bag, and didn't open the pause menu").toBeNull();
    expect((await status(sw, URL_TOASTER)).paused).toBe(false);

    const held = await liftImage(page, sw, URL_TOASTER);
    await stow(page, sw, URL_TOASTER, held.item);
    // I opens it and I closes it.
    await openBag(page, sw, URL_TOASTER, held.item);
    await page.keyboard.press("KeyI");
    await expect.poll(async () => (await status(sw, URL_TOASTER)).bag.state).toBe("closed");
    // Opened again, a click on the cell takes the item.
    await openBag(page, sw, URL_TOASTER, held.item);
    const cell = await pierceBox(context, page, `.bag button.cell[data-item="${held.item}"]`);
    expect(cell, "the item's cell on screen").not.toBeNull();
    await page.mouse.click(cell!.x + cell!.w / 2, cell!.y + cell!.h / 2);
    const out = await tookOut(sw, URL_TOASTER, held.item);
    expect(lookOf(out)).toEqual(lookOf(held));
  });
});
