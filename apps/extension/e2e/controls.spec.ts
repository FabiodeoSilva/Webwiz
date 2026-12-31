// Controls (ADR-024, decisions 1 and 2; M1 plan P1): one key, one meaning. R puts the
// held prop down at the wizard's feet, on his line, and he stays on it; S only drops
// through; holding a link prop, F follows the page link he touches and V the held
// link; the mouse grabs a character inside the reach ring (a word on a double click)
// and reaches the page outside it. One outline marks what E or the pointer would take.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState, WIZARD } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
/** The placeholder wizard's box (render's WIZARD_SIZE). */

type Point = { x: number; y: number };

const status = async (sw: Worker, url: string = TOASTER) => (await gameStatus(sw, url))!;

const start = async (page: Page, sw: Worker, url: string = TOASTER) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};

/**
 * A paragraph after the first heading with at least three lines: where to stand the
 * wizard (over its first line), a letter of plain text on that line within reach, and
 * one on the same line far outside the reach ring. Document px.
 */
const paragraphSpots = (page: Page) =>
  page.evaluate((wizardH) => {
    const letterOn = (p: Element, line: DOMRect, from: number, to: number): { x: number; y: number } | null => {
      const r = document.createRange();
      for (const n of p.childNodes) {
        if (!(n instanceof Text)) continue;
        for (let i = 0; i < n.data.length; i++) {
          if (!/\p{L}/u.test(n.data[i]!)) continue;
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const b = r.getBoundingClientRect();
          if (Math.abs(b.top - line.top) > 2 || b.left < line.left + from || b.left > line.left + to) continue;
          return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
        }
      }
      return null;
    };
    for (const p of document.querySelectorAll(".mw-parser-output > p")) {
      const r = document.createRange();
      r.selectNodeContents(p);
      const lines = [...r.getClientRects()].filter((b) => b.width > 0);
      if (new Set(lines.map((b) => Math.round(b.top))).size < 3) continue;
      p.scrollIntoView({ block: "center" });
      const first = [...r.getClientRects()].filter((b) => b.width > 0)[0]!;
      const near = letterOn(p, first, 50, 90);
      const far = letterOn(p, first, 420, 900);
      if (!near || !far) continue;
      return { stand: { x: first.left + 20 + scrollX, y: first.top + scrollY - wizardH - 10 }, near, far, lineTop: first.top + scrollY };
    }
    throw new Error("no paragraph with three lines");
  }, WIZARD.h);

/** Stands the wizard over a paragraph's first line and waits until he's on it. */
const standOn = async (sw: Worker, at: Point, url: string = TOASTER) => {
  expect(await gameCall(sw, url, "placeWizard", at)).toBe(true);
  await expect.poll(async () => (await status(sw, url)).wizard.onGround, { timeout: 10_000 }).toBe(true);
  return (await status(sw, url)).wizard;
};

/** A document point to the viewport, now. */
/** A document point in the viewport, once the camera has stopped moving the page (it follows him after a move). */
const toView = async (page: Page, p: Point): Promise<Point> => {
  const s = await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    let last = { x: scrollX, y: scrollY };
    for (let still = 0, i = 0; still < 6 && i < 300; i++) {
      await frame();
      const now = { x: scrollX, y: scrollY };
      still = now.x === last.x && now.y === last.y ? still + 1 : 0;
      last = now;
    }
    return last;
  });
  return { x: p.x - s.x, y: p.y - s.y };
};

test("R puts the held prop down upright at the feet, on the wizard's line; he stays on it", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  const spots = await paragraphSpots(page);
  const before = await standOn(serviceWorker, spots.stand);

  await page.keyboard.press("KeyR");
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase, { timeout: 15_000 }).toBe("resting");
  const s = await status(serviceWorker);
  const prop = s.props.props[0]!;
  const feet = before.y + WIZARD.h;
  expect(Math.abs(prop.at!.y + prop.size.h / 2 - feet)).toBeLessThan(2); // standing on his line
  expect(Math.abs(prop.angle!)).toBeLessThan(0.05); // upright
  expect(Math.abs(prop.at!.x - (before.x + WIZARD.w / 2))).toBeLessThan(prop.size.w / 2 + WIZARD.w / 2 + 6); // at his feet
  expect(s.wizard.onGround).toBe(true);
  expect(Math.abs(s.wizard.y - before.y)).toBeLessThan(1); // he didn't drop through
});

