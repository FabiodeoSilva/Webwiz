// The pause menu (M1 PR F; extension doc, Section 2.3; ADR-021, decision 6): Esc
// stops the loop, frees input and opens the menu; Esc or Resume plays on. Every
// step here uses the keyboard only.
import { readFileSync } from "node:fs";
import { DEFAULT_BINDINGS } from "@webwiz/content";
import { controlsList, shortcutLine } from "../lib/controls";
import { MENU, articleUrl, expect, gameStatus, pierceTexts, pressMenu, serialize, test, toggleGame } from "./fixtures";

const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<
  string,
  { message: string }
>;
const t = (key: string, sub?: string) => {
  const m = MESSAGES[key]!.message;
  return sub === undefined ? m : m.replace(/\$[A-Z_]+\$/, sub);
};
const KETTLE = articleUrl("Clockwork_kettle");

test("Esc pauses: the loop stops and keys are the page's; Esc resumes", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.goto(KETTLE);
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  // The keys the page sees, and whether something prevented their default.
  await page.evaluate(() => {
    (window as unknown as { seen: [string, boolean][] }).seen = [];
    addEventListener("keydown", (e) => (window as unknown as { seen: [string, boolean][] }).seen.push([e.code, e.defaultPrevented]));
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: [string, boolean][] }).seen.splice(0));

  await page.keyboard.press("ArrowRight");
  expect(await seen()).toEqual([]); // the game's key: it never reaches the page

  await page.keyboard.press("Escape");
  const paused = (await gameStatus(serviceWorker, KETTLE))!;
  expect(paused).toMatchObject({ paused: true, menu: "main" });
  await page.waitForTimeout(300);
  expect((await gameStatus(serviceWorker, KETTLE))!.steps).toBe(paused.steps); // no frames
  await page.keyboard.down("ArrowLeft");
  await page.keyboard.up("ArrowLeft");
  expect(await seen()).toEqual([["ArrowLeft", false]]); // the page's key now
  expect((await gameStatus(serviceWorker, KETTLE))!.keysTaken).toBe(paused.keysTaken);

  await page.keyboard.press("Escape");
  expect(await gameStatus(serviceWorker, KETTLE)).toMatchObject({ paused: false, menu: null });
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))!.steps).toBeGreaterThan(paused.steps);
  await toggleGame(serviceWorker, KETTLE);
});

test("the menu by keyboard: Controls shows the keys and the shortcut, Privacy the consent switches, Back, Resume", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.goto(KETTLE);
  const before = await serialize(page);
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  const texts = () => pierceTexts(context, page);
  const view = async () => (await gameStatus(serviceWorker, KETTLE))?.menu;

  await pressMenu(page, "controls");
  expect(await view()).toBe("controls");
  const rows = controlsList(DEFAULT_BINDINGS, t);
  for (const [action, keys] of rows) {
    expect(await texts()).toContain(action);
    expect(await texts()).toContain(keys);
  }
  // The shortcut the worker reads from chrome.commands (Chrome may have assigned none).
  const assigned = await serviceWorker.evaluate(
    async () => {
      const api = (globalThis as unknown as { chrome: { commands: { getAll(): Promise<{ name?: string; shortcut?: string }[]> } } }).chrome;
      return (await api.commands.getAll()).find((c) => c.name === "toggle-game")?.shortcut ?? "";
    },
  );
  await expect.poll(texts).toContain(shortcutLine(assigned, t));

  await page.keyboard.press("Enter"); // Back, the only button: focus is on it
  expect(await view()).toBe("main");
  await page.keyboard.press("Tab"); // focus came back to Controls; the next is Privacy
  await page.keyboard.press("Enter");
  expect(await view()).toBe("privacy");
  expect(await texts()).toContain(t("pausePrivacyIntro"));
  expect(await texts()).toContain(t("consentStats"));
  expect(await texts()).toContain(t("consentCrashes"));
  await page.keyboard.press("Enter"); // Back
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab"); // Privacy → Controls → Resume
  await page.keyboard.press("Enter");
  expect(await gameStatus(serviceWorker, KETTLE)).toMatchObject({ paused: false, menu: null });

  // Tab stays in the menu: a Tab per button from Resume comes back to it.
  await page.keyboard.press("Escape");
  for (let i = 0; i < MENU.length; i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  expect(await gameStatus(serviceWorker, KETTLE)).toMatchObject({ paused: false, menu: null });

  await pressMenu(page, "dismiss");
  expect(await gameStatus(serviceWorker, KETTLE)).toBeNull();
  expect(await serialize(page)).toBe(before);
});

test("showing the tab again doesn't resume a game paused from the menu", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.goto(KETTLE);
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  await page.keyboard.press("Escape");
  const steps = (await gameStatus(serviceWorker, KETTLE))!.steps;
  // Headless windows are never hidden, so the "tab shown again" event is fired directly.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(300);
  expect(await gameStatus(serviceWorker, KETTLE)).toMatchObject({ paused: true, menu: "main", steps });
  await toggleGame(serviceWorker, KETTLE);
});
