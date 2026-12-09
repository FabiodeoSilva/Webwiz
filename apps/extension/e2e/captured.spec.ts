// Captured Wikipedia pages (tools/fixture-capture), served with their real
// stylesheets: the slice 1 skeleton and the restore gate on real markup.
import { manifest } from "@webwiz/test-fixtures";
import { articleUrl, expect, gameStatus, htmlChildren, WITH_GAME, pressMenu, serialize, test, toggleGame } from "./fixtures";

const SKIN_CLASS = { "vector-2022": "skin-vector-2022", vector: "skin-vector-legacy", minerva: "skin-minerva" } as const;

// Every capture: the default skin (Vector 2022), and S11's other skins (legacy
// Vector, the mobile site) of the same revisions.
for (const page of [...manifest().pages, ...(manifest().skins ?? [])]) {
  const skin = page.skin ?? "vector-2022";
  test(`${page.pageName} (${page.engine}, ${skin}): summon reads the identity, dismiss leaves the page byte-identical`, async ({ context, serviceWorker }) => {
    const url = articleUrl(page.pageName, page.engine, skin);
    const tab = await context.newPage();
    await tab.goto(url);
    // The capture asked for, in its own skin, with Wikipedia's own stylesheets applied.
    expect(await tab.evaluate((c) => document.documentElement.classList.contains(c) || document.body.classList.contains(c), SKIN_CLASS[skin])).toBe(true);
    // Every stylesheet the capture links is served and has rules (legacy Vector has far
    // fewer than Vector 2022, so a total says less than this does).
    const linked = await tab.evaluate(() => [...document.styleSheets].filter((s) => s.href !== null).map((s) => s.cssRules.length));
    expect(linked).toHaveLength(page.stylesheets.length);
    expect(linked.every((n) => n > 50)).toBe(true);
    const before = await serialize(tab);

    await toggleGame(serviceWorker, url);
    const status = await gameStatus(serviceWorker, url);
    expect(status?.page).toEqual({ lang: "en", pageId: page.pageId, rev: page.rev });
    expect(status?.wizard.y).toBeGreaterThan(0); // stood on a real paragraph, not the empty first <p>
    expect(await htmlChildren(tab)).toBe(WITH_GAME);

    await pressMenu(tab, "dismiss");
    expect(await htmlChildren(tab)).toBe(2);
    expect(await serialize(tab)).toBe(before);
  });
}
