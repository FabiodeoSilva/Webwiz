// CI gate "restore" (extension doc, Sections 11 and 11.1): after a session and a
// dismiss, the fixture's DOM is byte-identical to before the summon, no highlight of
// ours is left and the page's computed looks are back (ADR-023).
import { articleUrl, expect, gameStatus, htmlChildren, pageLooks, WITH_GAME, serialize, test, toggleGame } from "./fixtures";

for (const how of ["Escape", "toolbar"] as const) {
  test(`summon, play, dismiss with ${how}: the page is byte-identical`, async ({ context, serviceWorker }) => {
    const url = articleUrl("Clockwork_kettle");
    const page = await context.newPage();
    await page.goto(url);
    const before = await serialize(page);
    const looks = await pageLooks(page);

    await toggleGame(serviceWorker, url);
    expect(await htmlChildren(page)).toBe(WITH_GAME); // the session really happened
    await page.keyboard.down("ArrowRight"); // play: run, jump, crouch
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(300);
    await page.keyboard.up("ArrowRight");
    await page.mouse.wheel(0, 600); // scroll the page with the layer up
    await page.setViewportSize({ width: 900, height: 700 }); // and resize it
    await page.waitForTimeout(200);

    if (how === "Escape") await page.keyboard.press("Escape");
    else await toggleGame(serviceWorker, url);

    expect(await gameStatus(serviceWorker, url)).toBeNull();
    expect(await serialize(page)).toBe(before);
    expect(await pageLooks(page)).toBe(looks);
  });
}
