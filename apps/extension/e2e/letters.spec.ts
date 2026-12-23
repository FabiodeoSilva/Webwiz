// P2 B1 and B2, the architect's ruling on the drop chip (L3): ordinary text breaks under nothing
// ordinary. A word let go from his hand onto the "Types" heading, whose letters are live, cracks
// no attachment, cuts no bond and frees nothing, three drops of three. Before the ruling each
// letter held to the page by itself and this drop chipped one every time.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const WIZARD_H = 44;
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** The first h2 heading "Types", scrolled to the middle, document px. */
const typesHeading = (page: Page) => page.evaluate(() => {
  const el = [...document.querySelectorAll(".mw-parser-output .mw-heading2")].find((e) => e.textContent?.trim().startsWith("Types"))!;
  el.scrollIntoView({ block: "center", behavior: "instant" });
  const r = el.getBoundingClientRect();
  return { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY };
});
/** A short one-line link in view: a word to hold and let go. */
const linkPoint = (page: Page, taken: string[]) => page.evaluate((skip) => {
  const a = [...document.querySelectorAll(".mw-parser-output p a[href^='/wiki/']")].find((e) => {
    const b = e.getClientRects()[0];
    return b !== undefined && e.getClientRects().length === 1 && b.top > 80 && b.bottom < innerHeight - 20 && b.width < 60 && !skip.includes(e.getAttribute("href")!);
  })!;
  const b = a.getClientRects()[0]!;
  return { x: b.left + scrollX + b.width / 2, y: b.top + scrollY + b.height / 2, href: a.getAttribute("href")! };
}, taken);

test("B2: a word let go from his hand onto the Types heading breaks nothing, three drops of three", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await status(serviceWorker))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  let obj: string | null = null;
  for (let run = 1; run <= 3; run++) {
    const r = await typesHeading(page);
    // On the line under the heading, at its left end: his hand holds the word over the heading's text.
    await gameCall(serviceWorker, TOASTER, "placeWizard", { x: r.left, y: r.bottom + 12 - WIZARD_H });
    await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 5000 }).not.toBeNull();
    // A link word the first time; then the same word again, from where it came to rest.
    const at: { x: number; y: number } = obj === null ? await linkPoint(page, []) : (await status(serviceWorker)).props.props.find((q) => q.obj === obj)!.at!;
    obj = await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", { x: at.x, y: at.y });
    expect(obj, `run ${run}: a word to hold`).not.toBeNull();
    await expect.poll(async () => (await status(serviceWorker)).props.props.some((q) => q.obj === obj && q.phase === "carried"), { timeout: 5000 }).toBe(true);
    await page.waitForTimeout(100); // the hand brings it up over his head
    // The heading's letters are live: the ruling is tested on letters, not on whole words.
    expect((await status(serviceWorker)).props.pieces.live, `run ${run}: live letters`).toBeGreaterThan(0);
    const { cracked, cut, freed } = (await status(serviceWorker)).props.pieces;
    const others = (await status(serviceWorker)).props.props.filter((q) => q.obj !== obj).length;
    expect(await gameCall<boolean>(serviceWorker, TOASTER, "dropCarried")).toBe(true);
    await expect.poll(async () => (await status(serviceWorker)).props.props.find((p) => p.obj === obj)?.phase, { timeout: 10_000 }).toBe("resting");
    await page.waitForTimeout(1000); // anything the drop broke would be loose by now
    const after = await status(serviceWorker);
    expect({ cracked: after.props.pieces.cracked - cracked, cut: after.props.pieces.cut - cut, freed: after.props.pieces.freed - freed,
      props: after.props.props.filter((q) => q.obj !== obj).length - others }, `run ${run}: what the drop broke`).toEqual({ cracked: 0, cut: 0, freed: 0, props: 0 });
  }
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => serialize(page)).toBe(before);
});
