// Every page, every language (ADR-024, decision 7): on pages of three other editions
// (Hebrew, right to left; Japanese, no spaces between words; German) and on two other
// namespaces (a talk page, a category), the game starts, a click takes one character
// and E a word, and F follows a link on the same edition. Words are found in the
// page's language; Hebrew text props keep their direction. Focus moving into the
// search box releases the keyboard.
import type { Page, Worker } from "@playwright/test";
import { manifest } from "@webwiz/test-fixtures";
import { expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

/** The placeholder wizard's box (render's WIZARD_SIZE). */
const WIZARD = { w: 18, h: 44 };

const urlOf = (lang: string, pageName: string) => `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(pageName)}`;
const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

const start = async (page: Page, sw: Worker, url: string) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await toggleGame(sw, url);
  // Standing: on a platform, or on the page's floor (a short category page).
  await expect.poll(async () => ["platform", "floor"].includes((await gameStatus(sw, url))?.wizard.ground ?? ""), { timeout: 15_000 }).toBe(true);
};

/**
 * The middle of the first character of the `nth` word (from 0) of the content's text
 * (paragraphs, definitions, list items), in document px, scrolled into view; and that word's
 * length in graphemes, segmented in the page's language as the game does.
 */
const wordPoint = (page: Page, nth: number) =>
  page.evaluate((nth) => {
    let seen = 0;
    const lang = document.documentElement.lang;
    const words = new Intl.Segmenter(lang, { granularity: "word" });
    const graphemes = new Intl.Segmenter(lang, { granularity: "grapheme" });
    // Paragraphs first, then definitions and list items: text the reading keeps (not
    // notes, navigation boxes or references). A category's own text is its listing's
    // intro, outside the parsed content.
    const candidates = ["p", "dd", "li"].flatMap((tag) => [...document.querySelectorAll(`#mw-content-text ${tag}`)]);
    for (const p of candidates) {
      if (p.closest(".hatnote, .navbox, .references, .reflist, .toc, .mw-empty-elt, table") || (p.textContent ?? "").trim().length < 12) continue;
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        // Plain text of the element itself: not a link, a footnote or a pronunciation.
        if (n.parentElement !== p) continue;
        for (const seg of words.segment(n.data)) {
          if (!seg.isWordLike || [...graphemes.segment(seg.segment)].length < 2) continue;
          if (seen++ < nth) continue;
          p.scrollIntoView({ block: "center" });
          const r = document.createRange();
          const first = [...graphemes.segment(seg.segment)][0]!.segment;
          r.setStart(n, seg.index);
          r.setEnd(n, seg.index + first.length);
          const b = r.getClientRects()[0];
          if (!b || b.width === 0) continue;
          return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY, chars: [...graphemes.segment(seg.segment)].length };
        }
      }
    }
    return null;
  }, nth);

/** The first link in the content to another page of this edition the allowlist follows (a prefix when asked). */
const linkOf = (page: Page, prefix: string) =>
  page.evaluate((pre) => {
    for (const a of document.querySelectorAll<HTMLAnchorElement>(".mw-parser-output a[href^='/wiki/']")) {
      const title = decodeURIComponent(a.getAttribute("href")!.slice("/wiki/".length));
      if (a.closest("figure, .mw-references-wrap, .reflist, sup, .navbox") || a.getClientRects().length === 0) continue;
      if (pre ? !title.startsWith(pre) : title.includes(":")) continue;
      if (title === decodeURIComponent(location.pathname.slice("/wiki/".length))) continue;
      a.scrollIntoView({ block: "center" });
      const r = document.createRange();
      r.selectNodeContents(a);
      const b = r.getClientRects()[0]!;
      return { href: a.getAttribute("href")!.split("#")[0]!, x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
    }
    return null;
  }, prefix);

const carried = async (sw: Worker, url: string) => {
  await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.phase === "carried")?.kind, { timeout: 15_000 }).toBeDefined();
  return (await status(sw, url)).props.props.find((p) => p.phase === "carried")!;
};

const putDown = async (sw: Worker, url: string, obj: string) => {
  await gameCall(sw, url, "dropCarried");
  await expect.poll(async () => {
    const phase = (await status(sw, url)).props.props.find((p) => p.obj === obj)?.phase;
    return phase !== "carried" && phase !== "throwing";
  }, { timeout: 15_000 }).toBe(true);
};

