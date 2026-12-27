// Images are easy to grab (ADR-024, decision 6): on 3 fixtures, E lifts the
// article's first sizeable image from standing on it and from standing beside it.
// The target under the hands is chosen by distance to its box, not to its centre.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameStatus, gameCall, test, toggleGame, workerState, WIZARD } from "./fixtures";

/** The placeholder wizard's box (render's WIZARD_SIZE). */
const PAGES = ["Toaster", "Kettle", "Mount_Everest"];

const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

/** The first image in the article at least 80 px wide, scrolled to the middle: its box in document px. */
const imageBox = (page: Page) =>
  page.evaluate(() => {
    const img = [...document.querySelectorAll<HTMLImageElement>(".mw-parser-output img")].find((el) => el.getBoundingClientRect().width >= 80)!;
    img.scrollIntoView({ block: "center" });
    const b = img.getBoundingClientRect();
    return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
  });

const liftWithE = async (page: Page, sw: Worker, url: string, at: { x: number; y: number }) => {
  expect(await gameCall(sw, url, "placeWizard", at)).toBe(true);
  await expect.poll(async () => (await status(sw, url)).wizard.onGround, { timeout: 15_000 }).toBe(true);
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.phase === "carried")?.kind, { timeout: 15_000 }).toBe("image");
};

for (const name of PAGES) {
  test(`${name}: E lifts an image from standing on it and from beside it`, async ({ context, serviceWorker }) => {
    test.setTimeout(60_000);
    const url = articleUrl(name);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await toggleGame(serviceWorker, url);
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 15_000 }).toBe(true);

    const img = await imageBox(page);
    // Standing on it: on its top edge, in the middle.
    await liftWithE(page, serviceWorker, url, { x: img.x + img.w / 2 - WIZARD.w / 2, y: img.y - WIZARD.h - 4 });
    // The worker must have recorded the grab, then the drop, before the reload: otherwise, at
    // 250 ms, the game comes back with the image still in hand and E throws it instead of lifting
    // one. Waiting for an empty hand alone proved nothing: it was empty before the grab's write
    // arrived (sweep, 2026-12-27: the write landed after the check, and the drop's died with the page).
    await expect.poll(async () => (await workerState(serviceWorker)).held?.snapshot.kind ?? null, { timeout: 15_000 }).toBe("image");
    await gameCall(serviceWorker, url, "dropCarried");
    await expect.poll(async () => (await status(serviceWorker, url)).props.props[0]?.phase, { timeout: 15_000 }).not.toBe("carried");
    await expect.poll(async () => (await workerState(serviceWorker)).held, { timeout: 15_000 }).toBeNull();
    await page.reload(); // the game comes back through the relay (ADR-016): no summon
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 15_000 }).toBe(true);

    // Beside it: on the end of a text line left of it, within 90 px, nearest its middle height.
    const spot = await page.evaluate(() => {
      const img = [...document.querySelectorAll<HTMLImageElement>(".mw-parser-output img")].find((el) => el.getBoundingClientRect().width >= 80)!;
      img.scrollIntoView({ block: "center" });
      const b = img.getBoundingClientRect();
      // The end of the text line beside it, nearest its middle height (a paragraph's box runs behind the float; its lines don't).
      const mid = b.top + b.height / 2;
      let best: { right: number; top: number; off: number } | null = null;
      for (const p of document.querySelectorAll(".mw-parser-output :is(p, li, dd, td, th)")) {
        const r = document.createRange();
        r.selectNodeContents(p);
        for (const line of r.getClientRects()) {
          if (line.bottom < b.top || line.top > b.bottom || line.right > b.left || line.width <= 40 || b.left - line.right > 90) continue;
          const off = Math.abs((line.top + line.bottom) / 2 - mid);
          if (!best || off < best.off) best = { right: line.right, top: line.top, off };
        }
      }
      if (best) return { x: best.right - 4 + scrollX, y: best.top + scrollY, gap: b.left - best.right + 4 };
      return null;
    });
    expect(spot, "text beside the image").not.toBeNull();
    await liftWithE(page, serviceWorker, url, { x: spot!.x - WIZARD.w, y: spot!.y - WIZARD.h - 4 });
  });
}
