// ADR-031, PL8: matter behind the page (Back) or in front of the wizard (Fore) is ours alone:
// dismissing the game with it there restores the page byte-identical (I9). Real kicks put
// pieces there: a word knocked through another's hole goes to Back, and a run broken inside
// his body passes in front of him (Fore) until it settles.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, pageLooks, serialize, test, toggleGame } from "./fixtures";
import { TOAST_MS } from "../lib/timings";

const TOASTER = articleUrl("Toaster");
const WIZARD_H = 44;
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

test("PL8: dismissing with matter in Back (and Fore, when a kick puts it there) restores the page byte-identical", async ({ context, serviceWorker: sw }, info) => {
  test.skip(info.project.name !== "e2e");
  test.setTimeout(120_000);
  const page: Page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = { dom: await serialize(page), looks: await pageLooks(page) };
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  await gameCall(sw, TOASTER, "setHealAfter", 60); // nothing heals home while we look
  const r = await page.evaluate(() => {
    const el = [...document.querySelectorAll(".mw-parser-output p")].find((e) => e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p")!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const b = el.getBoundingClientRect();
    return { left: b.left + scrollX, top: b.top + scrollY };
  });
  await gameCall(sw, TOASTER, "placeWizard", { x: r.left + 30, y: r.top + 90 - WIZARD_H });
  await expect.poll(async () => (await status(sw)).props.pieces.live, { timeout: 5000 }).toBeGreaterThan(10);
  const planes = new Set<string>();
  // Kicks until one puts matter in Back, while there is room left for the fallback's grab
  // (a new prop is refused once the 30 drawn are taken, as the cap should).
  const drawn = (s: Awaited<ReturnType<typeof status>>) => s.props.props.reduce((n, p) => n + Math.max(1, p.atoms), 0);
  for (let tries = 0; tries < 16 && !planes.has("back") && drawn(await status(sw)) < 20; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
    for (const p of (await status(sw)).props.props) if (p.plane) planes.add(p.plane);
  }
  await info.attach("planes.json", { body: JSON.stringify([...planes]), contentType: "application/json" });
  if (!planes.has("back")) {
    // Kicks are chancy: open a long word's hole on purpose, and drop the narrowest prop through it.
    const word = await page.evaluate(() => {
      for (const el of document.querySelectorAll(".mw-parser-output > p")) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
          const m = /\b[a-z]{11,}\b/.exec(n.data);
          if (!m || n.parentElement?.closest(".reference, a")) continue;
          el.scrollIntoView({ block: "center", behavior: "instant" });
          const range = document.createRange();
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          const b = range.getClientRects()[0]!;
          return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
        }
      }
      throw new Error("no long word");
    });
    await gameCall(sw, TOASTER, "placeWizard", { x: word.x, y: word.y - 80 });
    // On the ground after the move: a placement leaves the last step's ground until a step runs.
    const placedAt = (await status(sw)).steps;
    await expect.poll(async () => { const s = await status(sw); return s.steps > placedAt + 20 && s.wizard.onGround; }).toBe(true);
    const holesBefore = (await status(sw)).props.holes.boxes.length;
    expect(await gameCall(sw, TOASTER, "grabAt", { x: word.x + word.w / 2, y: word.y + word.h / 2, grain: "word" })).not.toBeNull();
    await expect.poll(async () => (await status(sw)).props.holes.boxes.length).toBe(holesBefore + 1);
    await gameCall(sw, TOASTER, "dropCarried");
    const hole = (await status(sw)).props.holes.boxes.find((b) => Math.abs(b.x - word.x) < 2 && Math.abs(b.y - word.y) < 4)!;
    expect(hole, "the long word's hole").toBeDefined();
    await expect.poll(async () => (await status(sw)).props.props.every((p) => p.phase !== "carried" && p.phase !== "throwing")).toBe(true);
    const narrow = (await status(sw)).props.props.filter((p) => p.size.w < hole.w - 6 && p.phase === "resting").sort((a, b) => a.size.w - b.size.w)[0];
    expect(narrow, "a prop narrower than the hole").toBeDefined();
    // He stood at the word: off to the side, so the prop isn't put down inside him (it would
    // stay in Fore, in front of him, and pass the hole's line without meeting it: I6).
    const drop = { x: hole.x + hole.w / 2, y: hole.y - 20 };
    await gameCall(sw, TOASTER, "placeWizard", { x: hole.x + hole.w + 250, y: hole.y - 80 });
    await expect.poll(async () => { const w = (await status(sw)).wizard; return w.onGround && Math.abs(w.x - drop.x) > 120; }).toBe(true);
    expect(await gameCall(sw, TOASTER, "placePropAt", { obj: narrow!.obj, ...drop })).toBe(true);
    await expect.poll(async () => (await status(sw)).props.props.find((p) => p.obj === narrow!.obj)?.plane, { timeout: 5000 }).toBe("back");
    planes.add("back");
  }
  const now = (await status(sw)).props.props.map((p) => p.plane);
  expect(now, "matter is behind the page as the game ends").toContain("back");

  await toggleGame(sw, TOASTER);
  await expect.poll(() => gameStatus(sw, TOASTER)).toBeNull();
  await expect.poll(() => htmlChildren(page), { timeout: TOAST_MS + 2000 }).toBe(2);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});
