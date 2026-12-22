// Spike S11, the layout matrix (ADR-020, decision 5): exact anchors checked in every
// layout of the matrix: page × engine × skin × width × text size × device pixel
// ratio. The same seed per page draws the same anchors in every layout, and each
// layout pins each anchor to the browser's own caret at its glyph, so an anchor made
// in one layout lands on the same character in every other. Pass bar: 100%.
//
// A pairwise cover on pull requests (S11_MATRIX unset); the full matrix on pushes to
// main (S11_MATRIX=full), split over four CI jobs (Playwright's --shard). Run with
// `pnpm test:matrix`.
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";
import { MATRIX_MOST, overCeilings } from "./support/exclusion-ceilings";
import { fullMatrix, layoutName, pairwiseMatrix, PAGES, textSizeClass } from "./support/matrix";
import { probeScript } from "./support/probe";

const ANCHORS = 200;
/** Seeded points per layout where the preview's lookup must match the full search. */
const LOOKUPS = 100;
const HEIGHT = 800;
const matrix = process.env["S11_MATRIX"] === "full" ? fullMatrix() : pairwiseMatrix();

type Failure = { check: string; text: string; got: unknown; where?: unknown; anchor?: unknown };

for (const layout of matrix) {
  test(`exact anchors on ${layoutName(layout)}`, async ({ context }) => {
    test.setTimeout(180_000);
    const tab = await context.newPage();
    const cdp = await context.newCDPSession(tab);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: layout.width, height: HEIGHT, deviceScaleFactor: layout.dpr, mobile: false });
    await tab.goto(articleUrl(layout.page, layout.engine, layout.skin));
    expect(await tab.evaluate(() => [innerWidth, devicePixelRatio])).toEqual([layout.width, layout.dpr]);
    const size = textSizeClass(layout.skin, layout.textSize);
    if (size) {
      // As the reader's own setting would; the game never sets it.
      const set = await tab.evaluate(({ pattern, name }) => {
        const html = document.documentElement;
        const re = new RegExp(pattern);
        const had = [...html.classList].filter((c) => re.test(c));
        html.classList.remove(...had);
        html.classList.add(name);
        return had.length;
      }, { pattern: size.pattern.source, name: size.name });
      expect(set, "the skin's text-size class is on the page, to be replaced").toBe(1);
    }
    if (layout.skin === "minerva") {
      // The reader's "expand all sections" setting: below 640 px the mobile skin
      // collapses every section but the lead, and text in a collapsed section has no
      // layout to point at (the sampler would only reach the lead).
      const expanded = await tab.evaluate(() => {
        const html = document.documentElement;
        const had = html.classList.contains("mf-expand-sections-clientpref-0");
        html.classList.replace("mf-expand-sections-clientpref-0", "mf-expand-sections-clientpref-1");
        return had;
      });
      expect(expanded, "the mobile skin's expand-sections class is on the page, to be replaced").toBe(true);
    }
    await tab.addScriptTag({ content: await probeScript() });
    const result = await tab.evaluate(
      ([count, seed]) => {
        type Probe = { sample(n: number, s: number): { anchors: unknown[]; excluded: Record<string, number>; noSpans: number; unboxed: unknown[] }; check(a: unknown[]): { checked: number; failures: Failure[]; runEdges: number; formulas: number } };
        const p = (globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe;
        const { anchors, excluded, noSpans, unboxed } = p.sample(count, seed);
        return { ...p.check(anchors), excluded, noSpans, unboxed };
      },
      [ANCHORS, PAGES.indexOf(layout.page) + 1] as const,
    );
    console.log(`${layoutName(layout)}: excluded ${JSON.stringify(result.excluded)}, bidi run edges ${result.runEdges}, formulas ${result.formulas}`);
    const summary = result.failures.slice(0, 10).map((f) => `${f.check}: "${f.text}" ${JSON.stringify(f.got)} at ${JSON.stringify(f.where)} wanted ${JSON.stringify(f.anchor)}`);
    expect(overCeilings(result.excluded, MATRIX_MOST[`${layout.page}/${layout.engine}/${layout.skin}`]), "excluded characters over their ceilings (ruling 6)").toEqual([]);
    expect(result.unboxed, "characters with no box that aren't a defined exclusion").toEqual([]);
    expect(result.noSpans, "text blocks without spans (anchored by box, not by character)").toBe(0);
    expect(result.checked).toBe(ANCHORS);
    expect(summary, `${result.failures.length} of ${result.checked} anchors failed`).toEqual([]);
    // The outline preview's lookup (ruling 4 on #203): the same anchor as the full search, anywhere in a block.
    const lookup = await tab.evaluate(([n, seed]) => (globalThis as unknown as { __anchorProbe: { lookup(n: number, s: number): { compared: number; fastPaths: number; mismatches: unknown[] } } }).__anchorProbe.lookup(n, seed), [LOOKUPS, PAGES.indexOf(layout.page) + 1] as const);
    expect(lookup.compared).toBeGreaterThan(LOOKUPS / 2);
    expect(lookup.mismatches, `preview lookup differs from the full search (${lookup.compared} points, ${lookup.fastPaths} on text)`).toEqual([]);
    await tab.close();
  });
}

