// Physics P1 (docs/plans/physics.md): one live paragraph. The words around the wizard
// are live (compound bodies attached to the page, one per run of words); walking and
// jumping break none of them; a kick breaks the word at the boot off on its own body,
// with exactly its hole opened in the same step; dismiss restores the page.
import type { Page, Worker } from "@playwright/test";
import { Window } from "happy-dom";
import { createDocumentLayer, createHoleCatcherPool } from "@webwiz/render";
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, pageLooks, serialize, test, toggleGame, workerState } from "./fixtures";

import { TOAST_MS } from "../lib/timings";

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
  expect(s.props.holes.pooledHoles).toBe(atomsOf(words));
  expect(s.props.holes.pooledNodes).toBe(2);
  expect(s.props.holes.pooledRects).toBeGreaterThanOrEqual(atomsOf(words));
  expect(s.props.holes.pooledRects).toBeLessThanOrEqual(120);
  expect(atomsOf(words)).toBeLessThanOrEqual(30);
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
  expect(after.props.holes).toMatchObject({ pooledHoles: 0, pooledRects: 0, pooledNodes: 0 });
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

test("pooled path in Chromium catches exact rectangles including overlap, not gaps, while scrolled", async ({ context }, info) => {
  test.skip(info.project.name === "timing");
  // Use the actual renderer's emitted SVG and inline styles, not a handwritten
  // facsimile. happy-dom only builds the markup; Chromium does all hit testing.
  const win = new Window();
  const layer = createDocumentLayer(win.document as unknown as Document, "pooled-test");
  const pool = createHoleCatcherPool(layer);
  expect(pool.set(1, [{ x: 20, y: 30, w: 40, h: 40 }, { x: 40, y: 30, w: 40, h: 40 }])).toBe(true);
  expect(pool.set(2, [{ x: 110, y: 30, w: 30, h: 40 }, { x: 20, y: 900, w: 40, h: 40 }])).toBe(true);
  // eslint-disable-next-line no-restricted-properties -- Serialize our own synthetic test SVG, never page HTML.
  const markup = layer.root.querySelector("svg")!.outerHTML;
  const hostStyle = layer.host.style.cssText;
  pool.destroy();
  layer.destroy();
  await win.happyDOM.close();
  const page = await context.newPage();
  await page.setViewportSize({ width: 800, height: 600 });
  await page.setContent('<style>body{margin:0}#native{display:block;width:100%;height:1800px}</style><a id="native" href="#native">Native link</a>');
  await page.evaluate(({ markup, hostStyle }) => {
    const native = document.getElementById("native")!;
    native.dataset.clicks = "0";
    native.addEventListener("click", (event) => {
      event.preventDefault();
      native.dataset.clicks = String(Number(native.dataset.clicks) + 1);
    });
    const host = document.createElement("div");
    host.id = "pooled-test";
    host.style.cssText = hostStyle;
    host.style.width = "800px";
    host.style.height = "1800px";
    const shadow = host.attachShadow({ mode: "closed" });
    const svg = new DOMParser().parseFromString(markup, "text/html").body.firstElementChild!;
    shadow.appendChild(document.importNode(svg, true));
    document.documentElement.appendChild(host);
  }, { markup, hostStyle });
  const clicks = () => page.locator("#native").getAttribute("data-clicks");
  await page.mouse.click(25, 40);
  await page.mouse.click(50, 40); // overlap must not become a gap
  await page.mouse.click(125, 40);
  expect(await clicks()).toBe("0");
  await page.mouse.click(95, 40); // gap between the two groups
  await page.mouse.click(25, 80); // outside the path
  expect(await clicks()).toBe("2");
  await page.evaluate(() => window.scrollTo(0, 850));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(850);
  await page.mouse.click(25, 55);
  expect(await clicks()).toBe("2");
  await page.mouse.click(85, 55);
  expect(await clicks()).toBe("3");
  await page.evaluate(() => document.getElementById("pooled-test")!.remove());
  await page.mouse.click(25, 55);
  expect(await clicks()).toBe("4");
  await page.close();
});

test("candidate painter routes moving fragments, keeps paused/resting fragments native, and restores the page", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  const before = await summon(page, serviceWorker);
  expect(await gameCall(serviceWorker, TOASTER, "setDebrisCanvas", true)).toBe(true);
  expect((await status(serviceWorker)).props.debris.mode).toBe("canvas-candidate");
  // Use real kicks, not a fake canvas count. A kicked word may be complex or
  // rest before the next status read; the peak records actual submitted paint.
  for (let round = 0; round < 4; round++) {
    const st = await status(serviceWorker);
    if (st.props.debris.maxCanvasAtoms > 0) break;
    await kickUntilFreed(page, serviceWorker, st.props.pieces.freed);
  }
  await expect.poll(async () => (await status(serviceWorker)).props.debris.maxCanvasAtoms).toBeGreaterThan(0);
  const running = await status(serviceWorker);
  expect(running.props.debris.maxBackingPixels).toBeGreaterThan(0);
  expect(running.props.debris.maxBackingPixels).toBeLessThanOrEqual(8 * 1024 * 1024);
  expect(running.props.debris.maxCanvasAtoms).toBeLessThanOrEqual(30);
  expect(await gameCall(serviceWorker, TOASTER, "setDebrisCanvas", false)).toBe(false); // no mode change mid-fracture
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await status(serviceWorker)).paused).toBe(true);
  const paused = await status(serviceWorker);
  const atoms = paused.props.props.reduce((n, p) => n + p.atoms, 0);
  expect(atoms).toBeGreaterThan(0);
  expect(paused.props.debris).toMatchObject({ canvasAtoms: 0, domAtoms: atoms, backingPixels: 0 });
  expect(paused.props.holes.pooledHoles).toBe(atoms);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const scrolled = await status(serviceWorker);
  expect(scrolled.props.debris).toMatchObject({ canvasAtoms: 0, domAtoms: atoms, backingPixels: 0 });
  expect(scrolled.props.holes.pooledHoles).toBe(atoms);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing ?? false).toBe(false);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});

test("a context-loss event on a real candidate canvas tears down all masks and game layers", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(90_000);
  const page = await context.newPage();
  const before = await summon(page, serviceWorker);
  expect(await gameCall(serviceWorker, TOASTER, "setDebrisCanvas", true)).toBe(true);
  // Synthetic contextlost, but dispatched on the extension's actual canvas by
  // an e2e-only observer. It resolves true only if the canvas really existed.
  const lost = gameCall<boolean>(serviceWorker, TOASTER, "loseNextDebrisContext");
  const kick = async () => {
    for (let tries = 0; tries < 12 && (await gameStatus(serviceWorker, TOASTER))?.playing; tries++) {
      await page.keyboard.down("ArrowRight");
      await page.waitForTimeout(tries === 0 ? 30 : 60);
      await page.keyboard.up("ArrowRight");
      await page.waitForTimeout(150);
      await page.keyboard.press("KeyX");
      await page.waitForTimeout(400);
    }
  };
  const [triggered] = await Promise.all([lost, kick()]);
  expect(triggered).toBe(true);
  await expect.poll(() => gameStatus(serviceWorker, TOASTER)).toBeNull();
  await expect.poll(() => workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
  await expect.poll(() => htmlChildren(page), { timeout: TOAST_MS + 2000 }).toBe(2);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});
