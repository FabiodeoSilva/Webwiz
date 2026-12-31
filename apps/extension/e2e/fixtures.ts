import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, test as base, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { findOther, findPage, findSpecial, pageHtml, resource, type Skin } from "@webwiz/test-fixtures";
import type { GameStatus } from "../lib/game-instance";
import type { Item } from "@webwiz/protocol";
import { DEFAULT_TUNING } from "@webwiz/content";

export type ExtensionOptions = {
  extensionPath: string;
  /**
   * Whether the consent card was already answered (both switches off) when a test
   * starts: true everywhere but the consent spec, so a first summon plays at once.
   * Answered through the worker, as the card does (M1 PR I).
   */
  consentAnswered: boolean;
  expectedLatencyMs: number;
  /** Playwright turns Chrome's back/forward cache off by default; tests of restores turn it back on. */
  backForwardCache: boolean;
  /**
   * Whether wall-clock percentiles are asserted (ADR-022, decision 3). Off in the
   * pull-request lane, which keeps every counted check; on in the nightly "timing"
   * project and on the reference machine.
   */
  timing: boolean;
  /** Records the context as video at this viewport size, into `dir` (S12's replays for testers); null for none. */
  filmed: { dir: string; width: number; height: number } | null;
  /** The device pixel ratio the browser draws at (ruling 4's DPR 2 case); 1 by default. */
  dpr: number;
};

const PAGES = new URL("./pages/", import.meta.url).pathname;

// A transparent 1×1 GIF: images keep their width/height attributes, so layout holds.
const BLANK_GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/**
 * Serve pages in place of Wikipedia, so tests never touch the network: our
 * synthetic pages (e2e/pages) first, then pages captured by tools/fixture-capture,
 * with their saved stylesheets. Wikipedia's images become blank images.
 */
