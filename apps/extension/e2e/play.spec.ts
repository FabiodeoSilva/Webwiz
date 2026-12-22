// Slice 2, 2c: the game loop on a captured page (extension doc, Sections 5.6,
// 5.10 and 5.11): keys move the wizard on the scanned platforms, bound keys don't
// scroll the page, typing still works, and the camera follows the wizard about 40%
// from the top (S1 round 1, ruling 2) until the player scrolls.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, JAY_DRAWN_PX, pressMenu, test, toggleGame, WIZARD } from "./fixtures";

const TOASTER = articleUrl("Toaster");

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** Summons on Toaster and waits until the wizard stands on a platform. */
const playing = async (page: Page, sw: Worker, viewport = { width: 1280, height: 800 }, before?: (page: Page) => Promise<unknown>) => {
  await page.setViewportSize(viewport);
  await page.goto(TOASTER);
  await before?.(page);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  await page.waitForTimeout(1200); // let the camera settle
};

/** Where the camera holds the wizard: its centre about 40% from the top of the screen, within the page. */
const followedAt = async (page: Page, sw: Worker) => {
  const { wizard } = await status(sw);
  return page.evaluate(([cy]) => Math.min(Math.max(0, Math.round(cy! - innerHeight * 0.4)), document.documentElement.scrollHeight - innerHeight), [wizard.y + WIZARD.h - JAY_DRAWN_PX / 2]);
};

const hold = async (page: Page, key: string, ms: number) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
};

const pageScrollY = (page: Page) => page.evaluate(() => window.scrollY);

test("arrow keys run the wizard along the text; the keys never scroll the page, the camera does", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  // On the first paragraph's first line with room to run: the spawn can be beside a box, and a line
  // can sit closer under one than his feet are tall, so the first line whose feet clear the box above.
  const line = await page.evaluate((feet) => {
    const p = [...document.querySelectorAll(".mw-parser-output > p")].find((el) => el.textContent!.trim() !== "")!;
    const left = p.getBoundingClientRect().left;
    let floor = -Infinity; // the lowest box above the run (his start to 200 px right of it)
    for (let el = p.previousElementSibling; el; el = el.previousElementSibling) {
      const b = el.getBoundingClientRect();
      if (b.height > 0 && b.left < left + 200 && b.right > left) floor = Math.max(floor, b.bottom);
    }
    const r = document.createRange();
    r.selectNodeContents(p);
    const first = [...r.getClientRects()].find((b) => b.width > 0 && b.top - feet > floor)!;
    return { x: first.left + 20 + scrollX, top: first.top + scrollY };
  }, WIZARD.h + 4);
  expect(await gameCall(serviceWorker, TOASTER, "placeWizard", { x: line.x, y: line.top - WIZARD.h - 4 })).toBe(true);
  await expect.poll(async () => (await status(serviceWorker)).wizard.onGround).toBe(true);
  const start = (await status(serviceWorker)).wizard;
  const x0 = await page.evaluate(() => window.scrollX);

  await hold(page, "ArrowRight", 400);
  const right = (await status(serviceWorker)).wizard;
  expect(right.x - start.x).toBeGreaterThan(40);
  await hold(page, "KeyA", 500); // braking from a full run, then back
  expect((await status(serviceWorker)).wizard.x).toBeLessThan(right.x - 30);
  expect(await page.evaluate(() => window.scrollX)).toBe(x0);
  // Vertically the page is where the camera holds the wizard, whatever the keys would have done.
  await expect.poll(async () => Math.abs((await pageScrollY(page)) - (await followedAt(page, serviceWorker)))).toBeLessThanOrEqual(2);
});

test("Space jumps: the wizard rises and lands again, and the camera brings the page back", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const y0 = await pageScrollY(page);
  const ground = (await status(serviceWorker)).wizard.y;

  await page.keyboard.down("Space");
  await page.waitForTimeout(150);
  expect((await status(serviceWorker)).wizard.y).toBeLessThan(ground - 20);
  await page.keyboard.up("Space");
  await expect.poll(async () => (await status(serviceWorker)).wizard.ground).toBe("platform");
  if ((await status(serviceWorker)).wizard.y === ground) await expect.poll(() => pageScrollY(page)).toBe(y0);
});

