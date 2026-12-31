// Dynamic geometry in the real extension, not just an anchor round-trip on a static page.
// Every change is made by the host page or the browser. No live Wikipedia/network dependency.
import type { Page, Worker } from "@playwright/test";
import type { LevelInput } from "@webwiz/sim";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, workerState, WIZARD } from "./fixtures";

const URL = articleUrl("Geometry_lab");
const IMAGE = "https://upload.wikimedia.org/wikipedia/test/geometry-reflow.svg";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="216"><rect width="280" height="216" fill="teal"/></svg>';
const WIDE = { width: 1280, height: 720 };
const NARROW = { width: 510, height: 620 };
const TIMEOUT = 20_000;

const status = async (sw: Worker) => {
  const s = await gameStatus(sw, URL);
  if (!s) throw new Error("the game disappeared during live geometry testing");
  return s;
};
const scanned = async (sw: Worker, after = -1) => {
  await expect.poll(async () => {
    const s = await status(sw);
    return s.playing && s.scan.complete && s.rescans.restarts > after;
  }, { timeout: TIMEOUT, message: "new level actually swapped in and finished scanning" }).toBe(true);
};

type Rect = { x: number; y: number; w: number; h: number };
const textRect = (page: Page, selector: string, text: string): Promise<Rect> =>
  page.evaluate(({ selector, text }) => {
    const el = document.querySelector(selector);
    const node = el?.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) throw new Error("fixture must have one text node");
    const offset = (node as Text).data.indexOf(text);
    if (offset < 0) throw new Error("missing fixture text: " + text);
    const r = document.createRange();
    r.setStart(node, offset);
    r.setEnd(node, offset + text.length);
    const boxes = [...r.getClientRects()].filter(b => b.width > 0 && b.height > 0);
    if (boxes.length !== 1) throw new Error("expected a single visual fragment: " + text);
    const b = boxes[0]!;
    return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
  }, { selector, text });

const anchorRect = (page: Page) => textRect(page, "#anchor-line", "waypoint");
const wordRect = (page: Page) => textRect(page, "#grab-line", "disproportionately");
const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** The game reports raw scanned platforms, so this checks the scan separately from actual collision below. */
const visibleLine = async (sw: Worker, rect: () => Promise<Rect>) => {
  const r = await rect();
  await expect.poll(async () => {
    const lv = await gameCall<LevelInput>(sw, URL, "level");
    return lv.platforms.some(p => p.kind === "line" && p.y >= r.y - 2 && p.y <= r.y + r.h / 4 && p.x0 <= r.x + 2 && p.x1 >= r.x + r.w - 2);
  }, { timeout: TIMEOUT, message: "the scanned line must contain the real browser Range, not its old position" }).toBe(true);
};

/** A player standing on the same text should move with it on a layout-only (not content) rescan. */
const onAnchor = async (page: Page, sw: Worker) => {
  // On a miss, say where he was, so a failure shows its cause.
  let seen = "";
  await expect.poll(async () => {
    const r = await anchorRect(page), s = await status(sw);
    const x = s.wizard.x + WIZARD.w / 2, feet = s.wizard.y + WIZARD.h;
    seen = JSON.stringify({ word: r, wizard: s.wizard, holes: s.props.holes, phases: s.props.props.map(p => p.phase) });
    // His line is the ink's top (ink trim, Section 5.5), a few px under the Range's box on some fonts (3 px on CI).
    return s.wizard.ground === "platform" && feet >= r.y - 2 && feet <= r.y + r.h / 4 && Math.abs(x - center(r).x) <= r.w / 2;
  }, { timeout: TIMEOUT, message: "Jay's feet and center are on the same visual word after reflow" }).toBe(true)
    .catch((e: unknown) => { throw new Error(`${String(e)}\nlast seen: ${seen}`); });
};

/** Main-world range identity, not just 'one highlight' (which could hide a different word). */
const hiddenText = (page: Page) => page.evaluate(() => {
  const ranges = [...CSS.highlights.entries()].filter(([k]) => String(k).startsWith("ww-")).flatMap(([, h]) => Array.from(h));
  return ranges.map(r => ({
    text: r.startContainer === r.endContainer && r.startContainer.nodeType === Node.TEXT_NODE ?
      (r.startContainer as Text).data.slice(r.startOffset, r.endOffset) : "[unexpected range]",
    parent: r.startContainer.parentElement?.id ?? null,
    sameNode: r.startContainer === document.querySelector("#grab-line")?.firstChild && r.endContainer === r.startContainer,
  }));
});

