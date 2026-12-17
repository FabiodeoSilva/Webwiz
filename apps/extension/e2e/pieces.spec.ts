// Physics P1 (docs/plans/physics.md): one live paragraph. The words around the wizard
// are live (compound bodies attached to the page, one per run of words); walking and
// jumping break none of them; a kick breaks the word at the boot off on its own body,
// with exactly its hole opened in the same step; dismiss restores the page.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "./fixtures";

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
  // Once everything has come to rest (a piece in flight can knock another loose), every
  // freed word is in a piece at rest (a piece can hold several), each with one hole.
  const atomsOf = (ps: { kind: string; atoms: number }[]) => ps.filter((p) => p.kind === "word").reduce((n, p) => n + p.atoms, 0);
  const settled = async () => {
    const st = await status(serviceWorker);
    const words = st.props.props.filter((p) => p.kind === "word");
    return words.length > 0 && words.every((p) => p.phase === "resting") && st.props.pieces.freed === atomsOf(words);
  };
  await expect.poll(settled, { timeout: 15_000 }).toBe(true);
  const s = await status(serviceWorker);
  const words = s.props.props.filter((p) => p.kind === "word");
  expect(s.props.holes.open).toBe(atomsOf(words));
  expect(s.props.holes.text).toBe(atomsOf(words));
  // Exactly their holes: the hidden text is the pieces' characters, no more, no less.
  expect(s.props.holes.textChars.reduce((n, c) => n + c, 0)).toBe(words.reduce((n, p) => n + p.chars, 0));
  // Never an item: the hand stays empty.
  expect(s.props.props.every((p) => p.phase !== "carried")).toBe(true);
  // Dismiss: the page is as it was, byte for byte, and looks the same.
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing ?? false, { timeout: 5000 }).toBe(false);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});

/** Steps right and kicks until a word breaks off (or 12 tries). */
const kickUntilFreed = async (page: Page, sw: Worker, freed: number) => {
  for (let tries = 0; tries < 12 && (await status(sw)).props.pieces.freed <= freed; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
};

test("the site drops our sheet during play: the pieces go home, no word is drawn twice, he still moves, nothing new breaks off; dismiss restores the page", async ({ context, serviceWorker }, info) => {
  // Decision record after #161, finding 1, step 4: sheet loss fails closed.
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  const before = await summon(page, serviceWorker);
  await kickUntilFreed(page, serviceWorker, 0);
  await expect.poll(async () => (await status(serviceWorker)).props.props.filter((p) => p.kind === "word").length, { timeout: 5000 }).toBeGreaterThan(0);
  await page.evaluate(() => {
    document.adoptedStyleSheets = [];
  });
  // Every hidden word shows again, so no piece is drawn: they all went home.
  await expect.poll(async () => {
    const s = await status(serviceWorker);
    return { dropped: s.props.holes.dropped, open: s.props.holes.open, words: s.props.props.filter((p) => p.kind === "word").length };
  }, { timeout: 5000 }).toEqual({ dropped: true, open: 0, words: 0 });
  const after = await status(serviceWorker);
  expect(after.props.pieces.healed).toBeGreaterThan(0);
  expect(after.props.pieces.aborted).toBe(0);
  // He isn't trapped: he walks.
  const x0 = after.wizard.x;
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(500);
  await page.keyboard.up("ArrowLeft");
  await expect.poll(async () => Math.abs((await status(serviceWorker)).wizard.x - x0), { timeout: 3000 }).toBeGreaterThan(20);
  // Nothing new breaks off while the sheet is gone.
  const freed = (await status(serviceWorker)).props.pieces.freed;
  await kickUntilFreed(page, serviceWorker, freed);
  const end = await status(serviceWorker);
  expect(end.props.pieces.freed).toBe(freed);
  expect(end.props.holes.open).toBe(0);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing ?? false, { timeout: 5000 }).toBe(false);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});

// Decision record after #161, finding 2 (A2): healing at the cap is destination-safe.
// The cap is lowered (end-to-end builds) so a piece or two reach it.