test("keys typed in the search box stay there", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const x = (await status(serviceWorker)).wizard.x;
  await page.locator("#searchInput").focus();
  await page.keyboard.type("dad ws");
  expect(await page.locator("#searchInput").inputValue()).toBe("dad ws");
  expect((await status(serviceWorker)).wizard.x).toBe(x);
});

test("Tab is the page's while playing: focus moves on the page and the game doesn't take the key; T cycles targets", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const before = await status(serviceWorker);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null)).toBe(true);
  expect((await status(serviceWorker)).keysTaken).toBe(before.keysTaken);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("KeyT");
  await expect.poll(async () => (await status(serviceWorker)).keysTaken).toBe(before.keysTaken + 1);
});

test("trusted browser shortcuts with Ctrl, Alt or Meta leave both key events to the page", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const before = (await status(serviceWorker)).keysTaken;
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { shortcutSeen: string[] }).shortcutSeen = seen;
    for (const kind of ["keydown", "keyup"]) document.addEventListener(kind, event => {
      const key = event as KeyboardEvent;
      if (["KeyX", "KeyQ", "KeyC"].includes(key.code)) seen.push(`${kind}:${key.code}:${key.defaultPrevented}`);
    });
  });
  // Real CDP keyboard events, not untrusted JS events that prove only the trust guard.
  await page.keyboard.press("Control+KeyX");
  await page.keyboard.press("Alt+KeyQ");
  await page.keyboard.press("Meta+KeyC");
  expect(await page.evaluate(() => (window as unknown as { shortcutSeen: string[] }).shortcutSeen)).toEqual([
    "keydown:KeyX:false", "keyup:KeyX:false",
    "keydown:KeyQ:false", "keyup:KeyQ:false",
    "keydown:KeyC:false", "keyup:KeyC:false",
  ]);
  expect((await status(serviceWorker)).keysTaken).toBe(before);
});

test("the camera follows the wizard 40% from the top, lets the player scroll away, and recentres on H or from the pause menu", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  // A short window, scrolled so the wizard's first paragraph sits near the bottom edge.
  await playing(page, serviceWorker, { width: 1280, height: 400 }, (p) =>
    p.evaluate(() => {
      const first = [...document.querySelectorAll(".mw-parser-output p")].find((el) => el.textContent!.trim() !== "")!;
      scrollTo(0, first.getBoundingClientRect().top + window.scrollY - 380);
    }),
  );
  const followed = async () => Math.abs((await pageScrollY(page)) - (await followedAt(page, serviceWorker))) <= 2;
  await expect.poll(followed).toBe(true); // brought to 40% from the top
  expect((await status(serviceWorker)).camera).toBe("attached");

  await page.mouse.move(640, 200);
  await page.mouse.wheel(0, 3000);
  await expect.poll(async () => (await status(serviceWorker)).camera).toBe("detached");
  const away = await pageScrollY(page);
  await page.waitForTimeout(800);
  expect(await pageScrollY(page)).toBe(away); // no fight over the scroll position

  await page.keyboard.press("KeyH");
  await expect.poll(followed).toBe(true);
  expect((await status(serviceWorker)).camera).toBe("attached");

  // The pause menu's "Bring the camera back" (ADR-025) does the same, and plays on.
  await page.mouse.wheel(0, 3000);
  await expect.poll(async () => (await status(serviceWorker)).camera).toBe("detached");
  await pressMenu(page, "recenter");
  await expect.poll(followed).toBe(true);
  expect(await status(serviceWorker)).toMatchObject({ camera: "attached", paused: false, menu: null });
});

test("K opens and closes the keys card while playing, without pausing (ADR-025)", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  expect(await status(serviceWorker)).toMatchObject({ keysCard: false, paused: false });
  const steps = (await status(serviceWorker)).steps;
  await page.keyboard.press("KeyK");
  await expect.poll(async () => (await status(serviceWorker)).keysCard).toBe(true);
  expect(await status(serviceWorker)).toMatchObject({ paused: false, menu: null });
  await expect.poll(async () => (await status(serviceWorker)).steps).toBeGreaterThan(steps); // the game plays on
  // The wizard still runs with the card open.
  const x = (await status(serviceWorker)).wizard.x;
  await hold(page, "ArrowRight", 400);
  expect((await status(serviceWorker)).wizard.x).toBeGreaterThan(x);
  await page.keyboard.press("KeyK");
  await expect.poll(async () => (await status(serviceWorker)).keysCard).toBe(false);
});

