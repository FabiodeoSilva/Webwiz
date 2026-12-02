// Captured Wikipedia pages (tools/fixture-capture), served with their real
// stylesheets: the slice 1 skeleton and the restore gate on real markup.
import { manifest } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameStatus, htmlChildren, WITH_GAME, serialize, test, toggleGame } from "./fixtures";

for (const page of manifest().pages) {
  test(`${page.pageName} (${page.engine}): summon reads the identity, dismiss leaves the page byte-identical`, async ({ context, serviceWorker }) => {
    const url = articleUrl(page.pageName, page.engine);
    const tab = await context.newPage();
    await tab.goto(url);
    // Wikipedia's own stylesheets applied: Vector's layout is there.
    expect(await tab.evaluate(() => [...document.styleSheets].reduce((n, s) => n + s.cssRules.length, 0))).toBeGreaterThan(500);
    const before = await serialize(tab);

    await toggleGame(serviceWorker, url);
    const status = await gameStatus(serviceWorker, url);
    expect(status?.page).toEqual({ lang: "en", pageId: page.pageId, rev: page.rev });
    expect(status?.wizard.y).toBeGreaterThan(0); // stood on a real paragraph, not the empty first <p>
    expect(await htmlChildren(tab)).toBe(WITH_GAME);

    await tab.keyboard.press("Escape");
    expect(await htmlChildren(tab)).toBe(2);
    expect(await serialize(tab)).toBe(before);
  });
}
