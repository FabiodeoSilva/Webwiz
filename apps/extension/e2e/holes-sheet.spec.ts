// H2, adopted (docs/reviews/H2-spike.md): element holes live in a sheet the game owns,
// appended to `document.adoptedStyleSheets`, and follow the element taken while the
// site inserts, removes and moves nodes. Here the "site" is the page's main world
// (page.evaluate), as in the spike, but the game is the real one:
// 1. the three-image counterexample, on the game: the image taken stays hidden, at the
//    next frame, and nothing else is; when the site removes it, its hole closes;
// 2. the site's own adopted sheet stays first and the same object; dismiss leaves the
//    site's list exactly;
// 3. a site that drops our sheet: every hole closes, it's never put back, and a later
//    grab leaves no hole;
// 4. the cost (spike limit 8): a site that changes the document every frame, with a
//    hole open, on the longest fixture; and the selector work for 64 hidden elements.
import { readFileSync } from "node:fs";
import type { Page, Worker } from "@playwright/test";
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";
import { wallClock } from "./wall-clock";

const TOASTER = articleUrl("Toaster");
const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const LONGEST_FIXTURE = [...manifest().pages.filter((p) => p.engine === "legacy")].sort((a, b) => pageHtml(b).length - pageHtml(a).length)[0]!.pageName;

type Box = { x: number; y: number; left: number; top: number };

/** The site builds a gallery of three images (A, B, C) before the game starts, and adds its own adopted sheet. */
const siteGallery = (page: Page): Promise<Box> =>
  page.evaluate(async () => {
    // Beside the article's first figure, where the existing image-hole test grabs.
    const figure = document.querySelector(".mw-parser-output figure")!;
    const gallery = document.createElement("p");
    gallery.id = "site-gallery";
    gallery.append("A gallery the site added: "); // text, so the paragraph is a block of the reading
    for (const name of ["A", "B", "C"]) {
      const img = document.createElement("img");
      img.alt = name;
      img.width = 120;
      img.height = 90;
      // The page's own thumbnail: prop images load only from Wikimedia's hosts (Rule 12).
      img.src = document.querySelector<HTMLImageElement>(".mw-parser-output figure img")!.src;
      gallery.append(img);
    }
    figure.before(gallery);
    const own = new CSSStyleSheet();
    own.replaceSync("#site-gallery { display: flex; gap: 8px; }");
    document.adoptedStyleSheets = [own];
    (globalThis as unknown as { siteSheet: CSSStyleSheet }).siteSheet = own;
    const b = gallery.querySelector('img[alt="B"]')!;
    b.scrollIntoView({ block: "center" });
    await (b as HTMLImageElement).decode().catch(() => undefined);
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY, left: r.left + scrollX, top: r.top + scrollY };
  });

/** Which gallery images are hidden, read in the page world at the next frame after `change` (the observer runs before it). */
const afterChange = (page: Page, change: "none" | "removeA" | "insertAbove" | "moveB" | "moveBack" | "removeB") =>
  page.evaluate(
    (c) =>
      new Promise<{ hidden: string[]; sheets: number; siteFirst: boolean }>((resolve) => {
        const g = document.getElementById("site-gallery")!;
        if (c === "removeA") g.querySelector('img[alt="A"]')?.remove();
        if (c === "insertAbove") g.before(document.createElement("p"));
        if (c === "moveB") document.querySelector(".mw-parser-output > p")!.append(g.querySelector('img[alt="B"]')!);
        if (c === "moveBack") g.insertBefore(document.querySelector('img[alt="B"]')!, g.querySelector('img[alt="C"]'));
        if (c === "removeB") document.querySelector('img[alt="B"]')?.remove();
        requestAnimationFrame(() =>
          resolve({
            hidden: [...document.querySelectorAll("img")].filter((i) => getComputedStyle(i).visibility === "hidden").map((i) => i.alt),
            sheets: document.adoptedStyleSheets.length,
            siteFirst: document.adoptedStyleSheets[0] === (globalThis as unknown as { siteSheet: CSSStyleSheet }).siteSheet,
          }),
        );
      }),
    change,
  );