test("after a resize reflows the text, the wizard stands on the same paragraph again", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const firstTop = () =>
    page.evaluate(() => {
      const first = [...document.querySelectorAll(".mw-parser-output p")].find((el) => el.textContent!.trim() !== "")!;
      return first.getBoundingClientRect().top + window.scrollY;
    });
  const before = await firstTop();
  await page.setViewportSize({ width: 760, height: 800 }); // narrower: the infobox moves, the paragraph moves down
  const after = await firstTop();
  expect(Math.abs(after - before)).toBeGreaterThan(20); // the layout really changed
  await expect.poll(async () => {
    const { wizard } = await status(serviceWorker);
    return wizard.ground === "platform" && Math.abs(wizard.y + 44 - after) < 10;
  }).toBe(true);
});

test("a page script changing the article doesn't trip the game: it re-reads the text and lands again", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const blocks = async () => new Set((await gameCall<{ platforms: { blockId: number }[] }>(serviceWorker, TOASTER, "level")).platforms.map((p) => p.blockId)).size;
  // The first scan is complete: after play starts, the rest of the page is scanned at
  // the play budget, which takes seconds on a slow machine.
  await expect.poll(async () => (await status(serviceWorker)).growing, { timeout: 20_000 }).toBe(false);
  const before = await blocks();
  await page.evaluate(() => {
    // What a gadget or translation tool might do: rewrite text the scan has read, and add a paragraph.
    const first = [...document.querySelectorAll(".mw-parser-output p")].find((el) => el.textContent!.trim() !== "")!;
    const walker = document.createTreeWalker(document.querySelector("#mw-content-text .mw-parser-output")!, NodeFilter.SHOW_TEXT);
    let longest: Node | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!longest || n.textContent!.length > longest.textContent!.length) longest = n;
    const old = longest!.textContent!;
    longest!.textContent = old.slice(0, Math.floor(old.length * 0.6)); // still wraps, but offsets read before now overrun it
    const p = document.createElement("p");
    p.textContent = "A new paragraph inserted by a page script, long enough to wrap onto a second line of text in the article.";
    first.before(p);
  });
  // The text is read again, not just re-measured: the new paragraph is a block of its own.
  await expect.poll(blocks).toBe(before + 1);
  await hold(page, "ArrowRight", 200); // the loop still runs
  const s = await status(serviceWorker);
  expect(s).not.toBeNull();
  expect(s.playing).toBe(true);
  await expect.poll(async () => (await status(serviceWorker)).wizard.ground).toBe("platform");
});

test("only an image without a fixed size restarts the scan when it loads", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const complete = async () => {
    const { scan } = await status(serviceWorker);
    return scan.total > 0 && scan.scanned === scan.total;
  };
  await expect.poll(complete, { timeout: 20_000 }).toBe(true); // the whole page: seconds at the play budget
  const restarted = async () => {
    for (let i = 0; i < 12; i++) {
      if (!(await complete())) return true;
      await page.waitForTimeout(50);
    }
    return false;
  };
  const fire = (sized: boolean) =>
    page.evaluate((withSize) => {
      const img = [...document.querySelectorAll("#mw-content-text img")].find((i) => i.hasAttribute("width") === withSize);
      const target = img ?? Object.assign(document.createElement("img"), {});
      if (!img) document.querySelector("#mw-content-text p")!.append(target); // a page without one: add an unsized image
      target.dispatchEvent(new Event("load"));
    }, sized);
  await fire(true);
  expect(await restarted()).toBe(false); // width and height in the markup: the layout can't have changed
  await expect.poll(complete, { timeout: 20_000 }).toBe(true); // the whole page: seconds at the play budget
  await fire(false);
  expect(await restarted()).toBe(true);
});
