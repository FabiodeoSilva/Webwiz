// Holes (ADR-023, plan step E2; owner ruling 2026-12-09: every displaced element
// leaves a hole). A grabbed word turns transparent where it was, its line is cut so
// the wizard falls through, a catcher takes clicks on the spot, and it heals once
// the hole is clear. A grabbed image is hidden with its space kept. After dismiss,
// the restore gate's two new checks pass (no `ww-` highlights; styles back) and the
// DOM is byte-identical.
import { readFileSync } from "node:fs";
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;
type Rect = { x: number; y: number; w: number; h: number };

/** Dark pixels (any channel under 128) in a document-px rect, as a share of its pixels. */
const ink = async (page: Page, r: Rect): Promise<number> => {
  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  // "hide" (the default) leaves style="" on every <input>, which breaks the byte-identical check.
  const png = await page.screenshot({ clip: { x: r.x - scroll.x, y: r.y - scroll.y, width: r.w, height: r.h }, caret: "initial" });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.min(d[i]!, d[i + 1]!, d[i + 2]!) < 128) dark++;
    return dark / (d.length / 4);
  }, png.toString("base64"));
};

/** No `ww-` entry in the page's highlight registry (shared with our isolated world). */
const ourHighlights = (page: Page) => page.evaluate(() => [...CSS.highlights.keys()].filter((k) => String(k).startsWith("ww-")).length);

const summon = async (page: Page, sw: Worker) => {
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
};

test("a grabbed word leaves a hole: invisible, cut, its clicks caught; it heals once clear; restore is exact", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  // A plain word in running text, wider than the wizard's feet box (so he falls through its hole), on screen.
  const word = await page.evaluate((minW) => {
    for (const p of document.querySelectorAll(".mw-parser-output > p")) {
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        if (n.parentElement !== p) continue;
        for (const m of n.data.matchAll(/[A-Za-z]{8,}/g)) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          p.scrollIntoView({ block: "center" });
          const rects = r.getClientRects();
          const b = rects[0]!;
          if (rects.length !== 1 || b.width < minW) continue;
          return { text: m[0], x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
        }
      }
    }
    throw new Error("no long word");
  }, WIZARD.w + 12);
  const before = await serialize(page);
  const looks = await pageLooks(page);
  const inkBefore = await ink(page, word);
  expect(inkBefore).toBeGreaterThan(0.05);

  await summon(page, serviceWorker);
  await gameCall(serviceWorker, TOASTER, "setHealAfter", 3);
  // Stand on the word, then take it from under his feet.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: word.x + word.w / 2 - WIZARD.w / 2, y: word.y - 60 });
  await expect.poll(async () => (await status(serviceWorker)).wizard.onGround).toBe(true);
  const standingY = (await status(serviceWorker)).wizard.y;
  expect(standingY).toBeLessThan(word.y + word.h);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", { x: word.x + word.w / 2, y: word.y + word.h / 2 })).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");

  // The hole: text hidden through our highlight, its line cut (he falls), clicks caught.
  expect((await status(serviceWorker)).props.holes).toMatchObject({ open: 1, text: 1, hidden: 0, sheet: true });
  expect(await ourHighlights(page)).toBe(1);
  await expect.poll(async () => (await status(serviceWorker)).wizard.y, { timeout: 5_000 }).toBeGreaterThan(standingY + 10);
  // Move him off the spot (he's taller than a line), then look: the word is gone.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: word.x + word.w + 120, y: word.y - 200 });
  await expect.poll(() => ink(page, word)).toBeLessThan(inkBefore * 0.25);
  const caught = await page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x - scrollX, y - scrollY);
    return !!hit && !document.getElementById("mw-content-text")!.contains(hit);
  }, { x: word.x + word.w / 2, y: word.y + word.h / 2 });
  expect(caught).toBe(true);

  // Throw it away; it rests, floats home after 3 s once the hole is clear, and the word is back.
  // (The throw or his fall can knock a live word loose: a piece at rest in view stays, P1 L8.)
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await status(serviceWorker)).props.props.filter((p) => p.home).length, { timeout: 30_000, intervals: [250] }).toBe(0);
  const after = (await status(serviceWorker)).props;
  const loose = after.props.reduce((n, p) => n + p.atoms, 0);
  expect(after.props.every((p) => p.atoms > 0)).toBe(true);
  expect(after.holes).toMatchObject({ open: loose, text: loose, sheet: loose > 0 });
  await expect.poll(() => ink(page, word)).toBeGreaterThan(inkBefore * 0.8);
  expect(await ourHighlights(page)).toBe(1); // the highlight stays registered until teardown

  await toggleGame(serviceWorker, TOASTER); // dismiss
  await expect.poll(() => ourHighlights(page)).toBe(0);
  await expect.poll(() => serialize(page)).toBe(before);
  await expect.poll(() => pageLooks(page)).toBe(looks);
});