test("S drops through the line underfoot, and E with S held doesn't drop the item", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  const spots = await paragraphSpots(page);
  const before = await standOn(serviceWorker, spots.stand);
  await page.keyboard.press("KeyS");
  await expect.poll(async () => {
    const w = (await status(serviceWorker)).wizard;
    return w.onGround && w.y > before.y + 4;
  }).toBe(true);

  // Holding: S + E is no combo, so E throws (forward) rather than dropping in place.
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  await page.keyboard.down("KeyS");
  await page.keyboard.press("KeyE");
  await page.keyboard.up("KeyS");
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("flying");
});

/** A paragraph link's first five letters (a link prop when grabbed), and its path. */
const paragraphLinkWord = (page: Page, not: string) =>
  page.evaluate((avoid) => {
    for (const a of document.querySelectorAll<HTMLAnchorElement>(".mw-parser-output > p a[href^='/wiki/']:not([href*=':'])")) {
      const n = a.firstChild;
      if (a.getAttribute("href") === avoid || !(n instanceof Text) || !/^[A-Za-z]{5,}/.test(n.data)) continue;
      a.scrollIntoView({ block: "center" });
      const r = document.createRange();
      r.setStart(n, 0);
      r.setEnd(n, 5);
      const b = r.getClientRects()[0]!;
      return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY, href: a.getAttribute("href")! };
    }
    throw new Error("no paragraph link");
  }, not);

const holdLinkProp = async (page: Page, sw: Worker) => {
  const word = await paragraphLinkWord(page, "/wiki/Kettle");
  expect(await gameCall(sw, TOASTER, "grabAt", word)).not.toBeNull();
  await expect.poll(async () => (await status(sw)).props.props[0]?.phase).toBe("carried");
  expect((await status(sw)).props.props[0]).toMatchObject({ kind: "link", linked: true });
  return word;
};

test("holding a link prop, F follows the page link the wizard touches, not the held one", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await start(page, serviceWorker);
  const held = await holdLinkProp(page, serviceWorker);
  // He stands on another paragraph link's line, holding the link prop overhead: both touch him
  // (test/links.test.ts proves F never takes the held prop, whichever is nearer).
  const other = await page.evaluate((avoid) => {
    for (const a of document.querySelectorAll<HTMLAnchorElement>(".mw-parser-output > p a[href^='/wiki/']:not([href*=':'])")) {
      if (a.getAttribute("href") === avoid || a.getClientRects().length !== 1) continue;
      a.scrollIntoView({ block: "center" });
      const b = a.getClientRects()[0]!;
      if (b.width < 30) continue;
      return { x: b.left + b.width / 2 + scrollX, top: b.top + scrollY };
    }
    throw new Error("no second paragraph link");
  }, held.href);
  await standOn(serviceWorker, { x: other.x - WIZARD.w / 2, y: other.top - WIZARD.h - 10 });
  // Whichever page link that is (its allowlist decides; links.spec covers following), it's the page's:
  // blocked, or followed to a page other than the held link's (a stand-in page, so the navigation lands).
  await page.route("**/*", (route) =>
    route.request().isNavigationRequest() && route.request().url() !== TOASTER
      ? route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Elsewhere</title><p>Another page.</p>" })
      : route.fallback());
  await page.keyboard.press("KeyF");
  await expect.poll(async () =>
    page.url() !== TOASTER
      ? !page.url().endsWith(held.href)
      : ((await gameStatus(serviceWorker, TOASTER).catch(() => null))?.links.last?.touched === "page"), // mid-navigation: not yet
  ).toBe(true);
});

test("holding a link prop, V travels through it", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await start(page, serviceWorker);
  const word = await holdLinkProp(page, serviceWorker);
  // Not a saved page: a stand-in, so the navigation completes.
  await context.route(`https://en.wikipedia.org${word.href}`, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Elsewhere</title><p>Another article.</p>" }));
  await page.keyboard.press("KeyV");
  await page.waitForURL(`https://en.wikipedia.org${word.href}`, { timeout: 15_000 });
  expect((await workerState(serviceWorker)).activeGame).toMatchObject({ spawn: { kind: "fromLink" } });
});

/** Clicks the page heard (bubbling to the document), by whether the target was the article's. */
const listenForPageClicks = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __pageClicks: string[] };
    w.__pageClicks = [];
    document.addEventListener("click", (e) => {
      const t = e.target as Element;
      w.__pageClicks.push(t.closest(".mw-parser-output") ? "article" : t.localName);
    });
  });
const pageClicks = (page: Page) => page.evaluate(() => (window as unknown as { __pageClicks: string[] }).__pageClicks);

