// Plan E (ADR-021, decisions 1, 2 and 10): a prop that hits the page makes one
// reaction, an effect over the box of the element it landed on. On Toaster: a prop
// dropped on a paragraph, a heading and a table (the infobox, Toaster's one content
// table) each makes one reaction there; at most 4 hits are classified per frame, and
// the document layer stays within its element budget. The page is never changed.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const MAX_ELEMENTS = 100;

type Target = { name: string; selector: string; kinds: string[] };
const TARGETS: Target[] = [
  // The first line's innermost element may be the paragraph itself or a link or wrapper in it.
  { name: "paragraph", selector: ".mw-parser-output p + p", kinds: ["paragraph", "link", "citation", "code", "math"] },
  { name: "heading", selector: ".mw-parser-output h2", kinds: ["heading"] },
  { name: "table", selector: ".mw-parser-output table.infobox", kinds: ["infobox"] },
];

type Rect = { left: number; top: number; right: number; bottom: number };

/**
 * The target's box (document px), scrolled to the middle of the view. The prop drops
 * from above the wizard's head, so a paragraph must have open space above it: one
 * after a tall paragraph (block-top platforms only, preset B), clear of floats.
 */
const rectOf = (page: Page, selector: string): Promise<Rect> =>
  page.evaluate((sel) => {
    const open = (e: Element) => e.localName !== "p" || ((e.previousElementSibling?.getBoundingClientRect().height ?? 0) > 100 && (e.textContent ?? "").trim().length > 40);
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length > 0 && open(e))!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    return { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY };
  }, selector);

/** The middle of a link in view not taken before, document px: something to grab. */
const linkPoint = (page: Page, taken: string[]) =>
  page.evaluate((skip) => {
    const inView = (e: Element) => {
      const b = e.getClientRects()[0];
      return b !== undefined && b.top > 80 && b.bottom < innerHeight - 20;
    };
    const a = [...document.querySelectorAll(".mw-parser-output p a[href^='/wiki/']")].find((e) => inView(e) && !skip.includes(e.getAttribute("href")!))!;
    const b = a.getClientRects()[0]!;
    return { x: b.left + scrollX + b.width / 2, y: b.top + scrollY + b.height / 2, href: a.getAttribute("href")! };
  }, taken);

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

test("a prop dropped on a paragraph, a heading and a table makes one reaction on each", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");

  const taken: string[] = [];
  for (const target of TARGETS) {
    const r = await rectOf(page, target.selector);
    // Stand on the target's top, near its left end, then take something to drop.
    await gameCall(serviceWorker, TOASTER, "placeWizard", { x: r.left + 30, y: r.top - 50 });
    await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 5000 }).not.toBeNull();
    const link = await linkPoint(page, taken);
    taken.push(link.href);
    const obj = await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", { x: link.x, y: link.y });
    expect(obj, `a prop to drop on the ${target.name}`).not.toBeNull();
    await expect.poll(async () => (await status(serviceWorker)).props.props.some((q) => q.obj === obj && q.phase === "carried"), { timeout: 5000 }).toBe(true);
    const total = (await status(serviceWorker)).reactions.total;

    // Crouch and throw: the prop drops straight down onto what the wizard stands on.
    await page.keyboard.down("ArrowDown");
    await page.keyboard.press("KeyE");
    await page.keyboard.up("ArrowDown");
    await expect.poll(async () => (await status(serviceWorker)).reactions.total, { timeout: 5000, message: `a reaction on the ${target.name}` }).toBeGreaterThan(total);
    await page.waitForTimeout(1500); // any further hit from the same drop comes in this time
    const s = await status(serviceWorker);
    const made = s.reactions.played.slice(s.reactions.played.length - (s.reactions.total - total));
    console.log(`${target.name}: ${made.map((m) => `${m.tag}.${m.kind} (${m.material}) ${m.on} at ${Math.round(m.at.x)},${Math.round(m.at.y)}`).join(", ")}`);
    expect(made, `reactions from one drop on the ${target.name}`).toHaveLength(1);
    const [m] = made;
    expect(target.kinds).toContain(m!.kind);
    // Over the target: the effect's box lies within the target's.
    expect(m!.box.x).toBeGreaterThanOrEqual(r.left - 1);
    expect(m!.box.y).toBeGreaterThanOrEqual(r.top - 1);
    expect(m!.box.x + m!.box.w).toBeLessThanOrEqual(r.right + 1);
    expect(m!.box.y + m!.box.h).toBeLessThanOrEqual(r.bottom + 1);
  }

  const s = await status(serviceWorker);
  expect(s.reactions.missed, "hits that found no element").toBe(0);
  expect(s.reactions.maxPerFrame, "hits classified in one frame").toBeLessThanOrEqual(4);
  expect(s.layer.maxElements, "elements in the document layer").toBeLessThanOrEqual(MAX_ELEMENTS);
  // Dismissed, the page is as it was: the reactions never touched it.
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => serialize(page)).toBe(before);
});