test("a grabbed image is hidden with its space kept; dismissing while carrying restores it", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const img = await page.evaluate(async () => {
    const el = document.querySelector<HTMLImageElement>(".mw-parser-output figure img")!;
    el.scrollIntoView({ block: "center" });
    await el.decode().catch(() => undefined);
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY, left: b.left + scrollX, top: b.top + scrollY, h: b.height };
  });
  const before = await serialize(page);
  const looks = await pageLooks(page);
  const look = () => page.evaluate(() => {
    const el = document.querySelector(".mw-parser-output figure img")!;
    return { visibility: getComputedStyle(el).visibility, height: el.getBoundingClientRect().height };
  });
  expect((await look()).visibility).toBe("visible");

  await summon(page, serviceWorker);
  // The camera follows the wizard: bring him beside the image so it's on screen for the hit test.
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: img.left - 40, y: img.top });
  // At rest beside it: standing, or hanging from a ledge he caught on the way down (ADR-025, B2).
  await expect.poll(async () => { const { wizard } = await status(serviceWorker); return wizard.onGround || wizard.hanging; }).toBe(true);
  await page.evaluate((y) => window.scrollTo(0, y - 300), img.top);
  const shown = (await look()).height; // after loading: the first read can precede the image's own size
  const got = await gameCall(serviceWorker, TOASTER, "grabAt", { x: img.x, y: img.y });
  expect(got, JSON.stringify((await status(serviceWorker)).props.holes)).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  await expect.poll(async () => (await look()).visibility).toBe("hidden");
  expect((await look()).height).toBeCloseTo(shown, 0); // never display: none
  // One element hole, the image's. Landing beside it he can knock a one-letter word loose under his
  // weight (it happens under load); that letter's text hole is counted in `open` too.
  const holes = (await status(serviceWorker)).props.holes;
  expect(holes).toMatchObject({ hidden: 1, refused: 0, sheet: true });
  expect(holes.open - holes.text, JSON.stringify(holes)).toBe(1);

  await toggleGame(serviceWorker, TOASTER); // dismiss while carrying
  await expect.poll(async () => (await look()).visibility).toBe("visible");
  expect(await ourHighlights(page)).toBe(0);
  await expect.poll(() => serialize(page)).toBe(before);
  await expect.poll(() => pageLooks(page)).toBe(looks);
});

test("a grab that can't be matched exactly is refused with a toast, and nothing moves", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  // Arrange a target no exact selector can reach: an image nested past the selector's
  // 64 levels from body. (The test's own change to the page, made before the game starts.)
  const img = await page.evaluate(async () => {
    const el = document.querySelector<HTMLImageElement>(".mw-parser-output figure img")!;
    let inner: Element = el;
    for (let i = 0; i < 70; i++) {
      const span = document.createElement("span");
      inner.replaceWith(span);
      span.append(inner);
      inner = span;
    }
    el.scrollIntoView({ block: "center" });
    await el.decode().catch(() => undefined);
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY, left: b.left + scrollX, top: b.top + scrollY };
  });
  const before = await serialize(page);
  const looks = await pageLooks(page);
  await summon(page, serviceWorker);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: img.left - 40, y: img.top });
  // At rest beside it: standing, or hanging from a ledge he caught on the way down (ADR-025, B2).
  await expect.poll(async () => { const { wizard } = await status(serviceWorker); return wizard.onGround || wizard.hanging; }).toBe(true);
  await page.evaluate((y) => window.scrollTo(0, y - 300), img.top);

  expect(await gameCall(serviceWorker, TOASTER, "grabAt", { x: img.x, y: img.y })).toBeNull();
  const text = MESSAGES["toastGrabRefused"]!.message; // from the locale file
  const after = await status(serviceWorker);
  expect(after.targeting.notice).toBe(text);
  expect(after.targeting.announced).toBe(text); // screen readers hear it too
  expect(after.props.holes).toMatchObject({ open: 0, hidden: 0, refused: 1 });
  expect(after.props.props).toEqual([]);
  // It goes by itself.
  await expect.poll(async () => (await status(serviceWorker)).targeting.notice, { timeout: 8_000 }).toBeNull();

  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => serialize(page)).toBe(before);
  await expect.poll(() => pageLooks(page)).toBe(looks);
});