/** A word kicked loose and at rest, far enough from him: its object id and its (first) hole's box. */
const oneRestingPiece = async (page: Page, sw: Worker) => {
  await kickUntilFreed(page, sw, 0);
  await expect.poll(async () => (await status(sw)).props.props.some((p) => p.kind === "word" && p.phase === "resting"), { timeout: 15_000 }).toBe(true);
  const s = await status(sw);
  const piece = s.props.props.find((p) => p.kind === "word")!;
  return { obj: piece.obj, hole: s.props.holes.boxes[0]! };
};

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test("at the cap, a piece whose hole the wizard stands in stays loose; once he leaves, it goes home", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await summon(page, serviceWorker);
  const { obj, hole } = await oneRestingPiece(page, serviceWorker);
  // Into the hole, on the side away from where the piece came to rest (8 px into it),
  // his feet at its bottom edge: in the hole, and not touching the piece.
  const rested = (await status(serviceWorker)).props.props.find((p) => p.obj === obj)!;
  const x = rested.at!.x > hole.x + hole.w / 2 ? hole.x - WIZARD.w + 8 : hole.x + hole.w - 8;
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x, y: hole.y + hole.h - WIZARD.h });
  await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 5000 }).not.toBeNull();
  const s0 = await status(serviceWorker);
  expect(overlaps({ x: s0.wizard.x, y: s0.wizard.y, ...WIZARD }, hole)).toBe(true); // he is in the hole
  const piece = s0.props.props.find((p) => p.obj === obj)!;
  expect(overlaps({ x: piece.at!.x - piece.size.w / 2 - 2, y: piece.at!.y - piece.size.h / 2 - 2, w: piece.size.w + 4, h: piece.size.h + 4 }, { x: s0.wizard.x, y: s0.wizard.y, ...WIZARD }), JSON.stringify({ hole, piece: { at: piece.at, size: piece.size }, wizard: s0.wizard, WIZARD })).toBe(false); // and not touching the piece
  // The cap reached: the piece can't go home into him.
  await gameCall(serviceWorker, TOASTER, "setDrawnCap", 1);
  await page.waitForTimeout(1000);
  const s1 = await status(serviceWorker);
  expect(s1.props.props.some((p) => p.obj === obj)).toBe(true);
  expect(s1.props.pieces.healed).toBe(0);
  expect(s1.props.holes.open).toBeGreaterThan(0);
  // He leaves: now it goes home, whole.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: hole.x + 600, y: hole.y - 300 });
  await expect.poll(async () => (await status(serviceWorker)).props.props.some((p) => p.obj === obj), { timeout: 5000 }).toBe(false);
  expect((await status(serviceWorker)).props.holes.open).toBe(0);
});

test("at the cap, a piece holding up a prop he stands on stays loose (support from the contact graph)", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await summon(page, serviceWorker);
  const { obj } = await oneRestingPiece(page, serviceWorker);
  const pieceNow = async () => (await status(serviceWorker)).props.props.find((p) => p.obj === obj)!;
  // A second piece kicked loose, set down on the first.
  await kickUntilFreed(page, serviceWorker, (await status(serviceWorker)).props.pieces.freed);
  await expect.poll(async () => (await status(serviceWorker)).props.props.filter((p) => p.kind === "word" && p.phase === "resting").length, { timeout: 15_000 }).toBe(2);
  const second = (await status(serviceWorker)).props.props.find((p) => p.obj !== obj)!;
  // He steps well away first, so he touches neither; the stack is built clear of the holes the words left.
  const p0 = await pieceNow();
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: p0.at!.x - 300, y: p0.at!.y - 200 });
  expect(await gameCall(serviceWorker, TOASTER, "placePropAt", { obj, x: p0.at!.x + 200, y: p0.at!.y - 4 })).toBe(true);
  await expect.poll(async () => (await pieceNow()).phase, { timeout: 10_000 }).toBe("resting");
  const p1 = await pieceNow();
  expect(await gameCall(serviceWorker, TOASTER, "placePropAt", { obj: second.obj, x: p1.at!.x, y: p1.at!.y - p1.size.h / 2 - second.size.h / 2 - 1 })).toBe(true);
  const other = async () => (await status(serviceWorker)).props.props.find((p) => p.obj !== obj)!;
  await expect.poll(async () => (await other()).phase, { timeout: 10_000 }).toBe("resting");
  const held = await other();
  const under = await pieceNow();
  const on = held.at!.y < under.at!.y && Math.abs(held.at!.x - under.at!.x) < (held.size.w + under.size.w) / 2;
  expect(on, JSON.stringify({ held: [held.at, held.size], under: [under.at, under.size] })).toBe(true); // the prop rests on the piece
  // He stands on the prop, clear of the piece.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: held.at!.x - WIZARD.w / 2, y: held.at!.y - held.size.h / 2 - WIZARD.h - 2 });
  await page.waitForTimeout(800);
  {
    const d = await status(serviceWorker);
    expect(d.wizard.ground, JSON.stringify({ wizard: d.wizard, held: [held.at, held.size], now: d.props.props.map((p) => [p.obj, p.phase, p.at, p.size]) })).toBe("prop");
  }
  // The cap reached (the piece and the prop): the piece holds the prop up, so it stays.
  await gameCall(serviceWorker, TOASTER, "setDrawnCap", 2);
  await page.waitForTimeout(1000);
  const s = await status(serviceWorker);
  expect(s.props.props.some((p) => p.obj === obj)).toBe(true);
  expect(s.props.pieces.healed).toBe(0);
  expect(s.wizard.ground).toBe("prop");
  // He steps away from both: the piece still holds the prop up, so the prop on top is the one that goes home.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: under.at!.x - 400, y: under.at!.y - 200 });
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.healed, { timeout: 10_000 }).toBe(1);
  const after = await status(serviceWorker);
  expect(after.props.props.some((p) => p.obj === obj)).toBe(true);
  expect(after.props.props.some((p) => p.obj === second.obj)).toBe(false);
});
