// Section toggles (M2 A1; Section 5.13's second row), at 0 ms and, in the latency
// build, 250 ms. F on a show/hide toggle the wizard touches presses it: the page's own
// script (here its stand-in, support/collapsible.ts) shows or hides the box, and the
// level rescans. After two presses and a dismiss, the page is byte for byte what the
// same two clicks make of it with no game at all: the game added nothing of its own.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";
import { installCollapsible } from "./support/collapsible";

const TOASTER = articleUrl("Toaster");
/** The placeholder wizard's box (render's WIZARD_SIZE). */
const WIZARD = { w: 18, h: 44 };

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** The box's state, as the page sees it. */
const collapsed = (page: Page, box: string) => page.evaluate((sel) => document.querySelector(sel)!.classList.contains("mw-collapsed"), box);
const bodyHeight = (page: Page) => page.evaluate(() => document.body.scrollHeight);

/** Stand the wizard on the box's toggle and press F; waits for the box to be `expected` (collapsed or not). */
const pressToggle = async (page: Page, sw: Worker, box: string, expected: boolean) => {
  const at = await page.evaluate((sel) => {
    const t = document.querySelector(`${sel} .mw-collapsible-toggle`)!;
    t.scrollIntoView({ block: "center" });
    const r = t.getBoundingClientRect();
    return { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY };
  }, box);
  expect(await gameCall(sw, TOASTER, "placeWizard", { x: at.x - WIZARD.w / 2, y: at.y - WIZARD.h / 2 })).toBe(true);
  await page.keyboard.press("KeyF");
  await expect.poll(() => collapsed(page, box), { timeout: 10_000 }).toBe(expected);
  expect((await status(sw)).links.last).toMatchObject({ touched: "page", outcome: "toggled" });
};

for (const [what, box] of [
  ["a collapsible section (the Multiple issues box)", ".mw-parser-output > .box-Multiple_issues .multiple-issues-text"],
  ["a navbox", ".mw-parser-output .navbox-inner"],
] as const) {
  test(`F opens and closes ${what}; the level rescans; the page is back as it was`, async ({ context, serviceWorker: sw }) => {
    test.setTimeout(90_000);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(TOASTER);
    expect(await installCollapsible(page)).toBeGreaterThan(0);
    const startedCollapsed = await collapsed(page, box);

    await toggleGame(sw, TOASTER);
    await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");

    for (const expected of [!startedCollapsed, startedCollapsed]) {
      const height = await bodyHeight(page);
      const rescans = (await status(sw)).rescans.requested.rootResize ?? 0;
      await pressToggle(page, sw, box, expected);
      expect(await bodyHeight(page)).not.toBe(height);
      await expect.poll(async () => (await status(sw)).rescans.requested.rootResize ?? 0, { timeout: 10_000 }).toBeGreaterThan(rescans);
    }
    expect(page.url()).toBe(TOASTER); // a toggle never travels

    await toggleGame(sw, TOASTER); // dismiss
    expect(await gameStatus(sw, TOASTER)).toBeNull();

    // The reference: the same page, the same two clicks, by the page alone.
    const reference = await context.newPage();
    await reference.setViewportSize({ width: 1280, height: 800 });
    await reference.goto(TOASTER);
    await installCollapsible(reference);
    await reference.evaluate((sel) => {
      const t = document.querySelector<HTMLElement>(`${sel} .mw-collapsible-toggle`)!;
      t.click();
      t.click();
    }, box);
    expect(await serialize(page)).toBe(await serialize(reference));
  });
}
