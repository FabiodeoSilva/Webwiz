// Non-transactional keyboard ownership checks run in the ordinary e2e lane
// and in the full nightly latency build. Only the modal bag test needs the PR
// latency core, and stays in controls.spec.ts.
import type { Page, Worker } from "@playwright/test";
import type { CommandLogEntry } from "@webwiz/protocol";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;
const start = async (page: Page, sw: Worker) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};

// The actual fixed-step command log (not movement pixels that can be influenced
// by braking, the camera or physics). Available only in e2e builds.
const commands = async (sw: Worker) => (await gameCall<CommandLogEntry[]>(sw, TOASTER, "commandLog")).map(e => e.c);
const nextSteps = async (sw: Worker) => {
  const before = (await status(sw)).steps;
  await expect.poll(async () => (await status(sw)).steps).toBeGreaterThan(before + 3);
};

test("page-owned keys keep both event halves and native text entry in an open shadow editor", async ({ context, serviceWorker: sw }) => {
  const page = await context.newPage();
  await start(page, sw);
  const hostSelector = "#input-race-editor";
  await page.evaluate((id) => {
    const host = document.createElement("div");
    host.id = id.slice(1);
    const root = host.attachShadow({ mode: "open" });
    const input = document.createElement("input");
    root.append(input);
    document.body.append(host);
    const seen: string[] = [];
    (window as unknown as { inputRaceSeen: string[] }).inputRaceSeen = seen;
    for (const kind of ["keydown", "keyup"]) input.addEventListener(kind, event => {
      const key = event as KeyboardEvent;
      seen.push(`${kind}:${key.code}:${key.defaultPrevented}`);
    });
  }, hostSelector);
  await page.locator(hostSelector).locator("input").focus();
  const before = await status(sw);
  const log = await commands(sw);
  await page.keyboard.type("dexik ");
  await page.keyboard.press("Escape");
  expect(await page.locator(hostSelector).locator("input").inputValue()).toBe("dexik ");
  const seen = await page.evaluate(() => (window as unknown as { inputRaceSeen: string[] }).inputRaceSeen);
  for (const code of ["KeyD", "KeyE", "KeyX", "KeyI", "KeyK", "Space", "Escape"]) {
    expect(seen).toContain(`keydown:${code}:false`);
    expect(seen).toContain(`keyup:${code}:false`);
  }
  await nextSteps(sw);
  expect(await commands(sw)).toEqual(log);
  expect(await status(sw)).toMatchObject({ keysTaken: before.keysTaken, keysCard: false, menu: null, bag: { state: "closed" } });
});

test("focus loss or a browser modifier releases delivered motion; repeats cannot reacquire it", async ({ context, serviceWorker: sw }) => {
  const page = await context.newPage();
  await start(page, sw);
  const base = (await commands(sw)).length;
  await page.keyboard.down("KeyD");
  await expect.poll(async () => (await commands(sw)).slice(base)).toEqual([{ t: "move", x: 1 }]);
  await page.locator("#searchInput").focus(); // the physical D key is still down
  await expect.poll(async () => (await commands(sw)).slice(base)).toEqual([{ t: "move", x: 1 }, { t: "move", x: 0 }]);
  await page.locator("#searchInput").blur();
  await page.keyboard.down("KeyD"); // repeat: Playwright still has D down
  await page.keyboard.up("KeyD");
  await nextSteps(sw);
  expect((await commands(sw)).slice(base)).toEqual([{ t: "move", x: 1 }, { t: "move", x: 0 }]);
  await page.keyboard.press("KeyD");
  const pair = [{ t: "move", x: 1 }, { t: "move", x: 0 }];
  await expect.poll(async () => (await commands(sw)).slice(base)).toEqual([...pair, ...pair]);

  await page.keyboard.down("KeyD");
  await expect.poll(async () => (await commands(sw)).slice(base)).toEqual([...pair, ...pair, pair[0]]);
  await page.keyboard.down("Control"); // transfer ownership while D is still physically down
  await expect.poll(async () => (await commands(sw)).slice(base)).toEqual([...pair, ...pair, ...pair]);
  await page.keyboard.up("Control");
  await page.keyboard.down("KeyD");
  await page.keyboard.up("KeyD");
  await nextSteps(sw);
  expect((await commands(sw)).slice(base)).toEqual([...pair, ...pair, ...pair]);
});

test("focused native page button receives Space and its default activation instead of a jump", async ({ context, serviceWorker: sw }) => {
  const page = await context.newPage();
  await start(page, sw);
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.id = "input-race-button";
    button.textContent = "Page button";
    button.dataset.clicks = "0";
    button.addEventListener("click", () => { button.dataset.clicks = String(Number(button.dataset.clicks) + 1); });
    document.body.append(button);
    button.focus({ preventScroll: true });
  });
  const log = await commands(sw);
  await page.keyboard.press("Space");
  await expect(page.locator("#input-race-button")).toHaveAttribute("data-clicks", "1");
  await nextSteps(sw);
  expect(await commands(sw)).toEqual(log);
});

test("page-dispatched synthetic keys cannot move Jay, open dialogs, grab or invoke page actions", async ({ context, serviceWorker: sw }) => {
  const page = await context.newPage();
  await start(page, sw);
  const before = await status(sw);
  const log = await commands(sw);
  const prevented = await page.evaluate(() => {
    const out: boolean[] = [];
    const keys = [["KeyD", "d"], ["Space", " "], ["KeyE", "e"], ["KeyX", "x"], ["KeyR", "r"], ["KeyF", "f"], ["KeyV", "v"], ["KeyI", "i"], ["KeyK", "k"], ["Escape", "Escape"]];
    for (const [code, key] of keys) for (const kind of ["keydown", "keyup"]) {
      const event = new KeyboardEvent(kind, { code, key, bubbles: true, cancelable: true, composed: true });
      document.body.dispatchEvent(event);
      out.push(event.defaultPrevented);
    }
    return out;
  });
  expect(prevented.every(v => !v)).toBe(true);
  await nextSteps(sw);
  expect(await commands(sw)).toEqual(log);
  const after = await status(sw);
  expect(after).toMatchObject({ keysTaken: before.keysTaken, menu: null, keysCard: false, bag: { state: "closed" } });
  expect(after.props.grabs).toEqual(before.props.grabs);
  expect(after.links).toEqual(before.links);
  expect(page.url()).toBe(TOASTER);
});
