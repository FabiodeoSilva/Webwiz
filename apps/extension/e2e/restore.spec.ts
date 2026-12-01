// CI gate "restore" (extension doc, Sections 11 and 11.1): after a session and a
// dismiss, the fixture's DOM is byte-identical to before the summon.
import { articleUrl, expect, serialize, test, toggleGame } from "./fixtures";

test("summon then dismiss leaves the page byte-identical", async ({ context, serviceWorker }) => {
  const url = articleUrl("Clockwork_kettle");
  const page = await context.newPage();
  await page.goto(url);
  const before = await serialize(page);

  await toggleGame(serviceWorker, url); // summon
  await page.waitForTimeout(300);
  await toggleGame(serviceWorker, url); // dismiss
  await page.waitForTimeout(300);

  expect(await serialize(page)).toBe(before);
});