export const serveWikipedia = async (context: BrowserContext): Promise<void> => {
  // Every Wikimedia image host (upload., thumb. and the like) gets a blank image: in
  // CI, which has network, real images loaded and changed what the tests saw.
  await context.route(/^https:\/\/[a-z.-]+\.wikimedia\.org\//, (route) => route.fulfill({ contentType: "image/gif", body: BLANK_GIF }));
  await context.route(/^https:\/\/[a-z-]+\.wikipedia\.org\//, async (route) => {
    const url = route.request().url();
    const title = new URL(url).pathname.match(/^\/wiki\/([^/?#]+)$/)?.[1];
    const name = title ? decodeURIComponent(title) : null;
    const synthetic = name ? join(PAGES, `${name.replace(/:/g, "_")}.html`) : null;
    if (synthetic && existsSync(synthetic)) {
      await route.fulfill({ contentType: "text/html; charset=utf-8", body: readFileSync(synthetic, "utf8") });
      return;
    }
    // Like Wikipedia: ?useparsoid=1 asks for the Parsoid rendering, anything else gets
    // the legacy one; ?useformat=mobile gets the mobile skin, ?useskin=vector legacy
    // Vector, anything else Vector 2022.
    const parsed = new URL(url);
    const engine = parsed.searchParams.get("useparsoid") === "1" ? "parsoid" : "legacy";
    const skin = parsed.searchParams.get("useformat") === "mobile" ? "minerva" : parsed.searchParams.get("useskin") === "vector" ? "vector" : "vector-2022";
    // Another edition or namespace (ADR-024, decision 7): by the host's edition and the title.
    const lang = /^([a-z][a-z0-9-]*)\.wikipedia\.org$/.exec(parsed.host)?.[1] ?? "en";
    const other = name && engine === "legacy" && skin === "vector-2022" ? findOther(lang, name) : undefined;
    // A special page (ADR-024, amendment 1): English, legacy Vector 2022, by its name.
    const special = name && lang === "en" && engine === "legacy" && skin === "vector-2022" ? findSpecial(name) : undefined;
    const captured = other ?? special ?? (name && lang === "en" ? findPage(name, engine, skin) : undefined);
    if (captured) {
      await route.fulfill({ contentType: "text/html; charset=utf-8", body: pageHtml(captured) });
      return;
    }
    const css = resource(url);
    if (css !== null) {
      await route.fulfill({ contentType: "text/css; charset=utf-8", body: css });
      return;
    }
    // Anything else: blank images (logos, icons), nothing for the rest.
    if (route.request().resourceType() === "image") await route.fulfill({ contentType: "image/gif", body: BLANK_GIF });
    else await route.fulfill({ status: 404, body: "" });
  });
};

/**
 * An article's URL, asked for the way a reader does: Parsoid with ?useparsoid=1,
 * legacy Vector with ?useskin=vector, the mobile skin with ?useformat=mobile.
 */
/** The wizard's box (his feet, Section 5.7) and his drawn height, px. */
export const WIZARD = { w: DEFAULT_TUNING.wizardWidth, h: DEFAULT_TUNING.wizardHeight } as const;
export const JAY_DRAWN_PX = 220;

export const articleUrl = (title: string, engine: "legacy" | "parsoid" = "legacy", skin: Skin = "vector-2022") => {
  const query = [skin === "vector" ? "useskin=vector" : skin === "minerva" ? "useformat=mobile" : "", engine === "parsoid" ? "useparsoid=1" : ""].filter(Boolean).join("&");
  return `https://en.wikipedia.org/wiki/${title}${query ? `?${query}` : ""}`;
};

/** A page off Wikipedia, for leaving it in the game tab. */
export const OUTSIDE_URL = "https://example.org/";
export const serveOutside = (context: BrowserContext) =>
  context.route(OUTSIDE_URL, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Elsewhere</title><p>Not the Great Library.</p>" }));

/** The whole document as the browser holds it now. */
export const serialize = (page: Page): Promise<string> =>
  page.evaluate(() => new XMLSerializer().serializeToString(document));

/**
 * The restore gate's look checks (ADR-023, decision 1): our `ww-` highlights in the
 * page's registry, and the computed looks of a sample of article elements (every
 * image, link and heading, and the first paragraphs). Compare before the summon
 * and after the dismiss, beside `serialize`. Also the page's adopted sheets (H2).
 */
export const pageLooks = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const ours = [...CSS.highlights.keys()].filter((k) => String(k).startsWith("ww-")).sort();
    const highlights = [...CSS.highlights.entries()].map(([name, highlight]) => [name, highlight.size, highlight.priority, highlight.type]);
    // The article, and the page around it (ADR-024, decision 6: holes anywhere in body).
    const els = [...document.querySelectorAll("#mw-content-text :is(img, a, h2, h3), #mw-content-text p:nth-of-type(-n+5), body :is(header, nav, footer, #footer, #p-views, .vector-toc, #mw-panel) a")];
    const looks = els.map((el) => {
      const c = getComputedStyle(el);
      return [c.visibility, c.color, c.textDecorationLine, c.opacity, c.pointerEvents];
    });
    // H2: compare every rule; preserving the marker does not prove the sheet survived.
    const adopted = document.adoptedStyleSheets.map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText));
    return JSON.stringify({ ours, highlights, looks, adopted });
  });

/** A URL convenience target is valid only if it identifies one tab. Use a
 * numeric ID when exercising duplicate tabs or following navigation. */
export type TabTarget = string | number;

export const tabIdsAt = (sw: Worker, url: string): Promise<number[]> =>
  sw.evaluate(async (href) => {
    const api = (globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id?: number; url?: string }[]> } } }).chrome;
    return (await api.tabs.query({})).flatMap((tab) => tab.url === new URL(href).href && tab.id !== undefined ? [tab.id] : []);
  }, url);

type HookMethod = "toggleGame" | "gameStatus" | "inject" | "gameCall" | "doubleClick";

