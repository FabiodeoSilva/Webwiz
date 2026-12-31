// Plan E (ADR-021, decisions 1, 2 and 10): a prop that hits the page makes one
// reaction, an effect over the box of the element it landed on. On Toaster: a prop
// dropped on a paragraph, a heading and a table (the infobox, Toaster's one content
// table) each makes one reaction there; at most 4 hits are classified per frame, and
// the document layer stays within its element budget. The page is never changed.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const MAX_ELEMENTS = 100;

type Rect = { left: number; top: number; right: number; bottom: number };
/**
 * Where the wizard stands so that a prop dropped from above its head lands in the
 * target. Visible surfaces (preset A) make every line a surface and the wizard is
 * about two lines tall, so the drop lands on the surface just above its head: the
 * wizard stands a few lines into a paragraph that follows another, on the line under
 * a heading, and inside the infobox. The drop is the e2e hook for the grab key with
 * crouch held: Down itself now drops the wizard through the line it stands on (S1
 * round 1), and the keys held at a grab press have their own unit test.
 */
type Target = { name: string; selector: string; kinds: string[]; stand: (r: Rect) => { x: number; y: number } };
const WIZARD_H = 44;
const TARGETS: Target[] = [
  // The innermost element under the drop may be the paragraph itself or a link or wrapper in it.
  { name: "paragraph", selector: ".mw-parser-output p", kinds: ["paragraph", "link", "citation", "code", "math"], stand: (r) => ({ x: r.left + 30, y: r.top + 90 - WIZARD_H }) },
  // The wizard stands on the line below the heading. His hand holds the prop 100 px over his
  // feet (JAY_CARRY_PX), above the heading's line, so the drop lands on the heading's text.
  // He stands at its left end so the prop lands over the middle of a short heading ("Types",
  // 57 px): from its right end it slides off and strikes the heading's side as a second hit.
  { name: "heading", selector: ".mw-parser-output .mw-heading2", kinds: ["heading"], stand: (r) => ({ x: r.left, y: r.bottom + 12 - WIZARD_H }) },
  // The infobox's rows, its image or its frame: anything inside it. Near its left edge the
  // drop from his hand lands on one row; further in, it slides along the label column and hits
  // the rows below as well. He stands on its bottom edge: higher up, his hand is inside the
  // infobox's picture, and a release inside a wall is refused (ADR-031, triage ruling 3).
  { name: "table", selector: ".mw-parser-output table.infobox", kinds: ["infobox", "table-part", "image", "link", "text"], stand: (r) => ({ x: r.left + 10, y: r.bottom - 10 - WIZARD_H }) },
];

/** The target's box (document px), scrolled to the middle of the view; a paragraph tall enough to stand inside. */
const rectOf = (page: Page, selector: string): Promise<Rect> =>
  page.evaluate((sel) => {
    const open = (e: Element) => e.localName !== "p" || (e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p");
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length > 0 && open(e))!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    return { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY };
  }, selector);

/** The middle of a short one-line link in view not taken before, document px: something to grab that falls straight. */
const linkPoint = (page: Page, taken: string[]) =>
  page.evaluate((skip) => {
    const inView = (e: Element) => {
      const b = e.getClientRects()[0];
      return b !== undefined && b.top > 80 && b.bottom < innerHeight - 20 && b.width < 60 && e.getClientRects().length === 1;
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
    await gameCall(serviceWorker, TOASTER, "placeWizard", target.stand(r));
    await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 5000 }).not.toBeNull();
    const link = await linkPoint(page, taken);
    taken.push(link.href);
    const obj = await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", { x: link.x, y: link.y });
    expect(obj, `a prop to drop on the ${target.name}`).not.toBeNull();
    await expect.poll(async () => (await status(serviceWorker)).props.props.some((q) => q.obj === obj && q.phase === "carried"), { timeout: 5000 }).toBe(true);
    await page.waitForTimeout(100); // a few frames: the hand brings it up over the wizard's head
    const total = (await status(serviceWorker)).reactions.total;

    // Drop: the prop falls straight down from the wizard's hand.
    expect(await gameCall<boolean>(serviceWorker, TOASTER, "dropCarried")).toBe(true);
    await expect.poll(async () => (await status(serviceWorker)).props.props.find(p => p.obj === obj)?.phase ?? "removed",
      { message: "the confirmed drop must leave the hand" }).toMatch(/^(flying|settling|resting|healing)$/);
    await page.waitForTimeout(1500);
    try {
      await expect.poll(async () => {
        const { reactions, props } = await status(serviceWorker);
        const prop = props.props.find(p => p.obj === obj);
        return { reacted: reactions.total > total, missed: reactions.missed, pending: reactions.pending,
          phase: prop?.phase, position: prop?.at, target: r };
      }, { timeout: 5000, message: `a reaction on the ${target.name}` }).toMatchObject({ reacted: true });
    } catch (error) {
      // Print the actual final contact state; toMatchObject only displays
      // fields in the expected object, hiding the diagnostic sibling fields.
      const failed = await status(serviceWorker);
      console.log("drop diagnostics", JSON.stringify({ target: target.name, bounds: r, wizard: failed.wizard,
        prop: failed.props.props.find(p => p.obj === obj), reactions: failed.reactions }));
      throw error;
    }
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
