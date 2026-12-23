// Props work like their elements (ADR-023, decisions 5 and 6; plan E3): the wizard
// grabs words, from paragraphs, links and headings alike. A text prop draws its word
// in the source's own font and color, and its text can be selected and copied (the
// layer takes pointer events on props only). A link word keeps its main-namespace
// path. Restore stays exact.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

type Found = { text: string; x: number; y: number; w: number; h: number; style: { family: string; sizePx: number; weight: number; italic: boolean; color: string } };

/** The first word matching `word` in the first element matching `selector` that has one, scrolled to the middle; with its element's computed style. */
const findWord = (page: Page, selector: string, word: string): Promise<Found> =>
  page.evaluate(([sel, source]) => {
    const re = new RegExp(source);
    for (const el of document.querySelectorAll(sel)) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const m = re.exec(n.data);
        if (!m || n.parentElement?.closest(".reference, .mw-editsection")) continue;
        el.scrollIntoView({ block: "center" });
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        const b = r.getClientRects()[0]!;
        const cs = getComputedStyle(n.parentElement!);
        return {
          text: m[0],
          x: b.left + scrollX,
          y: b.top + scrollY,
          w: b.width,
          h: b.height,
          style: { family: cs.fontFamily, sizePx: parseFloat(cs.fontSize), weight: Number(cs.fontWeight), italic: cs.fontStyle !== "normal", color: cs.color },
        };
      }
    }
    throw new Error(`no ${source} in ${sel}`);
  }, [selector, word] as const);

const summon = async (sw: Worker) => {
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  await gameCall(sw, TOASTER, "setHealAfter", 60); // stays put while it's selected
};

/** Grabs the word, drops it, and returns the resting prop's centre (document px). */
const grabAndDrop = async (page: Page, sw: Worker, w: Found, kind: string) => {
  await gameCall(sw, TOASTER, "placeWizard", { x: w.x, y: w.y - 80 }); // above the word, inside the text column
  await expect.poll(async () => (await status(sw)).wizard.onGround).toBe(true);
  const obj = await gameCall<string | null>(sw, TOASTER, "grabAt", { x: w.x + w.w / 2, y: w.y + w.h / 2 });
  expect(obj, `a ${kind} word`).not.toBeNull();
  // By its id: a drop can knock a letter off the line below (B1), and that letter is a prop too.
  const mine = async () => (await status(sw)).props.props.find((p) => p.obj === obj);
  await expect.poll(async () => (await mine())?.phase).toBe("carried");
  const prop = (await mine())!;
  expect(prop.kind).toBe(kind);
  expect((await status(sw)).props.holes).toMatchObject({ text: (await status(sw)).props.holes.open, hidden: 0 }); // a word: a text hole
  await gameCall(sw, TOASTER, "dropCarried");
  await expect.poll(async () => (await mine())?.phase, { timeout: 10_000 }).toBe("resting");
  return (await mine())!;
};

/**
 * Double-clicks the prop's text and copies it. The wizard steps away first: inside his
 * reach ring a double click grabs a word (ADR-024, decision 1), so text is selected
 * outside it.
 */
const copyAt = async (page: Page, sw: Worker, prop: { obj: string; at: { x: number; y: number } | null }) => {
  const was = prop.at!;
  const away = was.x > 640 ? was.x - 400 : was.x + 400;
  await gameCall(sw, TOASTER, "placeWizard", { x: away, y: was.y - 80 });
  await expect.poll(async () => (await status(sw)).wizard.onGround).toBe(true);
  // Let go above his head, it rested on him (ADR-031: its spot was clear) and falls when he
  // steps away: copy it where it rests now.
  const now = async () => (await status(sw)).props.props.find((p) => p.obj === prop.obj);
  let at = (await now())!.at!;
  await expect.poll(async () => {
    const before = at;
    await page.waitForTimeout(150);
    at = (await now())!.at!;
    return Math.hypot(at.x - before.x, at.y - before.y);
  }, { timeout: 10_000 }).toBeLessThan(0.5); // still: where it rests now
  await page.evaluate((y) => window.scrollTo(0, y - 400), at.y);
  const view = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  await page.mouse.dblclick(at.x - view.x, at.y - view.y);
  await page.keyboard.press("ControlOrMeta+c");
  return page.evaluate(() => navigator.clipboard.readText());
};

// The debris canvas is compiled only into preview builds (ADR-028: opt-in).
test.describe("debris canvas (preview)", () => {
  test.use({ extensionPath: ".output/preview/chrome-mv3-e2e" });
  test("candidate debris rendering preserves ordinary paragraph/link props' source style and native copying", async ({ context, serviceWorker }, info) => {
    test.skip(info.project.name !== "e2e");
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(TOASTER);
    const before = await serialize(page);
    const looks = await pageLooks(page);
    await summon(serviceWorker);
    expect(await gameCall(serviceWorker, TOASTER, "setDebrisCanvas", true)).toBe(true);

    const plain = await findWord(page, ".mw-parser-output > p", "\\b[a-z]{7,}\\b");
    const word = await grabAndDrop(page, serviceWorker, plain, "word");
    expect(word.style).toEqual({ ...plain.style, family: word.style!.family });
    expect(plain.style.family.replace(/["']/g, "")).toContain(word.style!.family.replace(/["']/g, "").split(",")[0]!.trim());
    expect(word.linked).toBe(false);
    expect(await copyAt(page, serviceWorker, word)).toBe(plain.text);

    const linked = await findWord(page, ".mw-parser-output > p a[href^='/wiki/']:not([href*=':'])", "^[A-Za-z]{5,}$");
    const link = await grabAndDrop(page, serviceWorker, linked, "link");
    expect(link.linked).toBe(true);
    expect(link.style!.color).toBe(linked.style.color); // the link's own color
    expect(await copyAt(page, serviceWorker, link)).toBe(linked.text);

    await toggleGame(serviceWorker, TOASTER);
    await expect.poll(() => serialize(page)).toBe(before);
    await expect.poll(() => pageLooks(page)).toBe(looks);
  });
});

test("a grab on a heading takes the word under the point, not the whole heading", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await summon(serviceWorker);
  // A heading of two words or more: grab its first.
  const first = await findWord(page, ".mw-parser-output h2", "^[A-Za-z]{3,}(?= [A-Za-z])");
  const heading = await grabAndDrop(page, serviceWorker, first, "heading");
  expect(heading.style!.sizePx).toBeCloseTo(first.style.sizePx, 1);
  expect(await copyAt(page, serviceWorker, heading)).toBe(first.text);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(() => serialize(page)).toBe(before);
});