// Word holes (ADR-023; the group 2 report's playtest risk): with 20 word holes open,
// the page's text and layout are unchanged, so the same seed draws the same anchors
// and every one still lands on its own glyph. One layout of the cover, on every run.
const HOLES = 20;
const holesLayout = matrix.find((l) => l.skin === "vector-2022" && l.engine === "legacy" && l.dpr === 1) ?? matrix[0]!;

test(`exact anchors with ${HOLES} word holes open on ${layoutName(holesLayout)}`, async ({ context, serviceWorker }) => {
  test.setTimeout(240_000);
  const layout = holesLayout;
  const url = articleUrl(layout.page, layout.engine, layout.skin);
  const tab = await context.newPage();
  const cdp = await context.newCDPSession(tab);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: layout.width, height: HEIGHT, deviceScaleFactor: layout.dpr, mobile: false });
  await tab.goto(url);
  await tab.addScriptTag({ content: await probeScript() });
  type Probe = { sample(n: number, s: number): { anchors: unknown[] }; check(a: unknown[]): { checked: number; failures: Failure[] } };
  const seed = PAGES.indexOf(layout.page) + 1;
  const sample = () =>
    tab.evaluate(([count, s]) => JSON.stringify((globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe.sample(count, s).anchors), [ANCHORS, seed] as const);
  const before = await sample();
  const page = await serialize(tab);

  const status = async () => (await gameStatus(serviceWorker, url))!;
  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  await gameCall(serviceWorker, url, "setHealAfter", 3600); // the holes stay open

  // One word of six letters or more from each paragraph, in order, until 20 holes are open.
  for (let p = 0, opened = 0; opened < HOLES; p++) {
    expect(p, `paragraphs to find ${HOLES} words in`).toBeLessThan(HOLES * 3);
    const word = await tab.evaluate((i) => {
      const para = document.querySelectorAll(".mw-parser-output > p")[i];
      if (!para) return null;
      const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        if (n.parentElement?.closest("a, .reference, .mw-editsection, sup, .mwe-math-element")) continue;
        const m = /\b[a-z]{6,}\b/.exec(n.data);
        if (!m) continue;
        para.scrollIntoView({ block: "center" });
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        const b = r.getClientRects()[0];
        if (!b || b.width === 0) continue;
        return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
      }
      return null;
    }, p);
    if (!word) continue;
    await gameCall(serviceWorker, url, "placeWizard", { x: word.x, y: word.y - 80 });
    // Settled: on the ground, or hanging from a ledge on the way down (an open hole's cut end is one, B2-04).
    await expect.poll(async () => {
      const w = (await status()).wizard;
      return w.onGround || w.hanging;
    }).toBe(true);
    if ((await gameCall(serviceWorker, url, "grabAt", { x: word.x + word.w / 2, y: word.y + word.h / 2 })) === null) continue;
    await expect.poll(async () => (await status()).props.props.at(-1)?.phase).toBe("carried");
    await gameCall(serviceWorker, url, "dropCarried");
    await expect.poll(async () => (await status()).props.props.at(-1)?.phase, { timeout: 10_000 }).toBe("resting");
    opened++;
  }
  expect((await status()).props.holes).toMatchObject({ open: HOLES, text: HOLES, hidden: 0 });

  // The hit tests read the page alone: our layers (props, the holes' click catchers)
  // are hidden from them for the check, as the game's own reads never see them.
  await tab.evaluate(() => document.querySelectorAll<HTMLElement>("[id^='ww-']").forEach((h) => (h.style.visibility = "hidden")));
  // A fresh probe: the first one keeps the reading it made before the holes opened.
  const fresh = await tab.addScriptTag({ content: await probeScript() });
  await fresh.evaluate((el) => (el as Element).remove()); // the restore check compares the page as it was
  expect(await sample(), "the same seed draws the same anchors with the holes open").toBe(before);
  const result = await tab.evaluate((a) => (globalThis as unknown as { __anchorProbe: Probe }).__anchorProbe.check(JSON.parse(a) as unknown[]), before);
  const summary = result.failures.slice(0, 10).map((f) => `${f.check}: "${f.text}" ${JSON.stringify(f.got)} at ${JSON.stringify(f.where)}`);
  expect(result.checked).toBe(ANCHORS);
  expect(summary, `${result.failures.length} of ${result.checked} anchors failed with ${HOLES} holes open`).toEqual([]);
  await tab.evaluate(() => document.querySelectorAll<HTMLElement>("[id^='ww-']").forEach((h) => (h.style.visibility = "")));

  await toggleGame(serviceWorker, url);
  await expect.poll(() => serialize(tab)).toBe(page);
  await tab.close();
});
