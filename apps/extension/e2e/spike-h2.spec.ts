// Spike H2 (docs/plans/H1.md, "H2, H3 and the owner"): a game-owned stylesheet for
// element holes, instead of a stylesheet the worker inserts with `scripting.insertCSS`.
// The sheet is a constructed CSSStyleSheet the game appends to
// `document.adoptedStyleSheets` from its isolated world. The game holds the hidden
// element itself and rewrites the sheet's selector from it whenever the document
// changes, before the next frame. This spike is evidence only: the game still uses
// insertCSS (Rule 1's channels change only if the owner approves again). Findings and
// limits: docs/reviews/H2-spike.md.
//
// What it must show:
// 1. The three-image counterexample: a structural selector alone hides the wrong
//    image once the site removes an earlier sibling; tracking the node keeps the
//    hole on the image taken, through removals, insertions and a move.
// 2. The site's own stylesheets (linked, and its own adopted sheet) are left untouched.
// 3. Ordinary cleanup leaves the page byte-identical, its adopted sheets the same objects.
// 4. A site that removes our sheet: the game doesn't put it back, and closes its holes.
// 5. Abnormal lifecycle: an extension reload leaves the sheet behind unless the
//    orphaned world removes it itself; a new world can find it by its marker.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, pageLooks, reloadExtension, serialize, test } from "./fixtures";

const URL_ = articleUrl("Toaster");

type ChromeApi = {
  tabs: { query(q: { url: string }): Promise<{ id: number }[]> };
  scripting: {
    executeScript(o: { target: { tabId: number }; func: (...args: never[]) => unknown; args?: unknown[] }): Promise<{ result: unknown }[]>;
    insertCSS(o: { target: { tabId: number }; css: string }): Promise<void>;
    removeCSS(o: { target: { tabId: number }; css: string }): Promise<void>;
  };
};

type Step = "install" | "state" | "cleanup" | "sweep";

