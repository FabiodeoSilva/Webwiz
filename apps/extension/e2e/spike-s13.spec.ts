// Spike S13 (ADR-023, plan step E1): from the extension's isolated world, can we
// (1) register a `ww-` CSS highlight that makes a word transparent, (2) style it and
// hide one image by an exact structural selector through a stylesheet inserted with
// `scripting.insertCSS`, and (3) undo both with `removeCSS` and clearing the
// highlight, leaving the page as it was? Replaced by E2's own tests.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, serialize, test } from "./fixtures";

type ChromeApi = {
  tabs: { query(q: { url: string }): Promise<{ id: number }[]> };
  scripting: {
    executeScript(o: { target: { tabId: number }; func: () => unknown }): Promise<{ result: unknown }[]>;
    insertCSS(o: { target: { tabId: number }; css: string }): Promise<void>;
    removeCSS(o: { target: { tabId: number }; css: string }): Promise<void>;
  };
};
type Box = { x: number; y: number; width: number; height: number };

type Step = "register" | "selector" | "clear";

/** Runs one spike step in the extension's isolated world of the tab at `url` (where game.js runs). */
const inIsolatedWorld = <R>(sw: Worker, url: string, step: Step): Promise<R> =>
  sw.evaluate(
    async ([pageUrl, name]) => {
      const api = (globalThis as unknown as { chrome: ChromeApi }).chrome;
      const tab = (await api.tabs.query({ url: pageUrl }))[0]!;
      const steps: Record<string, () => unknown> = {
        register: () => {
          const p = [...document.querySelectorAll("#mw-content-text .mw-parser-output > p")].find((e) => (e.textContent ?? "").trim().length > 40)!;
          const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode() as Text;
          while (node && !/\S{3,}/.test(node.data)) node = walker.nextNode() as Text;
          const m = /\S{3,}/.exec(node.data)!;
          const r = new Range();
          r.setStart(node, m.index);
          r.setEnd(node, m.index + m[0].length);
          CSS.highlights.set("ww-hole", new Highlight(r));
          return { has: CSS.highlights.has("ww-hole"), size: CSS.highlights.size, text: r.toString() };
        },
        selector: () => {
          const root = document.querySelector("#mw-content-text")!;
          const steps: string[] = [];
          for (let e: Element = root.querySelector("img")!; e !== root; e = e.parentElement!) steps.unshift(`*:nth-child(${[...e.parentElement!.children].indexOf(e) + 1})`);
          const selector = `#mw-content-text > ${steps.join(" > ")}`;
          return { selector, matches: document.querySelectorAll(selector).length };
        },
        clear: () => {
          for (const k of [...CSS.highlights.keys()]) if (String(k).startsWith("ww-")) CSS.highlights.delete(k);
          return CSS.highlights.size;
        },
      };
      const [res] = await api.scripting.executeScript({ target: { tabId: tab.id }, func: steps[name]! });
      return res!.result;
    },
    [url, step] as const,
  ) as Promise<R>;

const css = (sw: Worker, url: string, method: "insertCSS" | "removeCSS", text: string) =>
  sw.evaluate(
    async ([pageUrl, m, t]) => {
      const api = (globalThis as unknown as { chrome: ChromeApi }).chrome;
      const tab = (await api.tabs.query({ url: pageUrl }))[0]!;
      await api.scripting[m]({ target: { tabId: tab.id }, css: t });
    },
    [url, method, text] as const,
  );

/** Dark pixels (any channel under 128) in a clip of the page, as a share of all pixels. */
const ink = async (page: Page, clip: Box): Promise<number> => {
  const png = await page.screenshot({ clip, caret: "initial" }); // "hide" leaves style="" on every input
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

test("S13: highlights and an inserted stylesheet from the isolated world, then restore", async ({ context, serviceWorker }) => {
  const url = articleUrl("Toaster");
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);

  // The first word of the article's first paragraph, and the first image in the article.
  const target = await page.evaluate(() => {
    const p = [...document.querySelectorAll("#mw-content-text .mw-parser-output > p")].find((e) => (e.textContent ?? "").trim().length > 40)!;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode() as Text;
    while (node && !/\S{3,}/.test(node.data)) node = walker.nextNode() as Text;
    const m = /\S{3,}/.exec(node.data)!;
    const r = document.createRange();
    r.setStart(node, m.index);
    r.setEnd(node, m.index + m[0].length);
    const word = r.getBoundingClientRect();
    const img = document.querySelector("#mw-content-text img")!;
    img.scrollIntoView({ block: "center" });
    const i = img.getBoundingClientRect();
    window.scrollTo(0, 0);
    return { word: { x: word.x, y: word.y, width: word.width, height: word.height }, text: m[0], imgTop: i.top + scrollY };
  });
  expect(target.word.width).toBeGreaterThan(10);
  // After our own scrolling: Vector's sticky header reacts to scrolls by itself.
  const before = await serialize(page);

  // 1. A highlight registered from the isolated world.
  const registered = await inIsolatedWorld<{ has: boolean; size: number; text: string }>(serviceWorker, url, "register");
  expect(registered.has).toBe(true);
  expect(registered.text).toBe(target.text);
  const seenByPage = await page.evaluate(() => CSS.highlights.has("ww-hole"));

  // The image's exact structural selector: child positions from the article root, checked unique.
  const selector = await inIsolatedWorld<{ selector: string; matches: number }>(serviceWorker, url, "selector");
  expect(selector.matches).toBe(1);

  const word = { ...target.word, x: target.word.x - 1, width: target.word.width + 2 };
  const inkBefore = await ink(page, word);
  expect(inkBefore).toBeGreaterThan(0.05);

  // 2. The inserted stylesheet styles the highlight and hides the image.
  const sheet = `::highlight(ww-hole) { color: transparent; text-decoration: none; text-shadow: none; }\n${selector.selector} { visibility: hidden !important; }`;
  await css(serviceWorker, url, "insertCSS", sheet);
  await expect.poll(() => ink(page, word)).toBeLessThan(inkBefore / 10);
  const hidden = await page.evaluate((s) => getComputedStyle(document.querySelector(s)!).visibility, selector.selector);
  expect(hidden).toBe("hidden");
  const layoutKept = await page.evaluate((s) => document.querySelector(s)!.getBoundingClientRect().height > 0, selector.selector);
  expect(layoutKept).toBe(true);

  // 3. removeCSS and clearing the highlight restore it all.
  await css(serviceWorker, url, "removeCSS", sheet);
  await inIsolatedWorld(serviceWorker, url, "clear");
  await expect.poll(() => ink(page, word)).toBeGreaterThan(inkBefore * 0.9);
  expect(await page.evaluate((s) => getComputedStyle(document.querySelector(s)!).visibility, selector.selector)).toBe("visible");
  expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
  expect(await serialize(page)).toBe(before);

  console.log(`S13: highlight from the isolated world ok (word "${target.text}", ink ${inkBefore.toFixed(3)} → hidden → restored); page world sees it: ${seenByPage}; image hidden by ${selector.selector}; DOM byte-identical`);
});