const grabB = async (page: Page, sw: Worker, b: Box) => {
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.playing, { timeout: 10_000 }).toBe(true);
  await gameCall(sw, TOASTER, "placeWizard", { x: b.left - 40, y: b.top });
  await expect.poll(async () => { const { wizard } = (await gameStatus(sw, TOASTER))!; return wizard.onGround || wizard.hanging; }).toBe(true);
  await page.evaluate((y) => window.scrollTo(0, y - 300), b.top);
  const got = await gameCall(sw, TOASTER, "grabAt", { x: b.x, y: b.y });
  const st = (await gameStatus(sw, TOASTER))!;
  expect(got, JSON.stringify({ holes: st.props.holes, notice: st.targeting.notice, b })).not.toBeNull();
  return got;
};
/**
 * The site's churn for 2 s: each frame, first what the frame shows after last frame's
 * change (the observer ran in between) is checked against `hidden`, then a node is
 * inserted at or removed from the top of body, which changes every hidden element's path.
 */
const churnFor2s = (page: Page, hidden: string) =>
  page.evaluate(
    (want) =>
      new Promise<{ fps: number; wrong: number }>((resolve) => {
        let frames = 0;
        let wrong = 0;
        const start = performance.now();
        const tick = () => {
          frames++;
          const now = [...document.querySelectorAll("img")].filter((i) => getComputedStyle(i).visibility === "hidden").map((i) => i.alt);
          if (now.join() !== want) wrong++;
          const top = document.getElementById("site-churn");
          if (top) top.remove();
          else document.body.prepend(Object.assign(document.createElement("div"), { id: "site-churn" }));
          if (performance.now() - start < 2000) requestAnimationFrame(tick);
          else resolve({ fps: (frames * 1000) / (performance.now() - start), wrong });
        };
        requestAnimationFrame(tick);
      }),
    hidden,
  );

const holes = async (sw: Worker) => (await gameStatus(sw, TOASTER))!.props.holes;

test("the hole follows the image taken while the site changes the page; the site's sheet stays first; dismiss leaves the site's list", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const b = await siteGallery(page);
  expect(await grabB(page, serviceWorker, b)).not.toBeNull();
  await expect.poll(async () => (await afterChange(page, "none")).hidden).toEqual(["B"]);
  expect(await afterChange(page, "none")).toMatchObject({ sheets: 2, siteFirst: true });

  // The counterexample: with a fixed selector, removing A would hide C and show B.
  expect(await afterChange(page, "removeA")).toMatchObject({ hidden: ["B"], sheets: 2, siteFirst: true });
  expect(await afterChange(page, "insertAbove")).toMatchObject({ hidden: ["B"] });
  expect(await afterChange(page, "moveB")).toMatchObject({ hidden: ["B"] });
  expect(await afterChange(page, "moveBack")).toMatchObject({ hidden: ["B"] });
  expect((await holes(serviceWorker)).tracked).toBeGreaterThanOrEqual(4);
  // The site removes B itself: its hole closes, nothing is hidden (B's last path now names C).
  expect(await afterChange(page, "removeB")).toMatchObject({ hidden: [] });
  await expect.poll(async () => (await holes(serviceWorker)).hidden).toBe(0);

  await toggleGame(serviceWorker, TOASTER); // dismiss
  await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
  expect(await afterChange(page, "none")).toMatchObject({ siteFirst: true, hidden: [] });
});

test("a site that drops our sheet: every hole closes, it isn't put back, and a later grab leaves no hole", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const b = await siteGallery(page);
  expect(await grabB(page, serviceWorker, b)).not.toBeNull();
  await expect.poll(async () => (await afterChange(page, "none")).hidden).toEqual(["B"]);

  await page.evaluate(() => { document.adoptedStyleSheets = [(globalThis as unknown as { siteSheet: CSSStyleSheet }).siteSheet]; });
  await expect.poll(async () => await holes(serviceWorker)).toMatchObject({ dropped: true, open: 0, sheet: false });
  for (let i = 0; i < 10; i++) expect(await afterChange(page, "none")).toMatchObject({ hidden: [], sheets: 1, siteFirst: true });

  // A later grab is refused (no hole without our sheet), and the sheet stays out.
  const c = await page.evaluate(() => {
    const r = document.querySelector('img[alt="C"]')!.getBoundingClientRect();
    return { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY };
  });
  await gameCall(serviceWorker, TOASTER, "dropCarried");
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))!.props.props.map((p) => p.phase), { timeout: 10_000 }).toEqual(["resting"]);
  const before = (await holes(serviceWorker)).refused;
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", c)).toBeNull();
  const after = await holes(serviceWorker);
  expect(after.open).toBe(0);
  expect(after.refused).toBe(before + 1);
  // No hole, no grab, and the usual toast: nothing visible is copied (owner's no-void-no-grab rule).
  const st = (await gameStatus(serviceWorker, TOASTER))!;
  expect(st.targeting.notice).toBe(MESSAGES["toastGrabRefused"]!.message);
  expect(st.props.props.filter((p) => p.phase !== "resting")).toEqual([]);
  expect(await afterChange(page, "none")).toMatchObject({ hidden: [], sheets: 1 });
  await toggleGame(serviceWorker, TOASTER);
});