test("the mouse: a click outside the reach ring reaches the page; inside it grabs one character, outlined first", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  const spots = await paragraphSpots(page);
  await standOn(serviceWorker, spots.stand);
  await listenForPageClicks(page);

  // Outside the ring: the page's own click.
  const far = await toView(page, spots.far);
  await page.mouse.click(far.x, far.y);
  await expect.poll(() => pageClicks(page)).toEqual(["article"]);
  expect((await status(serviceWorker)).props.props).toHaveLength(0);

  // Inside: the character under the pointer is outlined, and a click grabs just it.
  const near = await toView(page, spots.near);
  await page.mouse.move(near.x, near.y);
  // One read for both: the kind and the box come from the same frame's status.
  let box: { w: number } | undefined;
  await expect
    .poll(async () => {
      const outline = (await status(serviceWorker)).targeting.outline;
      box = outline?.of === "character" ? outline.box : undefined;
      return outline?.of;
    })
    .toBe("character");
  expect(box!.w).toBeLessThan(20);
  await page.mouse.click(near.x, near.y);
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  expect((await status(serviceWorker)).props.props[0]).toMatchObject({ kind: "word", chars: 1 });
  expect(await pageClicks(page)).toEqual(["article"]); // the page never heard the ring's click

  // Holding, a click in the ring throws toward the pointer.
  const now = await toView(page, spots.near);
  await page.mouse.click(now.x, now.y);
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).not.toBe("carried");
});

test("the mouse: a double click inside the reach ring grabs the word", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  const spots = await paragraphSpots(page);
  await standOn(serviceWorker, spots.stand);
  const near = await toView(page, spots.near);
  await page.mouse.dblclick(near.x, near.y);
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  const prop = (await status(serviceWorker)).props.props;
  expect(prop).toHaveLength(1); // the first click's character waited, and gave way to the word
  expect(prop[0]!.chars).toBeGreaterThan(1);
});

test("E grabs exactly what the outline shows", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  const spots = await paragraphSpots(page);
  await standOn(serviceWorker, spots.stand);
  await page.mouse.move(0, 0); // well outside the ring
  await expect.poll(async () => (await status(serviceWorker)).targeting.outline?.of).toBe("word");
  const outlined = (await status(serviceWorker)).targeting.outline!.box;
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  const prop = (await status(serviceWorker)).props.props[0]!;
  expect(prop.size.w).toBeCloseTo(outlined.w, 0);
  expect(prop.size.h).toBeCloseTo(outlined.h, 0);
});

test("the outline never marks the hole a taken word left: it finds another word in reach, or shows nothing (owner, 2026-12-30)", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  const spots = await paragraphSpots(page);
  await standOn(serviceWorker, spots.stand);
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await status(serviceWorker)).targeting.outline?.of).toBe("word");
  const hole = (await status(serviceWorker)).targeting.outline!.box;
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  await page.keyboard.press("KeyR"); // put it down at his feet: his hands are free, the hole stays
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).not.toBe("carried");
  const overlap = (a: typeof hole, c: typeof hole) => Math.max(0, Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x)) * Math.max(0, Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y));
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(150);
    const o = (await status(serviceWorker)).targeting.outline;
    if (o) expect(overlap(o.box, hole) / (hole.w * hole.h), JSON.stringify({ o, hole })).toBeLessThan(0.5);
  }
});

test("Escape and I are single physical presses, not repeat-driven modal toggles", async ({ context, serviceWorker: sw }) => {
  const page = await context.newPage();
  await start(page, sw);
  await page.keyboard.down("Escape");
  expect(await status(sw)).toMatchObject({ paused: true, menu: "main" });
  for (let i = 0; i < 3; i++) await page.keyboard.down("Escape");
  expect(await status(sw)).toMatchObject({ paused: true, menu: "main" });
  await page.keyboard.up("Escape");
  await page.keyboard.press("Escape");
  expect(await status(sw)).toMatchObject({ paused: false, menu: null });

  await page.keyboard.down("KeyI");
  await expect.poll(async () => (await status(sw)).bag.state).toBe("open");
  for (let i = 0; i < 3; i++) await page.keyboard.down("KeyI");
  expect(await status(sw)).toMatchObject({ paused: true, bag: { state: "open" } });
  await page.keyboard.up("KeyI");
  await page.keyboard.press("KeyI");
  expect(await status(sw)).toMatchObject({ paused: false, bag: { state: "closed" } });
});
