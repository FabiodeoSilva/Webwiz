// CI gate "restore" (extension doc, Sections 11 and 11.1): after a session and a
// dismiss, the fixture's DOM is byte-identical to before the summon.
import { articleUrl, expect, gameStatus, htmlChildren, serialize, test, toggleGame } from "./fixtures";

for (const how of ["Escape", "toolbar"] as const) {
  test(`summon, play, dismiss with ${how}: the page is byte-identical`, async ({ context, serviceWorker }) => {
    const url = articleUrl("Clockwork_kettle");
    const page = await context.newPage();
    await page.goto(url);
    const before = await serialize(page);

    await toggleGame(serviceWorker, url);
    expect(await htmlChildren(page)).toBe(3); // the session really happened
    await page.mouse.wheel(0, 600); // play: scroll the page with the layer up
    await page.setViewportSize({ width: 900, height: 700 }); // and resize it
    await page.waitForTimeout(200);

    if (how === "Escape") await page.keyboard.press("Escape");
    else await toggleGame(serviceWorker, url);

    expect(await gameStatus(serviceWorker, url)).toBeNull();
    expect(await serialize(page)).toBe(before);
  });
}