test("cost: a site changing the page every frame with a hole open; selector work for 64 hidden elements", { tag: "@timing" }, async ({ context, serviceWorker, timing }) => {
  test.setTimeout(120_000);
  // (a) The real game on Toaster, a hole open, the site inserting and removing a node at
  // the top of body every frame (every hidden element's path changes each time).
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const b = await siteGallery(page);
  // The same churn with the game playing and no hole open (our observer is off): the baseline.
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing, { timeout: 10_000 }).toBe(true);
  const base = await churnFor2s(page, "");
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
  expect(await grabB(page, serviceWorker, b)).not.toBeNull();
  await expect.poll(async () => (await afterChange(page, "none")).hidden).toEqual(["B"]);
  const churn = await churnFor2s(page, "B");
  const h = await holes(serviceWorker);
  const costA = (
    `H2 cost (a): a node churned at body's top every frame, game playing: ${base.fps.toFixed(1)} fps without a hole, ${churn.fps.toFixed(1)} fps with one; ` +
      `${h.tracked} rewrites, longest tracking pass ${h.trackMaxMs.toFixed(3)} ms; wrong frames ${churn.wrong}`
  );
  console.log(costA);
  expect(base.wrong).toBe(0);
  expect(churn.wrong).toBe(0);
  expect(h.tracked).toBeGreaterThan(30);
  // Wall clock, the timing lane only: the frame-budget bar (50 fps), and within 10% of the
  // same churn with no hole open (our observer's share; measured 57–60 against 60).
  if (timing) {
    wallClock("churn fps", churn.fps, { atLeast: 50 }, costA);
    expect(churn.fps, costA).toBeGreaterThanOrEqual(0.9 * base.fps); // paired within the test: our observer's share
    wallClock("track max ms", h.trackMaxMs, { atMost: 4 }, costA);
  }
  // Dismiss with the hole open: our sheet leaves, the site's stays, B shows.
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
  expect(await afterChange(page, "none")).toMatchObject({ hidden: [], siteFirst: true });

  // (b) The selector work alone at the cap: the game's path-and-check for the 64 most
  // deeply nested elements of the longest fixture, as one tracking pass.
  const long = await context.newPage();
  await long.goto(articleUrl(LONGEST_FIXTURE));
  const passMs = await long.evaluate(() => {
    const depth = (e: Element) => { let d = 0; for (let x: Element | null = e; x && x !== document.body; x = x.parentElement) d++; return d; };
    const deepest = [...document.body.querySelectorAll("*")].sort((x, y) => depth(y) - depth(x)).slice(0, 64);
    // As structuralPath does it (adapters/wikipedia/paths.ts): sibling counts, one body, no query.
    const pathOf = (el: Element) => {
      if (document.getElementsByTagName("body").length !== 1) return null;
      const steps: string[] = [];
      for (let e: Element = el; e !== document.body; e = e.parentElement!) {
        let i = 1;
        for (let x = e.previousElementSibling; x; x = x.previousElementSibling) i++;
        steps.push(`*:nth-child(${i})`);
      }
      return `body > ${steps.reverse().join(" > ")}`;
    };
    const runs: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      for (const el of deepest) pathOf(el);
      runs.push(performance.now() - t0);
    }
    return runs.sort((x, y) => x - y)[10]!;
  });
  const costB = `H2 cost (b): one tracking pass over the 64 deepest elements of ${LONGEST_FIXTURE}: median ${passMs.toFixed(3)} ms`;
  console.log(costB);
  if (timing) wallClock("pass ms", passMs, { atMost: 2 }, costB);
});