const insertHostParagraph = (page: Page) => page.evaluate(() => {
  const el = document.createElement("p");
  el.id = "host-inserted";
  el.textContent = "The website inserted a new paragraph.";
  document.getElementById("grab-line")!.before(el);
});
const enlargeText = (page: Page) => page.evaluate(() => document.documentElement.classList.add("large"));

const restoreAgainstReference = async (page: Page, reference: Page) => {
  await expect.poll(() => serialize(page)).toBe(await serialize(reference));
  expect(await pageLooks(page)).toBe(await pageLooks(reference));
  expect(await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })))
    .toEqual(await reference.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })));
};

// Keep the PR lane fast: one scenario, also picked up in the full 250-ms nightly suite.
test("a delayed intrinsic-size image, resize burst and host mutation preserve the anchor, carried source, real hole and restore", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize(WIDE);
  // Control release explicitly. A tiny image served immediately would not exercise the race.
  let requested = false;
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route(IMAGE, async route => {
    requested = true;
    await ready;
    await route.fulfill({ contentType: "image/svg+xml", body: SVG });
  });
  try {
    await page.goto(URL, { waitUntil: "domcontentloaded" });
    await expect.poll(() => requested).toBe(true);
    expect(await page.locator("#late-image").evaluate(img => (img as HTMLImageElement).complete)).toBe(false);
    await toggleGame(sw, URL);
    await expect.poll(async () => (await status(sw)).playing, { timeout: TIMEOUT }).toBe(true);
    await gameCall(sw, URL, "setCombat", { bugMax: 0, spiderMax: 0 });
    await scanned(sw);
    await gameCall(sw, URL, "setHealAfter", 60);

    const anchor = await anchorRect(page);
    const word = await wordRect(page);
    expect(word.w).toBeGreaterThan(WIZARD.w + 12); // not a jumpable narrow gap
    // The hook sets up an exact position and target; subsequent reflows, movement and collisions are real.
    expect(await gameCall(sw, URL, "placeWizard", { x: center(anchor).x - WIZARD.w / 2, y: anchor.y - WIZARD.h - 3 })).toBe(true);
    await onAnchor(page, sw);
    const obj = await gameCall<string | null>(sw, URL, "grabAt", center(word));
    expect(obj).not.toBeNull();
    await expect.poll(async () => (await status(sw)).props.props.find(p => p.obj === obj)?.phase, { timeout: TIMEOUT }).toBe("carried");
    await expect.poll(async () => (await workerState(sw)).held?.id, { timeout: TIMEOUT }).toBeTruthy();
    const item = (await workerState(sw)).held!;
    const carried = (await status(sw)).props.props.find(p => p.obj === obj)!;
    const sameCarry = async () => {
      const s = await status(sw);
      expect(s.props.props.filter(p => p.phase === "carried").map(p => ({ obj: p.obj, item: p.item, ownership: p.ownership })))
        .toEqual([{ obj, item: carried.item, ownership: carried.ownership }]);
      expect(s.props.holes).toMatchObject({ open: 1, text: 1, hidden: 0, sheet: true });
      expect(await hiddenText(page)).toEqual([{ text: "disproportionately", parent: "grab-line", sameNode: true }]);
      expect((await workerState(sw)).held?.id).toBe(item.id);
    };
    await sameCarry();

    // First, release the image without editing its width/height or the article's text.
    const initial = await status(sw);
    release();
    await page.locator("#late-image").evaluate(img => (img as HTMLImageElement).decode());
    expect((await anchorRect(page)).y - anchor.y).toBeGreaterThan(150);
    await expect.poll(async () => (await status(sw)).rescans.requested.image ?? 0).toBeGreaterThan(initial.rescans.requested.image ?? 0);
    await scanned(sw, initial.rescans.restarts);
    await visibleLine(sw, () => anchorRect(page));
    await onAnchor(page, sw);
    await sameCarry();

    // A burst of layout-only triggers, without waiting between changes. The last layout must win.
    const before = await status(sw);
    const beforeResize = await anchorRect(page);
    await page.setViewportSize({ width: 820, height: 660 });
    await page.setViewportSize(WIDE);
    await enlargeText(page);
    await page.setViewportSize(NARROW);
    await scanned(sw, before.rescans.restarts);
    await expect.poll(async () => (await status(sw)).rescans.requested.resize ?? 0).toBeGreaterThan(before.rescans.requested.resize ?? 0);
    expect((await anchorRect(page)).y).toBeGreaterThan(beforeResize.y + 10);
    await visibleLine(sw, () => anchorRect(page));
    await visibleLine(sw, () => wordRect(page));
    await onAnchor(page, sw);
    await sameCarry();

    // Now a true content re-normalization. Do not demand the old character index:
    // ADR-025 explicitly detaches it. Instead require progress and exact source identity.
    const preMutation = await status(sw);
    const preWord = await wordRect(page);
    await insertHostParagraph(page);
    await expect.poll(async () => (await status(sw)).rescans.requested.content ?? 0).toBeGreaterThan(preMutation.rescans.requested.content ?? 0);
    await scanned(sw, preMutation.rescans.restarts);
    expect((await wordRect(page)).y).toBeGreaterThan(preWord.y + 10);
    await visibleLine(sw, () => wordRect(page));
    await sameCarry();
    await expect.poll(async () => (await status(sw)).steps).toBeGreaterThan(preMutation.steps);

    // Non-vacuous old-position oracle: a fresh host line fills the old hole coordinates.
    // It must be solid, even though the player still holds the old word.
    const decoy = await textRect(page, "#host-inserted", "inserted");
    expect(Math.abs(decoy.y - preWord.y)).toBeLessThanOrEqual(2);
    expect(center(preWord).x).toBeGreaterThan(decoy.x - 30);
    expect(center(preWord).x).toBeLessThan(decoy.x + decoy.w + 30);
    await visibleLine(sw, () => textRect(page, "#host-inserted", "inserted"));
    expect(await gameCall(sw, URL, "placeWizard", { x: center(preWord).x - WIZARD.w / 2, y: decoy.y - WIZARD.h - 3 })).toBe(true);
    await expect.poll(async () => {
      const s = await status(sw);
      const feet = s.wizard.y + WIZARD.h; // on the ink's top, as onAnchor's band (ink trim, Section 5.5)
      return s.wizard.ground === "platform" && feet >= decoy.y - 2 && feet <= decoy.y + decoy.h / 4;
    }, { timeout: TIMEOUT, message: "the old hole must no longer cut a new host line" }).toBe(true);
    await sameCarry();

    // The moving highlight alone is insufficient: the hole must be cut at the new physical position.
    const hole = await wordRect(page);
    const lower = await textRect(page, "#fallback-line", "safe");
    expect(lower.y - hole.y).toBeGreaterThan(60);
    expect(await gameCall(sw, URL, "placeWizard", { x: center(hole).x - WIZARD.w / 2, y: hole.y - WIZARD.h - 3 })).toBe(true);
    await expect.poll(async () => {
      const s = await status(sw);
      const feet = s.wizard.y + WIZARD.h; // on the ink's top (ink trim, Section 5.5)
      return s.wizard.ground === "platform" && feet >= lower.y - 2 && feet <= lower.y + lower.h / 4;
    }, { timeout: TIMEOUT, message: "Jay must fall through the moved hole and land on the next real line" }).toBe(true);
    await sameCarry();

    // Cutting the entire paragraph by mistake would also let him fall: prove its neighbour still holds.
    const neighbour = await textRect(page, "#grab-line", "Keep");
    expect(await gameCall(sw, URL, "placeWizard", { x: center(neighbour).x - WIZARD.w / 2, y: neighbour.y - WIZARD.h - 3 })).toBe(true);
    await expect.poll(async () => {
      const s = await status(sw);
      const feet = s.wizard.y + WIZARD.h; // on the ink's top (ink trim, Section 5.5)
      return s.wizard.ground === "platform" && feet >= neighbour.y - 2 && feet <= neighbour.y + neighbour.h / 4;
    }, { timeout: TIMEOUT, message: "the adjacent, ungrabbed text must still support Jay" }).toBe(true);
    await sameCarry();

    // A native scroll away from the wizard must detach, not drag him through the level.
    const beforeScroll = await status(sw);
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(4, 200);
    await page.mouse.wheel(0, 1400);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY + 200);
    await expect.poll(async () => (await status(sw)).camera).toBe("detached");
    expect((await status(sw)).wizard).toEqual(beforeScroll.wizard);
    await page.keyboard.press("KeyH");
    await expect.poll(async () => (await status(sw)).camera).toBe("attached");

    // Restore against a genuine unplayed copy with exactly the same site edits, not the old DOM.
    await toggleGame(sw, URL);
    await expect.poll(() => gameStatus(sw, URL)).toBeNull();
    const reference = await context.newPage();
    await reference.setViewportSize(NARROW);
    await reference.route(IMAGE, route => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
    await reference.goto(URL);
    await enlargeText(reference);
    await insertHostParagraph(reference);
    await restoreAgainstReference(page, reference);
    await reference.close();
  } finally {
    release(); // never leave a route held open after a failure
  }
});
