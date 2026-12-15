// Skeleton slice 1 (CLAUDE.md, F0 week 1): toolbar click → inject → read the page
// ID from the page → draw a placeholder wizard in the document layer → Esc
// dismisses → page byte-identical (that last step is restore.spec.ts).
import { articleUrl, expect, gameStatus, htmlChildren, WITH_GAME, injectGame, pressMenu, test, toggleGame } from "./fixtures";

test("a toolbar click summons the wizard, with the page's identity", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.goto(url);
  expect(await gameStatus(serviceWorker, url)).toBeNull();

  expect(await toggleGame(serviceWorker, url)).toBe("summoned");
  const status = await gameStatus(serviceWorker, url);
  expect(status?.page).toEqual({ lang: "en", pageId: 4212345, rev: 1190000001 });

  // The wizard appears above the first paragraph with text (live pages start with
  // an empty <p class="mw-empty-elt">) and lands on it once the scan is done.
  const para = await page.evaluate(() => {
    const first = [...document.querySelectorAll(".mw-parser-output p")].find((p) => p.textContent!.trim() !== "")!;
    const r = first.getBoundingClientRect();
    return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY) };
  });
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.wizard.ground).toBe("platform");
  const wizard = (await gameStatus(serviceWorker, url))!.wizard;
  expect(wizard.x).toBe(para.x);
  expect(Math.abs(wizard.y + 44 - para.y)).toBeLessThan(10); // feet on the paragraph's first line
});

test("the document layer is one closed, click-through host on <html>", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.goto(url);
  await toggleGame(serviceWorker, url);

  expect(await htmlChildren(page)).toBe(WITH_GAME);
  const host = await page.evaluate(() => {
    const el = document.documentElement.children[2] as HTMLElement; // after <head> and <body>
    const cs = getComputedStyle(el);
    return {
      id: el.id,
      shadowRoot: el.shadowRoot,
      pointerEvents: cs.pointerEvents,
      position: cs.position,
      zIndex: cs.zIndex,
      ariaHidden: el.getAttribute("aria-hidden"),
      coversDocument: el.offsetHeight === document.documentElement.scrollHeight,
    };
  });
  expect(host).toEqual({
    id: expect.stringMatching(/^ww-[0-9a-f]{12}$/),
    shadowRoot: null,
    pointerEvents: "none",
    position: "absolute",
    zIndex: "2147483647",
    ariaHidden: "true",
    coversDocument: true,
  });

  // The screen layer: pinned to the screen, closed, click-through too.
  const screen = await page.evaluate(() => {
    const el = document.documentElement.children[3] as HTMLElement;
    const cs = getComputedStyle(el);
    return { shadowRoot: el.shadowRoot, pointerEvents: cs.pointerEvents, position: cs.position, zIndex: cs.zIndex };
  });
  expect(screen).toEqual({ shadowRoot: null, pointerEvents: "none", position: "fixed", zIndex: "2147483647" });

  // Clicks still reach the page through both layers.
  const link = page.locator(".mw-parser-output p a").first();
  expect(await link.evaluate((a) => document.elementFromPoint(a.getBoundingClientRect().x + 2, a.getBoundingClientRect().y + 2) === a)).toBe(true);
});

test("Escape pauses, but not while typing in the search box; Dismiss in the menu ends the game", async ({ context, serviceWorker }) => {
  const url = articleUrl("Steam_whistle");
  const page = await context.newPage();
  await page.goto(url);
  await toggleGame(serviceWorker, url);

  await page.locator("#searchInput").focus();
  await page.keyboard.press("Escape");
  expect(await gameStatus(serviceWorker, url)).toMatchObject({ paused: false, menu: null });

  await page.locator("#searchInput").blur();
  await pressMenu(page, "dismiss");
  expect(await gameStatus(serviceWorker, url)).toBeNull();
  expect(await htmlChildren(page)).toBe(2);
});

test("a second toolbar click dismisses", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.goto(url);
  expect(await toggleGame(serviceWorker, url)).toBe("summoned");
  expect(await toggleGame(serviceWorker, url)).toBe("dismissed");
  expect(await htmlChildren(page)).toBe(2);
});

test("injecting game.js twice keeps one game", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.goto(url);
  // The summon injects it into the document it pins (H1b); a second injection finds the game and stops.
  expect(await toggleGame(serviceWorker, url)).toBe("summoned");
  await injectGame(serviceWorker, url);
  expect(await htmlChildren(page)).toBe(WITH_GAME);
  expect(await toggleGame(serviceWorker, url)).toBe("dismissed");
  expect(await htmlChildren(page)).toBe(2);
});

// Special pages play with no page identity (ADR-024, amendment 1; closed ones in special.spec),
// and dismissing leaves them untouched like any page.
test("a special page plays with no page identity and is left untouched", async ({ context, serviceWorker }) => {
  const url = articleUrl("Special:Random");
  const page = await context.newPage();
  await page.goto(url);
  expect(await toggleGame(serviceWorker, url)).toBe("summoned");
  expect((await gameStatus(serviceWorker, url))?.page).toBeNull();
  expect(await toggleGame(serviceWorker, url)).toBe("dismissed");
  expect(await htmlChildren(page)).toBe(2);
});