/** All coordinator test calls use the same tab resolution, not first-match order. */
const callHook = <R>(sw: Worker, target: TabTarget, method: HookMethod, arg?: unknown, gameMethod?: string): Promise<R> =>
  sw.evaluate(async ([tabTarget, name, value, gameName]) => {
    const api = (globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id?: number; url?: string }[]> } } }).chrome;
    const hook = (globalThis as unknown as { __webwizE2E: {
      toggleGame(tabId: number): Promise<string>;
      gameStatus(tabId: number): Promise<unknown>;
      inject(tabId: number): Promise<void>;
      gameCall(tabId: number, method: string, arg: unknown): Promise<unknown>;
    } }).__webwizE2E;
    let tabId: number;
    if (typeof tabTarget === "number") tabId = tabTarget;
    else {
      const href = new URL(tabTarget).href;
      const tabs = await api.tabs.query({});
      // A URL with no fragment may refer to that same document after an anchor jump.
      // Never match a different query, article name prefix, or a second copy of it.
      const matches = tabs.filter((tab) => tab.url === href || (!href.includes("#") && tab.url?.split("#")[0] === href));
      if (matches.length !== 1 || matches[0]?.id === undefined) throw new Error(`expected one tab at ${href}, found ${matches.length}; use a tab ID`);
      tabId = matches[0].id;
    }
    if (name === "gameCall") return hook.gameCall(tabId, gameName!, value);
    if (name === "doubleClick") {
      const first = hook.toggleGame(tabId);
      await new Promise((r) => setTimeout(r, value as number));
      return Promise.all([first, hook.toggleGame(tabId)]);
    }
    return hook[name](tabId);
  }, [target, method, arg ?? null, gameMethod ?? null] as const) as Promise<R>;

/** Two toolbar clicks, gapMs apart, without waiting for the first to finish. */
export const doubleClick = (sw: Worker, target: TabTarget, gapMs: number): Promise<string[]> =>
  callHook<string[]>(sw, target, "doubleClick", gapMs);

/** Calls the same toggle the toolbar button calls. */
export const toggleGame = (sw: Worker, target: TabTarget) => callHook<string>(sw, target, "toggleGame");
/** The running game's status in that tab, or null. */
export const gameStatus = (sw: Worker, target: TabTarget) => callHook<GameStatus | null>(sw, target, "gameStatus");
/** Injects game.js directly, bypassing the toggle. */
export const injectGame = (sw: Worker, target: TabTarget) => callHook<void>(sw, target, "inject");

type ActiveGameRecord = { tabId: number; lastPage: { lang: string; pageId: number; rev: number } | null } | null;

/**
 * The worker's view: registered content-script IDs, the active game, relay messages
 * handled, and the Store (M2 S1): the inventory record and the item in hand.
 */
export const workerState = (sw: Worker): Promise<{ registered: string[]; activeGame: ActiveGameRecord; relayMessages: number; inventory: { rev: number; items: Item[] }; held: Item | null }> =>
  sw.evaluate(async () => {
    const hook = (globalThis as unknown as {
      __webwizE2E: { registeredScripts(): Promise<{ id: string }[]>; activeGame(): Promise<unknown>; inventory(): Promise<{ rev: number; items: Item[] }>; stats: { relayMessages: number } };
    }).__webwizE2E;
    const inventory = await hook.inventory();
    return {
      registered: (await hook.registeredScripts()).map((s) => s.id),
      activeGame: (await hook.activeGame()) as ActiveGameRecord,
      relayMessages: hook.stats.relayMessages,
      inventory,
      held: inventory.items.find((i) => i.held) ?? null,
    };
  });

/** Calls a method on the game instance through the e2e hook. */
export const gameCall = <R>(sw: Worker, target: TabTarget, method: string, arg?: unknown): Promise<R> =>
  callHook<R>(sw, target, "gameCall", arg, method);

/**
 * Every text node in the document, closed shadow roots included (DevTools DOM with
 * pierce): how tests read what our layers show, such as a toast or the pause menu.
 */
export const pierceTexts = async (context: BrowserContext, page: Page): Promise<string[]> => {
  const cdp = await context.newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const all: string[] = [];
    const walk = (n: { nodeValue?: string; nodeType: number; children?: unknown[]; shadowRoots?: unknown[] }) => {
      if (n.nodeType === 3 && n.nodeValue) all.push(n.nodeValue);
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c as typeof n);
    };
    walk(root as never);
    return all;
  } finally {
    await cdp.detach();
  }
};

/** The pause menu's buttons, in order: Esc focuses the first, Tab moves down. */
export const MENU = ["resume", "controls", "privacy", "echo", "recenter", "dismiss"] as const;

/** Opens the pause menu with Esc and presses one of its buttons, keyboard only. */
export const pressMenu = async (page: Page, button: (typeof MENU)[number]): Promise<void> => {
  await page.keyboard.press("Escape");
  for (let i = 0; i < MENU.indexOf(button); i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
};

/** How many elements <html> holds while a game runs: <head>, <body>, the document layer and the screen layer. */
export const WITH_GAME = 4;

/** How many elements <html> holds: 2 for the page alone, WITH_GAME with our layers. */
export const htmlChildren = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.children.length);

