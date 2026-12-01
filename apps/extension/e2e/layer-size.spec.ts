// The document layer must never change the page's scroll area (CLAUDE.md rule 1):
// when the page gets narrower or shorter while playing, it has to shrink with it.
import { articleUrl, expect, test, toggleGame } from "./fixtures";

const scrollSize = (page: import("@playwright/test").Page) =>
  page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));

test("narrowing the window leaves no horizontal scroll behind", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto(url);
  await toggleGame(serviceWorker, url);

  await page.setViewportSize({ width: 700, height: 400 });
  await page.waitForTimeout(300);
  const playing = await scrollSize(page);
  await toggleGame(serviceWorker, url); // dismiss
  expect(playing).toEqual(await scrollSize(page));
});

test("content collapsing while playing leaves no blank space behind", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.setViewportSize({ width: 1000, height: 300 });
  await page.goto(url);
  await toggleGame(serviceWorker, url);

  // What Wikipedia's own scripts do when a reader collapses a section.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>(".mw-parser-output > table, .mw-parser-output > ul, figure")) el.style.display = "none";
  });
  await page.waitForTimeout(300);
  const playing = await scrollSize(page);
  await toggleGame(serviceWorker, url); // dismiss
  expect(playing).toEqual(await scrollSize(page));
});
