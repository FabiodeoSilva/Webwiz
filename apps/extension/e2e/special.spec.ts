// Special pages (ADR-024, amendment 1): they play with no page identity. On
// Special:Search and Special:RecentChanges the game starts, an item is grabbed, and it
// travels to an article in the wizard's hands; nothing with a page identity is saved (the Store keeps the hand, M2 S1)
// on the special page (no ghost run, no saved anchor). Special:UserLogin is an
// account form: the game turns away with its toast and starts nothing.
import { readFileSync } from "node:fs";
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pierceTexts, test, toggleGame, workerState } from "./fixtures";

const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const TOASTER = articleUrl("Toaster");
const specialUrl = (name: string) => `https://en.wikipedia.org/wiki/Special:${name}`;
const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

/** Everything in the extension's `local` storage. */
const localStorage = (sw: Worker) =>
  sw.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { get(k: null): Promise<Record<string, unknown>> } } } }).chrome.storage.local.get(null));

/**
 * The middle of the first character of the first word of at least 3 letters in the
 * content's plain text (not inside a link or a form), in document px,
 * scrolled into view.
 */
const wordPoint = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector("#mw-content-text")!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const el = n.parentElement;
      if (!el || el.closest("a, form, input, select, textarea, button, script, style, [hidden]")) continue;
      const m = /\p{L}{3,}/u.exec(n.data);
      if (!m) continue;
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + 1);
      el.scrollIntoView({ block: "center" });
      const b = r.getClientRects()[0];
      if (!b || b.width === 0) continue;
      return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
    }
    return null;
  });

/** The first search result's title link, in document px, scrolled into view. */
const resultLink = (page: Page) =>
  page.evaluate(() => {
    const a = document.querySelector(".mw-search-result-heading a");
    if (!a) return null;
    a.scrollIntoView({ block: "center" });
    const b = a.getBoundingClientRect();
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  });

// Search with a query, as a reader sends it: a result's title link is taken (the
// reading has no text blocks in the results list). Recent changes: a word of its intro.
const CASES = [
  { name: "Search?search=kettle&fulltext=1", kind: "link", grain: "element", point: resultLink },
  { name: "RecentChanges", kind: "word", grain: "word", point: wordPoint },
] as const;

for (const { name, kind, grain, point } of CASES) {
  test(`Special:${name.split("?")[0]}: plays with no identity, a ${kind} travels to an article, and nothing with a page identity is saved`, async ({ context, serviceWorker }) => {
    test.setTimeout(90_000);
    const url = specialUrl(name);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    const before = await localStorage(serviceWorker);

    await toggleGame(serviceWorker, url);
    // He lands wherever he falls: a line, the floor, or a box such as a result's thumbnail frame.
    await expect.poll(async () => ["platform", "floor", "solid"].includes((await gameStatus(serviceWorker, url))?.wizard.ground ?? ""), { timeout: 15_000 }).toBe(true);
    const there = await status(serviceWorker, url);
    expect(there.page).toBeNull(); // no identity
    expect(there.ghost.recording).toBeNull(); // nothing recorded
    expect((await workerState(serviceWorker)).activeGame).toMatchObject({ lastPage: null });

    const at = await point(page);
    expect(at, `a ${kind} to grab`).not.toBeNull();
    expect(await gameCall(serviceWorker, url, "grabAt", { x: at!.x, y: at!.y, grain })).not.toBeNull();
    await expect.poll(async () => (await status(serviceWorker, url)).props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
    const held = (await status(serviceWorker, url)).props.props[0]!;
    expect(held).toMatchObject({ kind, from: "page" });
    // Held with no source: there's no page to anchor it to.
    await expect.poll(async () => (await workerState(serviceWorker)).held?.id).toBe(held.item);
    expect((await workerState(serviceWorker)).held).not.toHaveProperty("source");
    // The only local write is the Store's (M2 S1: the hand lives there, and `meta` on its first use):
    // an item with no source and no page data. Nothing with a page identity is saved (owner, 2026-12-10).
    const after = await localStorage(serviceWorker);
    const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    expect(changed.filter((k) => k !== "inventory" && k !== "meta")).toEqual([]);

    // Any navigation keeps the item in hand (ADR-024, decision 4): it arrives on the article.
    await page.goto(TOASTER);
    await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
    const arrived = await status(serviceWorker, TOASTER);
    expect(arrived.page).toMatchObject({ lang: "en" });
    expect(arrived.props.props).toHaveLength(1);
    expect(arrived.props.props[0]).toMatchObject({ kind, from: "link", home: false, item: held.item });
    // The special page saved nothing with a page identity: no ghost run of it, no saved anchor.
    const ghosts = (await localStorage(serviceWorker))["ghostRuns"] as { pages?: unknown[] } | undefined;
    expect(ghosts?.pages ?? []).toEqual((before["ghostRuns"] as { pages?: unknown[] } | undefined)?.pages ?? []);
    await toggleGame(serviceWorker, TOASTER);
  });
}

test("Special:UserLogin turns the wizard away with its toast, and starts nothing", async ({ context, serviceWorker }) => {
  const url = specialUrl("UserLogin");
  const page = await context.newPage();
  await page.goto(url);
  const before = await localStorage(serviceWorker);
  await toggleGame(serviceWorker, url);
  await expect.poll(() => pierceTexts(context, page)).toContain(MESSAGES["toastPageClosed"]!.message);
  expect(await gameStatus(serviceWorker, url)).toBeNull();
  expect(await workerState(serviceWorker)).toMatchObject({ registered: [], activeGame: null });
  expect(await localStorage(serviceWorker)).toEqual(before);
});