/** Runs one step in the extension's isolated world of the tab (where game.js runs). Steps are defined inline: executeScript serializes them. */
const inWorld = <R>(sw: Worker, step: Step, args: unknown[] = []): Promise<R> =>
  sw.evaluate(
    async ([pageUrl, name, a]) => {
      /** The game-owned sheet, installed in the extension's isolated world (where game.js runs). Self-contained: it's serialized. */
      const install = (watchOrphan: boolean) => {
        type H2 = {
          sheet: CSSStyleSheet;
          tracked: Element | null;
          selectors: string[];
          closed: string | null;
          observer: MutationObserver;
          frame: number;
          orphanWatch: number;
          cleanup(): void;
        };
        const g = globalThis as unknown as { __h2?: H2; chrome?: { runtime?: { id?: string } } };
        if (g.__h2) return "already";
        /** Child positions from body, the holes' selector form (HOLE_SELECTOR). */
        const pathOf = (el: Element): string | null => {
          const steps: string[] = [];
          for (let e: Element = el; e !== document.body; e = e.parentElement!) {
            if (!e.parentElement) return null;
            steps.unshift(`*:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
          }
          return `body > ${steps.join(" > ")}`;
        };
        const MARKER = "@layer ww-holes;";
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(MARKER);
        const tracked = document.querySelector('#h2-gallery img[alt="B"]')!;
        const h2: H2 = {
          sheet,
          tracked,
          selectors: [],
          closed: null,
          observer: new MutationObserver(() => write()),
          frame: 0,
          orphanWatch: 0,
          cleanup() {
            h2.observer.disconnect();
            cancelAnimationFrame(h2.frame);
            clearInterval(h2.orphanWatch);
            // Only our own sheet leaves; whatever the site holds now stays, in its order.
            document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
            delete g.__h2;
          },
        };
        const close = (why: string) => {
          h2.closed = why;
          h2.tracked = null;
          sheet.replaceSync(MARKER);
        };
        /** The sheet's one rule, from where the element is now; the hole closes when it's gone or its path isn't unique. */
        const write = () => {
          if (!h2.tracked) return;
          if (!h2.tracked.isConnected) return close("removed");
          const path = pathOf(h2.tracked);
          if (!path || document.querySelectorAll(path).length !== 1) return close("unmatched");
          if (h2.selectors.at(-1) === path) return;
          h2.selectors.push(path);
          sheet.replaceSync(`${MARKER}\n${path} { visibility: hidden !important; }`);
        };
        write();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        h2.observer.observe(document.body, { childList: true, subtree: true });
        // A site that drops our sheet: checked each frame; never put back, the holes close.
        const check = () => {
          if (!document.adoptedStyleSheets.includes(sheet) && h2.closed === null) {
            close("sheet removed by the site");
            h2.observer.disconnect();
            return;
          }
          h2.frame = requestAnimationFrame(check);
        };
        h2.frame = requestAnimationFrame(check);
        if (watchOrphan) {
          // As the game does (ORPHAN_CHECK_MS): once the extension is gone, clean up from this world.
          h2.orphanWatch = setInterval(() => {
            if (!g.chrome?.runtime?.id) h2.cleanup();
          }, 250) as unknown as number;
        }
        g.__h2 = h2;
        return h2.selectors[0] ?? null;
      }

      const state = () => {
        const h2 = (globalThis as unknown as { __h2?: { selectors: string[]; closed: string | null; sheet: CSSStyleSheet } }).__h2;
        return h2 ? { selectors: h2.selectors, closed: h2.closed, adopted: document.adoptedStyleSheets.includes(h2.sheet) } : null;
      }

      const cleanup = () => {
        const h2 = (globalThis as unknown as { __h2?: { cleanup(): void } }).__h2;
        h2?.cleanup();
        return h2 !== undefined;
      }

      /** From a world that holds no reference: our sheets by their marker. */
      const sweep = () => {
        const ours = document.adoptedStyleSheets.filter((s) => s.cssRules[0]?.cssText === "@layer ww-holes;");
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => !ours.includes(s));
        return ours.length;
      }


      const steps: Record<string, (...x: never[]) => unknown> = { install: install as (...x: never[]) => unknown, state, cleanup, sweep };
      const api = (globalThis as unknown as { chrome: ChromeApi }).chrome;
      const tab = (await api.tabs.query({ url: pageUrl }))[0]!;
      const [res] = await api.scripting.executeScript({ target: { tabId: tab.id }, func: steps[name]!, args: a });
      return res!.result;
    },
    [URL_, step, args] as const,
  ) as Promise<R>;

const css = (sw: Worker, method: "insertCSS" | "removeCSS", text: string) =>
  sw.evaluate(
    async ([pageUrl, m, t]) => {
      const api = (globalThis as unknown as { chrome: ChromeApi }).chrome;
      const tab = (await api.tabs.query({ url: pageUrl }))[0]!;
      await api.scripting[m]({ target: { tabId: tab.id }, css: t });
    },
    [URL_, method, text] as const,
  );

/** The site: three images in a gallery at the top of the article, and a sheet of its own (adopted), before the game starts. */
const site = async (page: Page) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(URL_);
  await page.evaluate(() => {
    const src = (document.querySelector("#mw-content-text img") as HTMLImageElement).src;
    const gallery = document.createElement("div");
    gallery.id = "h2-gallery";
    for (const alt of ["A", "B", "C"]) {
      const box = document.createElement("span");
      const img = document.createElement("img");
      img.src = src;
      img.alt = alt;
      img.width = 60;
      img.height = 40;
      box.append(img);
      gallery.append(box);
    }
    document.querySelector("#mw-content-text .mw-parser-output")!.prepend(gallery);
    const own = new CSSStyleSheet();
    own.replaceSync("#h2-gallery { padding: 2px; }");
    document.adoptedStyleSheets = [own];
    (window as unknown as { siteSheet: CSSStyleSheet }).siteSheet = own;
  });
};

/** Each gallery image's computed visibility, by alt, read at the page's next frame (what the player sees). */
const seen = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => resolve(Object.fromEntries([...document.querySelectorAll("img[alt]")].filter((i) => ["A", "B", "C"].includes(i.getAttribute("alt")!)).map((i) => [i.getAttribute("alt"), getComputedStyle(i).visibility])))),
      ),
  );

/** The site's stylesheets: every linked or inline one (href and rule count), and its adopted sheets (still its own objects, same text). */
const siteSheets = (page: Page) =>
  page.evaluate(() => {
    const own = (window as unknown as { siteSheet: CSSStyleSheet }).siteSheet;
    let rules = 0;
    const listed = [...document.styleSheets].map((s) => {
      try {
        rules = s.cssRules.length;
      } catch {
        rules = -1; // cross-origin
      }
      return `${s.href ?? "inline"} ${rules} ${s.disabled}`;
    });
    const adopted = document.adoptedStyleSheets;
    return { listed, siteFirst: adopted[0] === own, siteText: [...own.cssRules].map((r) => r.cssText).join("\n"), adopted: adopted.length };
  });

test.describe("spike H2: a game-owned stylesheet", () => {
  test("the counterexample: a structural selector alone hides the wrong image once the site removes an earlier one", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await site(page);
    const selector = await page.evaluate(() => {
      const steps: string[] = [];
      for (let e: Element = document.querySelector('#h2-gallery img[alt="B"]')!; e !== document.body; e = e.parentElement!) steps.unshift(`*:nth-child(${[...e.parentElement!.children].indexOf(e) + 1})`);
      return `body > ${steps.join(" > ")}`;
    });
    const rule = `${selector} { visibility: hidden !important; }`;
    await css(serviceWorker, "insertCSS", rule);
    await expect.poll(() => seen(page)).toEqual({ A: "visible", B: "hidden", C: "visible" });
    await page.evaluate(() => document.querySelector('#h2-gallery img[alt="A"]')!.parentElement!.remove());
    expect(await seen(page)).toEqual({ B: "visible", C: "hidden" }); // the wrong image
    await css(serviceWorker, "removeCSS", rule);
  });

  test("tracking the node: the hole stays on the image taken through removals, insertions and a move, at the next frame", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await site(page);
    const sheetsBefore = await siteSheets(page);
    expect(await inWorld<string>(serviceWorker, "install", [false])).toMatch(/^body > /);
    expect(await seen(page)).toEqual({ A: "visible", B: "hidden", C: "visible" });

    // The site removes the image before it (the counterexample), in one task; the next frame is right.
    await page.evaluate(() => document.querySelector('#h2-gallery img[alt="A"]')!.parentElement!.remove());
    expect(await seen(page)).toEqual({ B: "hidden", C: "visible" });
    // An insertion above the gallery shifts every position from the article down.
    await page.evaluate(() => document.querySelector("#mw-content-text .mw-parser-output")!.prepend(document.createElement("p")));
    expect(await seen(page)).toEqual({ B: "hidden", C: "visible" });
    // A move: the site puts the image somewhere else entirely.
    await page.evaluate(() => document.querySelector("#mw-content-text .mw-parser-output > p:nth-of-type(3)")!.append(document.querySelector('#h2-gallery img[alt="B"]')!));
    expect(await seen(page)).toEqual({ B: "hidden", C: "visible" });
    const tracked = await inWorld<{ selectors: string[]; closed: string | null; adopted: boolean }>(serviceWorker, "state");
    expect(tracked.selectors).toHaveLength(4); // a new selector for each change
    expect(tracked.closed).toBeNull();

    // The site's own sheets: untouched, ours after theirs while the hole is open.
    const during = await siteSheets(page);
    expect(during.listed).toEqual(sheetsBefore.listed);
    expect(during.siteFirst).toBe(true);
    expect(during.siteText).toBe(sheetsBefore.siteText);
    expect(during.adopted).toBe(2);

    // The site removes the image: the hole closes, nothing else is hidden.
    await page.evaluate(() => document.querySelector('img[alt="B"]')!.remove());
    expect(await seen(page)).toEqual({ C: "visible" });
    expect((await inWorld<{ closed: string | null }>(serviceWorker, "state")).closed).toBe("removed");

    expect(await inWorld<boolean>(serviceWorker, "cleanup")).toBe(true);
    const after = await siteSheets(page);
    expect(after).toEqual({ ...sheetsBefore, adopted: 1 });
  });

  test("ordinary cleanup: the page byte-identical, its looks and its adopted sheets as they were", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await site(page);
    const before = await serialize(page);
    const looks = await pageLooks(page);
    const sheets = await siteSheets(page);
    await inWorld(serviceWorker, "install", [false]);
    expect(await seen(page)).toMatchObject({ B: "hidden" });
    expect(await serialize(page)).toBe(before); // an adopted sheet isn't in the document's markup
    await inWorld(serviceWorker, "cleanup");
    expect(await seen(page)).toEqual({ A: "visible", B: "visible", C: "visible" });
    expect(await serialize(page)).toBe(before);
    expect(await pageLooks(page)).toBe(looks);
    expect(await siteSheets(page)).toEqual(sheets);
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
  });

  test("a site that removes our sheet: not put back, the holes close", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await site(page);
    await inWorld(serviceWorker, "install", [false]);
    expect(await seen(page)).toMatchObject({ B: "hidden" });
    // The site sets its own list, dropping ours (as a framework re-rendering its styles would).
    await page.evaluate(() => {
      document.adoptedStyleSheets = [(window as unknown as { siteSheet: CSSStyleSheet }).siteSheet];
    });
    await expect.poll(async () => (await inWorld<{ closed: string | null }>(serviceWorker, "state")).closed).toBe("sheet removed by the site");
    // Several frames later: still not back, and the image shows.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
    expect(await seen(page)).toEqual({ A: "visible", B: "visible", C: "visible" });
    expect((await inWorld<{ adopted: boolean }>(serviceWorker, "state")).adopted).toBe(false);
    await inWorld(serviceWorker, "cleanup");
    expect(await page.evaluate(() => document.adoptedStyleSheets[0] === (window as unknown as { siteSheet: CSSStyleSheet }).siteSheet)).toBe(true);
  });

  test("abnormal lifecycle: an extension reload leaves the sheet behind, still followed by the orphaned world; a new world finds it by its marker", async ({ context, serviceWorker }) => {
    test.setTimeout(60_000);
    const page = await context.newPage();
    await site(page);
    await inWorld(serviceWorker, "install", [false]);
    const worker = await reloadExtension(context);
    await page.bringToFront();
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1000)));
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(2);
    expect(await seen(page)).toMatchObject({ B: "hidden" });
    // The old world still runs after the reload: its observer keeps following the node.
    await page.evaluate(() => document.querySelector('#h2-gallery img[alt="A"]')!.parentElement!.remove());
    expect(await seen(page)).toEqual({ B: "hidden", C: "visible" });
    // The new extension's world holds no reference, but finds the sheet by its marker.
    expect(await inWorld<number>(worker, "sweep")).toBe(1);
    expect(await seen(page)).toEqual({ B: "visible", C: "visible" });
    expect(await page.evaluate(() => document.adoptedStyleSheets[0] === (window as unknown as { siteSheet: CSSStyleSheet }).siteSheet && document.adoptedStyleSheets.length === 1)).toBe(true);
  });

  test("abnormal lifecycle: with an orphan watch (as the game has), the orphaned world removes its own sheet", async ({ context, serviceWorker }) => {
    test.setTimeout(60_000);
    const page = await context.newPage();
    await site(page);
    const before = await serialize(page);
    await inWorld(serviceWorker, "install", [true]);
    expect(await seen(page)).toMatchObject({ B: "hidden" });
    await reloadExtension(context);
    await page.bringToFront();
    await expect.poll(() => page.evaluate(() => document.adoptedStyleSheets.length), { timeout: 5000 }).toBe(1);
    expect(await seen(page)).toEqual({ A: "visible", B: "visible", C: "visible" });
    expect(await serialize(page)).toBe(before);
  });
});