/**
 * Chromium with the unpacked extension, serving our saved pages. `userDataDir` ""
 * is a fresh profile deleted on close; a folder keeps the profile, so a spec can close
 * the browser and open it again on the same storage (M2 S2: the bag across a restart).
 */
export const launchExtension = async (
  extensionPath: string,
  userDataDir: string,
  opts: { backForwardCache?: boolean; filmed?: ExtensionOptions["filmed"]; dpr?: number } = {},
): Promise<BrowserContext> => {
  const path = resolve(extensionPath);
  if (!existsSync(join(path, "manifest.json"))) throw new Error(`No e2e build at ${path}: run \`pnpm build:e2e\`.`);
  const { backForwardCache = false, filmed = null, dpr = 1 } = opts;
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
    ...(backForwardCache ? { ignoreDefaultArgs: ["--disable-back-forward-cache"] } : {}),
    ...(dpr !== 1 ? { deviceScaleFactor: dpr } : {}),
    ...(filmed ? { viewport: { width: filmed.width, height: filmed.height }, recordVideo: { dir: filmed.dir, size: { width: filmed.width, height: filmed.height } } } : {}),
  });
  await serveWikipedia(context);
  return context;
};

/**
 * Reloads the unpacked extension the way an update replaces it (M2 N2): the reload
 * button of chrome://extensions, in developer mode. (`chrome.runtime.reload()` only
 * unloads an extension loaded from the command line.) Resolves with the new worker.
 */
export const reloadExtension = async (context: BrowserContext): Promise<Worker> => {
  const next = context.waitForEvent("serviceworker");
  const page = await context.newPage();
  await page.goto("chrome://extensions");
  await page.locator("#devMode").click();
  await page.locator("#dev-reload-button").click();
  const worker = await next;
  await page.close();
  return worker;
};

/** The extension's service worker, with the consent card answered (both off) unless asked otherwise. */
export const workerOf = async (context: BrowserContext, consentAnswered: boolean): Promise<Worker> => {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  if (consentAnswered) {
    await sw.evaluate(() => (globalThis as unknown as { __webwizE2E: { setConsent(change: { telemetry: boolean; crashReports: boolean }): Promise<unknown> } }).__webwizE2E.setConsent({ telemetry: false, crashReports: false }));
  }
  return sw;
};

/**
 * The box (viewport px) of the first element matching `selector` inside our closed
 * shadow roots (DevTools DOM with pierce), so a test can click it as a player would.
 */
export const pierceBox = async (context: BrowserContext, page: Page, selector: string): Promise<{ x: number; y: number; w: number; h: number } | null> => {
  const cdp = await context.newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const shadows: number[] = [];
    const walk = (n: { nodeId: number; children?: unknown[]; shadowRoots?: unknown[] }) => {
      for (const r of (n.shadowRoots ?? []) as (typeof n)[]) shadows.push(r.nodeId);
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c as typeof n);
    };
    walk(root as never);
    for (const nodeId of shadows) {
      const found = await cdp.send("DOM.querySelector", { nodeId, selector });
      if (!found.nodeId) continue;
      const { model } = await cdp.send("DOM.getBoxModel", { nodeId: found.nodeId });
      const [x1, y1, , , x3, y3] = model.border;
      return { x: x1!, y: y1!, w: x3! - x1!, h: y3! - y1! };
    }
    return null;
  } finally {
    await cdp.detach();
  }
};

export const test = base.extend<ExtensionOptions & { context: BrowserContext; serviceWorker: Worker }>({
  extensionPath: ["", { option: true }],
  consentAnswered: [true, { option: true }],
  expectedLatencyMs: [0, { option: true }],
  backForwardCache: [false, { option: true }],
  timing: [false, { option: true }],
  filmed: [null, { option: true }],
  dpr: [1, { option: true }],
  context: async ({ extensionPath, backForwardCache, filmed, dpr }, use) => {
    const context = await launchExtension(extensionPath, "", { backForwardCache, filmed, dpr });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context, consentAnswered }, use) => {
    await use(await workerOf(context, consentAnswered));
  },
});

export { expect } from "@playwright/test";