/** Each fixture of decision 7, with the link prefix it travels through ("" for a plain title). */
const PAGES = (manifest().others ?? []).map((p) => ({
  ...p,
  url: urlOf(p.lang, p.pageName),
  via: p.pageName.startsWith("Talk:") ? "User:" : "",
}));

test("the fixtures cover decision 7: three editions (one right to left, one Chinese or Japanese), a talk page and a category", () => {
  const langs = new Set(PAGES.map((p) => p.lang));
  expect(langs).toEqual(new Set(["en", "de", "he", "ja"]));
  expect(PAGES.some((p) => p.pageName.startsWith("Talk:"))).toBe(true);
  expect(PAGES.some((p) => p.pageName.startsWith("Category:"))).toBe(true);
});

for (const fixture of PAGES) {
  test(`${fixture.lang}: ${fixture.pageName}: summon, grab a character and a word, travel a link`, async ({ context, serviceWorker }) => {
    test.setTimeout(90_000);
    const page = await context.newPage();
    const url = fixture.url;
    await start(page, serviceWorker, url);
    expect((await status(serviceWorker, url)).page).toMatchObject({ lang: fixture.lang, pageId: fixture.pageId });

    // A click takes one character, E the word (ADR-024, decision 3), in the page's language.
    const at = await wordPoint(page, 0);
    expect(at, "a word to grab").not.toBeNull();
    expect(await gameCall(serviceWorker, url, "grabAt", { x: at!.x, y: at!.y, grain: "character" })).not.toBeNull();
    const character = await carried(serviceWorker, url);
    expect(character).toMatchObject({ kind: "word", chars: 1 });
    if (fixture.lang === "he") expect(character.style?.dir).toBe("rtl");
    await putDown(serviceWorker, url, character.obj);

    const next = await wordPoint(page, 1); // the next word: the first has a character's hole in it
    expect(await gameCall(serviceWorker, url, "grabAt", { x: next!.x, y: next!.y, grain: "word" })).not.toBeNull();
    const word = await carried(serviceWorker, url);
    expect(word).toMatchObject({ kind: "word" });
    expect(word.chars).toBeGreaterThan(1);
    if (fixture.lang === "he") expect(word.style?.dir).toBe("rtl");
    else expect(word.style?.dir).toBeUndefined();
    await putDown(serviceWorker, url, word.obj);

    // F on a link to another page of this edition follows it (a user page from the talk page).
    const link = await linkOf(page, fixture.via);
    expect(link, `a link${fixture.via ? ` to ${fixture.via}` : ""} on ${fixture.pageName}`).not.toBeNull();
    const target = new URL(link!.href, url).href;
    // Not captured: a page of its own, so the navigation lands (the fixture server has no 404 page to show).
    await context.route(target, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Next</title><p>The next page.</p>" }));
    expect(await gameCall(serviceWorker, url, "placeWizard", { x: link!.x - WIZARD.w / 2, y: link!.y - WIZARD.h / 2 })).toBe(true);
    await page.keyboard.press("KeyF");
    await page.waitForURL(target, { timeout: 15_000 });
  });
}

test("he: focus moving into the search box releases a held key, and typing there doesn't move the wizard", async ({ context, serviceWorker }) => {
  const he = PAGES.find((p) => p.lang === "he")!;
  const page = await context.newPage();
  await start(page, serviceWorker, he.url);
  const x0 = (await status(serviceWorker, he.url)).wizard.x;
  await page.keyboard.down("KeyD");
  await expect.poll(async () => Math.abs((await status(serviceWorker, he.url)).wizard.x - x0)).toBeGreaterThan(10);
  // Focus moves to the search box with the key still down (no key-up reaches the game).
  await page.locator("#searchInput").focus();
  await page.waitForTimeout(400); // the wizard slows to a stop
  const stopped = (await status(serviceWorker, he.url)).wizard.x;
  await page.waitForTimeout(400);
  expect((await status(serviceWorker, he.url)).wizard.x).toBe(stopped);
  await page.keyboard.up("KeyD");
  await page.keyboard.type("dad ws");
  expect(await page.locator("#searchInput").inputValue()).toBe("dad ws");
  expect((await status(serviceWorker, he.url)).wizard.x).toBe(stopped);
});
