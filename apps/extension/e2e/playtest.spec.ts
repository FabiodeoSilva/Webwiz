// The S1 playtest build (spike S1): the tuning panel opens on the backquote key and
// changes movement live, keyboard included, without the game taking its keys; the
// level inspector toggles on backslash.
import { DEFAULT_JAY_MATTER, JAY_MATTER_RANGES, TUNING_FIELDS } from "@webwiz/content";
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");

/** A glove press held still until it flags (a quick click flags nothing: owner, 2026-12-27). */
const holdAt = async (page: import("@playwright/test").Page, x: number, y: number) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
};

test("the tuning panel switches the preset live, and the game leaves its keys alone", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  // Settled: the scan done and the wizard at rest. Until then a rescan (a late font or
  // image, or a new preset's level) can re-anchor the wizard, which moved it 39 px on CI.
  const settle = async () => {
    let lastX: number | null = null;
    await expect
      .poll(
        async () => {
          const s = await gameStatus(serviceWorker, TOASTER);
          const x = s?.wizard.x ?? null;
          const settled = s !== null && s.wizard.ground === "platform" && !s.growing && s.scan.total > 0 && s.scan.scanned === s.scan.total && x === lastX;
          lastX = x;
          return settled;
        },
        { timeout: 15_000, intervals: [300] },
      )
      .toBe(true);
    return (await gameStatus(serviceWorker, TOASTER))!;
  };
  const before = await settle();
  expect(before.tuning.density).toBe("A"); // the default (S1 round 1)

  // Each arrow goes to the panel and never to the game: the game counts the key presses
  // it takes (the wizard's position can't tell: a new preset's level re-anchors it).
  await page.keyboard.press("Backquote"); // open the panel: focus goes to the checked preset, A
  await page.keyboard.press("ArrowDown"); // the next preset, B (to the game: crouch)
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.tuning.density).toBe("B");
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.scan.density).toBe("B");
  expect((await gameStatus(serviceWorker, TOASTER))!.keysTaken).toBe(before.keysTaken);

  await page.keyboard.press("Tab"); // the first slider: run speed
  await page.keyboard.press("ArrowRight"); // (to the game: run right)
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.tuning.runSpeed).toBe(before.tuning.runSpeed + 10);
  expect((await gameStatus(serviceWorker, TOASTER))!.keysTaken).toBe(before.keysTaken);

  // ADR-029's six follow the movement sliders (playtest α): his mass first.
  expect(before.matter).toEqual(DEFAULT_JAY_MATTER);
  for (let i = 1; i < TUNING_FIELDS.length; i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Tab"); // his mass
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.matter.jayMassKg).toBe(DEFAULT_JAY_MATTER.jayMassKg + JAY_MATTER_RANGES.jayMassKg.step);
  expect((await gameStatus(serviceWorker, TOASTER))!.keysTaken).toBe(before.keysTaken);

  await page.keyboard.press("Backquote"); // close the panel
  await page.keyboard.press("ArrowRight"); // now the game's: the count does move
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.keysTaken).toBe(before.keysTaken + 1);
  await page.keyboard.press("Backslash"); // the level inspector
  await page.waitForTimeout(700);
  await page.screenshot({ path: "test-results/playtest-tools.png" });
  expect(await gameStatus(serviceWorker, TOASTER)).not.toBeNull();
});

test("the private physics lab: one walk of sections, checks on the sky, the glass pocket and the settings sheet", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = new URL(serviceWorker.url()).host;
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: import("../lib/game-instance").GameInstance }).__webwizGame?.status() ?? null);
  await page.goto(`chrome-extension://${id}/options.html`);
  await expect.poll(async () => {
    const s = await status();
    return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total;
  }, { timeout: 15_000 }).toBe(true);
  expect((await status())!.page).toBeNull();
  expect((await status())!.ghost.recording).toBeNull();
  // Closed shadow roots are deliberately opaque to the page; CDP can inspect
  // them to ensure the shipped Jay canvas, not his fallback box, was mounted.
  const cdp = await context.newCDPSession(page);
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  type Node = { nodeName: string; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] };
  const hasJay = (n: Node): boolean => (n.nodeName === "CANVAS" && (n.attributes ?? []).includes("jay")) ||
    [...(n.children ?? []), ...(n.shadowRoots ?? [])].some(hasJay);
  expect(hasJay(root)).toBe(true);
  await cdp.detach();
  // He starts on the sand (owner, 2026-12-27), at the first section's mark: no sign to stand on.
  await expect(page.locator("p", { hasText: /^START$/ })).toHaveCount(0);
  const sand = await page.evaluate(() => { const r = document.getElementById("lab-start")!.getBoundingClientRect(); return { x: r.left + scrollX, y: r.bottom + scrollY }; });
  await expect.poll(async () => { const w = (await status())!.wizard; return w.onGround && Math.abs(w.y + 44 - sand.y) < 3 && Math.abs(w.x - sand.x) < 3; }).toBe(true); // 44: his box (WIZARD_SIZE.h)
  // Decor has no bodies (ADR-031): no solid as tall as the night. One was (the sky's svg, scanned as
  // the page around the article), and inside it he could never stand up from a crouch (owner, 2026-12-27).
  const tallSolids = await page.evaluate(() => (globalThis as unknown as { __webwizGame: { level(): { solids: { h: number }[] } } }).__webwizGame.level().solids.filter((o) => o.h > 600).length);
  expect(tallSolids).toBe(0);
  const standing = (await status())!.wizard.y;
  await page.keyboard.down("c");
  await expect.poll(async () => (await status())!.wizard.y).toBeGreaterThan(standing + 10); // crouched: his top comes down
  await page.keyboard.up("c");
  await expect.poll(async () => (await status())!.wizard.y).toBe(standing); // and up again on open sand
  // One walk (owner, 2026-12-27): every section side by side, a faint beacon at each start rising
  // from below the sand, no walls; each section's checks written on its own sky.
  const sections = await page.locator("#rooms li").count();
  expect(sections).toBe(17);
  // Decor on the Back plane, with the sky (ADR-031): behind the page, so never a wall in his way.
  await expect(page.locator("#decor .beacon")).toHaveCount(sections);
  await expect(page.locator(".skylist")).toHaveCount(sections);
  await expect(page.locator("[data-specimen^=wall-]")).toHaveCount(0);
  const room = (await page.locator("#decor").boundingBox())!;
  const left = room.x + 240, floor = room.y + 640; // ROOM.x and ROOM.floor
  const beacon = (await page.locator(".beacon").nth(1).boundingBox())!;
  expect(beacon.x).toBeCloseTo(left + 1000, 0); // the second section starts a section's width on
  expect(beacon.y + beacon.height).toBeGreaterThan(floor + 24 + 100); // below the sand (ROOM.floorThickness)
  expect(beacon.y).toBeLessThan(floor - 400); // and up into the night
  await expect(page.locator(".skylist[data-section=moves] .sky-method")).toHaveText("Hold D across the open sand; the top speed is recorded.");
  // The checks quote what the settings in use say: at 1.75 m, a held jump of 720 px/s against 2,200 px/s²
  // rises 0.94 m smooth, 0.89 m as the game steps it (60 a second).
  await expect(page.locator(".skylist[data-section=moves] li").nth(2).locator(".t")).toHaveText("A held jump rises 0.89 m");
  expect(await page.locator("#hitboxes rect").count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".furniture-note[data-of=plinth]")).toHaveText(/^plinth · \d\.\d\d m$/);
  await expect(page.locator(".sky .constellation")).toHaveCount(sections);
  await expect(page.locator(".sky .glove-stand")).toHaveCount(1);
  await expect(page.locator(".moon")).toHaveCount(1);
  // Quiet (toward draft 1): the section list keeps only this section till the mouse goes to it.
  await expect(page.locator("html")).toHaveClass(/quiet/);
  const otherRoom = () => page.locator("#rooms li:not(.here)").first().evaluate((e) => Number(getComputedStyle(e).opacity));
  await page.mouse.move(700, 450);
  await expect.poll(otherRoom).toBeLessThan(0.3);
  await page.locator("#rooms").hover();
  await expect.poll(otherRoom).toBe(1);

  // The readings: a held jump is measured and written beside its check; it rises as his settings say.
  await page.mouse.move(700, 450);
  await page.keyboard.down("w");
  await page.waitForTimeout(700);
  await page.keyboard.up("w");
  const rise = page.locator(".skylist[data-section=moves] li").nth(2).locator(".r");
  // Beside it, what the lab suggests from it: within 5% of what the settings say.
  await expect(rise).toHaveText(/^rise \d\.\d\d m · suggests ✓ \(\d\.\d\d m of 0\.89 m, [+−±]\d%\)$/, { timeout: 5000 });
  expect(Math.abs(Number(/(\d\.\d\d)/.exec((await rise.textContent())!)![1]) - 0.89)).toBeLessThan(0.02);
  // Pass by a click on the sky: the check is struck through, the URL carries it, the sheet agrees.
  await page.locator(".skylist[data-section=moves] li").nth(2).locator(".j.pass").click();
  await expect(page.locator(".skylist[data-section=moves] li").nth(2)).toHaveClass(/done/);
  await expect.poll(() => new URL(page.url()).searchParams.get("results")).toBe("moves.3:y");
  await page.locator("#pocket-toggle").click();
  await expect(page.locator("#pocket")).toHaveAttribute("data-state", "open");
  await expect(page.locator("#sheet-title")).toHaveText("Moving");
  await expect(page.locator("#sheet-checks tr").nth(2).locator(".j.pass")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#sheet-readings")).toContainText(/rise\s*\d\.\d\d m/);
  await page.locator("#pocket-toggle").click();
  await expect(page.locator("#pocket")).toHaveAttribute("data-state", "collapsed");

  // The grid as a measure: hover reads metres along and up; Shift snaps to 20 cm; a drag is a tape.
  const read = page.locator("#measure-read b");
  await page.mouse.move(left + 500, floor - 120);
  // Jay is 1.75 m (owner, 2026-12-27): his 220 px drawing sets the scale, about 126 px a metre.
  await expect(read).toHaveText(/^\d\.\d\d m along · 0\.95 m up$/);
  await page.keyboard.down("Shift");
  await page.mouse.move(left + 503, floor - 118);
  await expect(read).toHaveText(/^\d\.\d0 m along · 1\.00 m up$/);
  await page.mouse.down();
  await page.mouse.move(left + 629, floor - 201, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  // Snapped both ends: 1.00 m along and 0.60 m up, so the tape reads 1.17 m.
  await expect(read).toHaveText("1.17 m");
  await expect(page.locator("#measure-read span")).toHaveText(/^→ 1\.00 m · ↑ 0\.60 m · \d+ px$/);
  await expect(page.locator("#measure .tape")).toHaveCount(1);
  await page.mouse.click(left + 629, floor - 201); // a click without a drag clears it
  await expect(page.locator("#measure .tape")).toHaveCount(0);

  // The settings sheet, out on its tray (owner, 2026-12-27): Jay's height is one of Jay's settings.
  await page.locator("#tab-settings").click();
  await expect(page.locator("#tray")).toBeVisible();
  const row = (id: string) => page.locator(`.set[data-setting=${id}]`);
  const plinth = page.locator(".furniture-note[data-of=plinth]");
  const plinthAt175 = await plinth.textContent();
  await row("height").locator("input").fill("2");
  await expect(row("height").locator(".val")).toHaveText("2.00 m");
  await expect(row("height").locator(".ship")).toHaveText("ships as 1.75 m");
  await expect(plinth).not.toHaveText(plinthAt175!);
  expect(new URL(page.url()).searchParams.get("set")).toBe("height:2.00");
  // ◆ proposes the value in use as the new default; nothing else changes now, the report carries it.
  await row("height").locator(".dflt").click();
  await expect(row("height").locator(".dflt")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".itab[data-tab=look]").click();
  await row("cue").locator("button[data-value=fireflies]").click();
  await row("cue").locator(".dflt").click();
  await row("cue").locator("button[data-value=liquid]").click(); // in use: back to what ships (the liquid, #303); the proposal stays
  await expect(row("cue").locator(".dflt")).toHaveAttribute("aria-pressed", "false");
  expect(new URL(page.url()).searchParams.get("defaults")).toBe("height:2.00,cue:fireflies");
  await row("boxes").locator("button[data-value=off]").click();
  await expect(page.locator("#hitboxes")).toBeHidden();
  await row("boxes").locator("button[data-value=on]").click();
  await expect(page.locator("#hitboxes")).toBeVisible();
  await page.locator(".itab[data-tab=lab]").click();
  await row("quiet").locator("button[data-value=off]").click();
  await expect(page.locator("html")).not.toHaveClass(/quiet/);
  await expect(page.locator("#set-count")).toHaveText("44 settings · 2 changed · 2 proposed");
  await page.locator("#report").dispatchEvent("click"); // the test sheet is in the pocket; the text is what matters
  const text = (await page.locator("#report").getAttribute("data-text"))!;
  // Every setting, with what ships beside a changed one.
  expect(text).toContain("Settings in use\n");
  expect(text).toContain("\n   Height: 2.00 m (ships 1.75 m)\n");
  expect(text).toMatch(/\n {3}Quiet bench: Off \(ships On\)\n/);
  // The stats: flags, then the sections' own counters (freed, frame rate, the most at once), then the meter since this page opened.
  expect(text).toMatch(/\nStats\n {3}0 flags\n {3}pieces freed \d+ · lowest fps \d+ · worst frame \d+\.\d ms\n {3}most at once: \d+ bodies · \d+ asleep · most live words \d+ of 60/);
  expect(text).toMatch(/\n {3}meter since this page opened: \d+ bodies/);
  expect(text).toContain("Proposed defaults\n   Height: 1.75 m → 2.00 m\n   Grab cue: Iridescent liquid → Fireflies"); // the shipped cue is the liquid (#303)
  // The verdict and its reading, side by side, both at the height in use (2 m: 110 px a metre).
  expect(text).toMatch(/✓ A held jump rises 1\.02 m — rise \d\.\d\d m · suggests [✓✗]/); // at 2.00 m: 1.07 m smooth, 1.02 m as stepped
  expect(text).toContain("· He walks at 2.00 m/s, and runs at 2.64 m/s once D is held for 0.40 s (not tried) — top speed –");
  // A movement value goes to the game at once, and the checks quote it.
  await page.locator(".itab[data-tab=jay]").click();
  await row("height").locator("input").fill("1.75");
  await expect(plinth).toHaveText(plinthAt175!);
  await row("runSpeed").locator("input").fill("400");
  await expect.poll(async () => (await status())?.tuning.runSpeed).toBe(400);
  await expect(page.locator(".skylist[data-section=moves] li").first().locator(".t")).toContainText("runs at 3.18 m/s");
  // The camera on the sheet (owner, 2026-12-27): Look's Camera group, with the shipped values notched.
  await page.locator(".itab[data-tab=look]").click();
  await expect(row("cam_followAt").locator(".vbox")).toHaveText("40%");
  await expect(row("cam_springOmega").locator(".vbox")).toHaveText("8.0/s");
  // One glass at a time: the pocket is folded to its lip while the tray is out.
  await expect(page.locator("#pocket")).toHaveAttribute("data-state", "collapsed");
  // The meter at the screen's foot: frames, the worst frame, and what can cost one.
  await expect(page.locator("#meter")).toContainText(/\d+ fps/);
  await expect(page.locator("#meter")).toContainText(/\d+\.\d ms worst frame/);
  await expect(page.locator("#meter")).toContainText(/\d+ bodies.*\d+ asleep.*\d+ moving.*\d+ live words.*\d+ drawn/);
  // No bugs or spiders in the lab, unless World's switch brings them.
  expect((await status())!.tuning.bugMax).toBe(0);
  expect((await status())!.tuning.spiderMax).toBe(0);
  await page.locator(".itab[data-tab=world]").click();
  await row("bugs").getByRole("radio", { name: "On" }).click();
  await expect.poll(async () => (await status())?.tuning.bugMax).toBeGreaterThan(0);
  await row("bugs").getByRole("radio", { name: "Off" }).click();
  await expect.poll(async () => (await status())?.tuning.bugMax).toBe(0);
  // What fell behind the page: seen through holes, or whole (World's Planes); the choice rides in the URL.
  await expect(row("seeBehind").getByRole("radio", { name: "Through holes" })).toHaveAttribute("aria-checked", "true");
  await row("seeBehind").getByRole("radio", { name: "Seen whole" }).click();
  await expect.poll(() => page.url()).toContain("seeBehind%3Awhole");
  await row("seeBehind").getByRole("radio", { name: "Through holes" }).click();
  await page.locator("#tray-close").click();
  await expect(page.locator("#tray")).toBeHidden();
  const before = (await status())!.wizard.x;
  await page.keyboard.down("d");
  await expect.poll(async () => (await status())?.wizard.x ?? before).toBeGreaterThan(before + 4);
  await page.keyboard.up("d");
  await expect(page.locator(".skylist[data-section=moves] li").first().locator(".r")).toHaveText(/^top speed \d\.\d\d m\/s( · suggests [✓✗] \(\d\.\d\d m\/s of \d\.\d\d m\/s, [+−±]\d+%\))?$/); // a short walk: the run's verdict may not be in yet

  // A section from the list: the page reloads with Jay at its beacon; the settings and verdicts ride along.
  await page.locator("#rooms li").nth(2).locator("button").click();
  await expect(page).toHaveURL(/chamber=words/);
  await expect(page).toHaveURL(/set=runSpeed%3A400%2Cquiet%3Aoff/);
  await expect(page.locator("html")).not.toHaveClass(/quiet/);
  await expect.poll(async () => (await status())?.tuning.runSpeed).toBe(400);
  await expect(page.locator("#rooms li.here .name")).toHaveText("Kicking words");
  await expect(page.locator(".skylist[data-section=moves] li").nth(2)).toHaveClass(/done/);
  // The tag: what he's aiming at, by name, with its size.
  // Close enough that E takes a word, not just names the element it's in.
  await page.keyboard.down("d");
  await expect.poll(async () => (await status())?.targeting.outline?.of ?? "", { timeout: 5000 }).toBe("word");
  await page.keyboard.up("d");
  // At rest first (at 400 px/s he slides on past the word he was aiming at).
  let lastX = -1;
  await expect.poll(async () => { const x = (await status())!.wizard.x; const still = x === lastX; lastX = x; return still; }, { intervals: [200] }).toBe(true);
  await expect.poll(async () => (await status())?.targeting.outline?.of ?? "").toBe("word");
  const aimed = (await status())!.targeting.selected!.name;
  // The size tag is off unless asked for (owner, 2026-12-27: it was "over everything"); Look turns it on.
  await expect(page.locator("#tag")).toBeHidden();
  await page.locator("#tab-settings").click();
  await page.locator(".itab[data-tab=look]").click();
  await row("tag").getByRole("radio", { name: "On" }).click();
  await page.locator("#tray-close").click();
  await expect(page.locator("#tag")).toBeVisible();
  await expect(page.locator("#tag-name")).toHaveText(aimed);
  await expect(page.locator("#tag-stats")).toContainText(/\d\.\d\d × \d\.\d\d m/);
  // With the glove on, a click on that word, in his reach, flags it: the game's reach ring never
  // sees the click, so nothing is grabbed, and Escape in the note doesn't open the game's menu.
  {
    const box = (await status())!.targeting.outline!.box;
    const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
    await page.keyboard.press("g");
    await holdAt(page, box.x + box.w / 2 - scroll.x, box.y + box.h / 2 - scroll.y);
    await expect(page.locator("#flag-note")).toBeFocused();
    // Escape on a new, empty flag takes it back (a flag planted by mistake); the game's menu stays shut.
    await page.keyboard.press("Escape");
    await expect(page.locator("#flag-card")).toBeHidden();
    await page.waitForTimeout(300);
    const s = (await status())!;
    expect(s.props.props.filter((p) => p.phase === "reaching" || p.phase === "carried")).toEqual([]);
    expect(s.menu ?? null).toBeNull();
    expect(new URL(page.url()).searchParams.get("flags") ?? "").toBe("");
    // Enter keeps one.
    await holdAt(page, box.x + box.w / 2 - scroll.x, box.y + box.h / 2 - scroll.y);
    await expect(page.locator("#flag-note")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("flags") ?? "").toMatch(/^words~\d+~1~\d+~\d+~(prop|el|pt)/);
    await page.keyboard.press("g");
  }
  // What he picks up has its own box, in brass, that follows it; a kick frees more.
  await page.keyboard.press("e");
  await expect.poll(() => page.locator("#hitboxes rect.live").count(), { timeout: 5000 }).toBeGreaterThanOrEqual(1);
  await page.keyboard.press("r");
  // Judging every check of a section marks it in the list; a fail anywhere marks it failed.
  const words = page.locator(".skylist[data-section=words] li");
  for (let i = 0; i < 3; i++) await words.nth(i).locator(".j.pass").click();
  await expect(page.locator("#rooms li.here .v")).toHaveText("✓");
  await expect(page.locator("#rooms li.here .v")).toHaveClass(/pass/);
  await page.locator("#pocket-toggle").click();
  await page.locator("#sheet-checks tr").nth(1).locator(".j.fail").click();
  await expect(page.locator("#rooms li.here .v")).toHaveClass(/fail/);
  await expect(words.nth(1)).toHaveClass(/done/);
  await expect.poll(() => new URL(page.url()).searchParams.get("results")).toBe("moves.3:y,words.1:y,words.2:n,words.3:y");
  // The section follows Jay: back past the beacon, the sheet is the previous section's.
  await page.keyboard.down("a");
  await expect(page.locator("#sheet-title")).toHaveText("Walls and ledges", { timeout: 5000 });
  await page.keyboard.up("a");
  await expect(page.locator("#rooms li.here .name")).toHaveText("Walls and ledges");
  // Preview's sections are on the walk too: the rules section's four lines.
  await page.locator("#rooms li").nth(14).locator("button").click();
  await expect(page).toHaveURL(/chamber=rules/);
  await expect(page.locator("hr[data-specimen^=rule-]")).toHaveCount(4);
  await expect(page.locator("#rooms li").nth(2).locator(".v")).toHaveClass(/fail/);
  await expect.poll(async () => !!await status()).toBe(true);
  await page.locator("#summon").click();
  await expect.poll(status).toBeNull();
  await page.locator("#summon").click();
  await expect.poll(async () => !!await status()).toBe(true);
  // The real article: a saved page's content is the game's content root, and the game scans all of it.
  await page.locator("#article-link").click();
  await expect(page).toHaveURL(/article=1/);
  await expect(page.locator("#mw-content-text .mw-parser-output")).toContainText(/toaster is a small electric appliance/i);
  await expect(page.locator("#mw-content-text script")).toHaveCount(0);
  await expect(page.locator("#pocket")).toBeHidden();
  await expect.poll(async () => (await status())?.scan.complete ?? false, { timeout: 20_000 }).toBe(true);
});

test("the lab's glove: time stops and steps, a held press flags the part of Jay under it, and the flag rides in the URL, the sheet and the report", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = new URL(serviceWorker.url()).host;
  type G = import("../lib/game-instance").GameInstance;
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.status() ?? null);
  const scale = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.timeScale?.() ?? null);
  await page.goto(`chrome-extension://${id}/options.html`);
  await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total; }, { timeout: 15_000 }).toBe(true);

  // Z stops the game's time: no steps while stopped, however long; period lives exactly one.
  await page.keyboard.down("d");
  await page.waitForTimeout(300);
  await page.keyboard.up("d");
  await page.keyboard.press("x"); // a kick, for the record
  await page.waitForTimeout(500);
  await page.keyboard.press("z");
  expect(await scale()).toBe(0);
  await expect(page.locator(".bench-stop")).toHaveAttribute("aria-pressed", "true");
  const stopped = (await status())!.steps;
  await page.waitForTimeout(400);
  expect((await status())!.steps).toBe(stopped);
  await page.keyboard.press("Period");
  await expect.poll(async () => (await status())!.steps).toBe(stopped + 1);
  await page.waitForTimeout(200);
  expect((await status())!.steps).toBe(stopped + 1);

  // G puts the glove on; over Jay it names the part of him under it, and his motion.
  await page.keyboard.press("g");
  await expect(page.locator("html")).toHaveClass(/glove-worn/);
  const head = await page.evaluate(() => {
    const g = (globalThis as unknown as { __webwizGame: G }).__webwizGame, w = g.status().wizard;
    for (let dy = -200; dy < -100; dy += 4) for (let dx = 0; dx < 70; dx += 4) {
      const x = w.x - scrollX + dx, y = w.y + 44 - scrollY + dy, j = g.jayAt!(x, y);
      if (j?.parts.at(-1) === "head") return { x, y, parts: j.parts };
    }
    return null;
  });
  expect(head, "a point on his head").not.toBeNull();
  // Naming the part under the glove reads pixels: never from his own canvas, read back from the GPU
  // on every move (owner, 2026-12-27: Chrome's "willReadFrequently" warning, and a slow lab).
  await page.evaluate(() => {
    const reads: boolean[] = [];
    (globalThis as unknown as { __reads: boolean[] }).__reads = reads;
    const read = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof read>) { reads.push(this.canvas.isConnected); return read.apply(this, a); };
  });
  for (let i = 0; i < 12; i++) { await page.mouse.move(head!.x + (i % 3), head!.y + (i % 2)); await page.waitForTimeout(30); }
  await page.mouse.move(head!.x, head!.y);
  await expect(page.locator("#glove-read")).toContainText("Jay's");
  const reads = await page.evaluate(() => (globalThis as unknown as { __reads: boolean[] }).__reads);
  expect(reads.length, "the glove read what is under it").toBeGreaterThan(0);
  expect(reads.filter((onPage) => onPage), "never read from a canvas on the page").toEqual([]);
  await expect(page.locator("#glove-read")).toContainText("head");
  await expect(page.locator("#glove-hint")).toContainText("Shift and hold: a yellow flag"); // what the glove does
  await expect(page.locator("#measure-read")).toBeHidden(); // the glove, not the measure
  // A quick click flags nothing (it says to hold); a press held still flags it, with a note,
  // and the game never sees the press (nothing reached for).
  await page.mouse.click(head!.x, head!.y);
  await expect(page.locator("#gesture-said")).toHaveText("Hold to flag");
  await expect(page.locator("#glove-layer .pin")).toHaveCount(0);
  await page.waitForTimeout(400); // not a double-click
  await holdAt(page, head!.x, head!.y);
  await expect(page.locator("#flag-note")).toBeFocused();
  await page.keyboard.type("his ear leaves his head ~ at 100%, why?");
  await page.keyboard.press("Enter");
  await expect(page.locator("#flag-card")).toBeHidden();
  await expect(page.locator("#flag-note")).not.toBeFocused(); // the keys are the bench's again
  expect((await status())!.props.props.filter((p) => p.phase === "reaching" || p.phase === "carried")).toEqual([]);
  await expect(page.locator("#glove-layer .pin.bug")).toHaveCount(1); // a plain click: red, a bug
  await expect.poll(() => new URL(page.url()).searchParams.get("flags") ?? "").toMatch(new RegExp(`^moves~${stopped + 1}~0~\\d+~\\d+~jay:[a-zA-Z.]*head:.*~r$`));
  // Shift-click: yellow, not happy. Its card takes it away again.
  await page.keyboard.down("Shift");
  await holdAt(page, 560, 470); // open sky, clear of the sky list's buttons
  await page.keyboard.up("Shift");
  await expect(page.locator("#flag-card .level.meh")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("too far");
  await page.keyboard.press("Enter");
  await expect(page.locator("#glove-layer .pin.meh")).toHaveCount(1);
  await expect.poll(() => (new URL(page.url()).searchParams.get("flags") ?? "").split(",").length).toBe(2);
  const pin = await page.locator("#glove-layer .pin.meh .pennant").boundingBox();
  await page.mouse.click(pin!.x + 3, pin!.y + pin!.height / 2);
  await expect(page.locator("#flag-note")).toHaveValue("too far");
  await page.locator("#flag-card .remove").click();
  await expect(page.locator("#glove-layer .pin")).toHaveCount(1);
  await expect.poll(() => (new URL(page.url()).searchParams.get("flags") ?? "").split(",").length).toBe(1);
  // Gestures (owner, 2026-12-27): stopped, a swipe right is one step; then faster, slower; a
  // double-click starts and stops time. None of them flags anything.
  {
    const swipe = async (x0: number, x1: number) => { await page.mouse.move(x0, 470); await page.mouse.down(); for (let i = 1; i <= 8; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 8, 470 + (i % 2)); await page.mouse.up(); };
    const scale = () => page.evaluate(() => (globalThis as unknown as { __webwizGame: import("../lib/game-instance").GameInstance }).__webwizGame.timeScale!());
    const steps = (await status())!.steps;
    await swipe(500, 640);
    await expect(page.locator("#gesture-said")).toHaveText("One step");
    await expect.poll(async () => (await status())!.steps).toBe(steps + 1);
    expect(await scale()).toBe(0);
    await page.waitForTimeout(400);
    await swipe(640, 500); // slower than stopped: still stopped
    expect(await scale()).toBe(0);
    await page.mouse.dblclick(560, 470);
    await expect.poll(scale).toBe(1);
    await page.waitForTimeout(400);
    await swipe(640, 500);
    await expect.poll(scale).toBe(0.5);
    await expect(page.locator("#gesture-said")).toHaveText("½ ×");
    await page.waitForTimeout(400);
    await page.mouse.dblclick(560, 470);
    await expect.poll(scale).toBe(0);
    await expect(page.locator("#glove-layer .pin")).toHaveCount(1);
  }
  // On the sheet, and in the report.
  await page.locator("#pocket-toggle").click();
  await expect(page.locator("#sheet-flags li.flag.bug")).toHaveCount(1);
  await expect(page.locator("#sheet-flags li .line")).toContainText("his ear leaves his head ~ at 100%, why?");
  await expect(page.locator("#sheet-flags li .line")).toContainText(`step ${stopped + 1}, time stopped`);
  // And the scene around him: what he stands on, his last kick, his head over the last two seconds.
  await expect(page.locator("#sheet-flags li .scene")).toContainText("around him: in no block; on a painted block; kicked "); // the lab's sand is painted stone
  await expect(page.locator("#sheet-flags li .scene")).toContainText(/head turned \d+° in all \(from -?\d+° to -?\d+°\) over steps \d+–\d+/);
  await page.locator("#report").click();
  await expect.poll(() => page.locator("#report").getAttribute("data-text")).toContain("⚑ 1 · red · a bug · Jay's");
  // Read back from the URL after a reload.
  await page.reload();
  await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0; }, { timeout: 15_000 }).toBe(true);
  await expect(page.locator("#glove-layer .pin")).toHaveCount(1);
  await expect(page.locator("#sheet-flags li .line")).toContainText("his ear leaves his head");
  await expect(page.locator("#sheet-flags li .scene")).toContainText("kicked ");
  // And after a Reset (a fresh document, built from scratch): the flag stays (owner, 2026-12-27:
  // "it does not have the flags").
  await page.locator("#reset").click();
  await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0; }, { timeout: 15_000 }).toBe(true);
  await expect(page.locator("#glove-layer .pin")).toHaveCount(1);
  await page.locator("#report").dispatchEvent("click");
  await expect.poll(() => page.locator("#report").getAttribute("data-text")).toContain("⚑ 1 · red · a bug · Jay's");
  expect(await page.locator("#report").getAttribute("data-text")).toContain("\n   1 flags\n");
  // × on the sheet takes it away.
  await page.locator("#pocket-toggle").click();
  await page.locator("#sheet-flags li .x").click();
  await expect(page.locator("#glove-layer .pin")).toHaveCount(0);
  await expect(page.locator("#sheet-flags li.none")).toHaveCount(1);
  await expect.poll(() => new URL(page.url()).searchParams.get("flags")).toBeNull();
  // A fresh page: time goes, the glove is on its hook; on and off again, and the mouse measures again.
  expect(await scale()).toBe(1);
  await expect(page.locator("html")).not.toHaveClass(/glove-worn/);
  await page.keyboard.press("g");
  await expect(page.locator("html")).toHaveClass(/glove-worn/);
  await page.keyboard.press("g");
  await expect(page.locator("html")).not.toHaveClass(/glove-worn/);
  await page.mouse.move(700, 400);
  await page.mouse.move(705, 405);
  await expect(page.locator("#measure-read")).toBeVisible();
  await expect(page.locator("#glove-read")).toBeHidden();
});

test("the lab's letters: one a in each size on the sand, and a kicked one leaves a faint trail with its speed, heading and acceleration", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: import("../lib/game-instance").GameInstance }).__webwizGame?.status() ?? null);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=text`);
  await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total; }, { timeout: 15_000 }).toBe(true);
  // Seven sizes, small to large, each standing on the sand (owner, 2026-12-27).
  const letters = page.locator("[data-specimen^=letter-]");
  await expect(letters).toHaveCount(7);
  const sizes = await letters.evaluateAll((els) => els.map((e) => Number.parseFloat(getComputedStyle(e).fontSize)));
  expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  // No trail while nothing moves; kick along the row until something flies.
  await expect(page.locator("#trails .tail")).toHaveCount(0);
  // A small letter's flight is short: every frame, keep the first trail's words seen.
  await page.evaluate(() => {
    const w = window as unknown as { seenVec?: string };
    const look = () => { const v = document.querySelector("#trails .vec"); if (v && !w.seenVec) w.seenVec = v.textContent ?? ""; requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  await expect.poll(async () => {
    await page.keyboard.down("d"); await page.waitForTimeout(150); await page.keyboard.up("d");
    await page.keyboard.press("x");
    await page.waitForTimeout(300);
    return page.evaluate(() => (window as unknown as { seenVec?: string }).seenVec ?? "");
  }, { timeout: 12_000, intervals: [0] }).toMatch(/^\d+\.\d\d m\/s · -?\d+° · a \d+\.\d m\/s²$/);
  // Settled again, the trails go.
  await expect(page.locator("#trails .tail")).toHaveCount(0, { timeout: 10_000 });
  expect((await status())!.props.props.length).toBeGreaterThan(0);
});

test("B3: a heading too heavy to lift strains while E is held, doesn't move, and the strain is gone within 300 ms of letting go", async ({ context, serviceWorker }) => {
  type Status = { strain: { id: string; level: number }[]; targeting: { selected: { name: string } | null } };
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: { status(): unknown } }).__webwizGame?.status() as Status | undefined);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=strain`);
  await expect.poll(async () => !!(await status())).toBe(true);
  const heading = page.locator("h2[data-specimen=monument]");
  // Where it is on the walk, not on the screen: the camera follows him along it.
  const at = () => heading.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; });
  const before = await at();
  // Over 96 kg at heading density (1.2 kg per 1,024 px²): about 82,000 px².
  expect(before.width * before.height).toBeGreaterThan(82_000);
  await page.keyboard.down("d");
  await expect.poll(async () => (await status())?.targeting.selected?.name ?? "", { timeout: 5000 }).toMatch(/STONE/);
  await page.keyboard.up("d");
  await page.keyboard.down("e");
  await expect.poll(async () => (await status())?.strain.find((s) => s.id === "lift")?.level ?? 0).toBe(1);
  await page.waitForTimeout(400);
  expect((await status())?.strain.map((s) => s.id)).toEqual(["lift"]); // still straining while held
  await page.keyboard.up("e");
  const released = Date.now();
  await expect.poll(async () => (await status())?.strain.length, { intervals: [20], timeout: 1000 }).toBe(0);
  expect(Date.now() - released).toBeLessThan(300 + 100); // + the poll's own round trip
  expect(await at()).toEqual(before);
  // Readings part 4 (owner, 2026-12-29): the check reads STONE alone, once he has pulled on it.
  await page.waitForTimeout(300);
  await page.locator("#report").dispatchEvent("click");
  expect(await page.locator("#report").getAttribute("data-text")).toMatch(/It doesn't move \(not tried\) — pulls \(STONE\) 1 · most moved \(STONE\) 0\.00 m · suggests ✓/);
});

test("the grab cue picker opens with a mouse click on the article, and the game leaves its keys alone", async ({ context, serviceWorker }) => {
  type Status = { targeting: { cue: string } };
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  const cue = async () => ((await gameStatus(serviceWorker, TOASTER)) as unknown as Status | null)?.targeting.cue ?? null;
  await expect.poll(cue).toBe("liquid");
  // The picker's label, top left under the frame meter (left 8, top 32). The screen layer
  // passes the mouse through to the page, so a click there reaches the picker only if it
  // takes pointer events back (owner, 2026-12-26: "the drop down does not work").
  await page.mouse.click(130, 44); // the select, right of its label: opens its menu
  await page.keyboard.press("ArrowDown"); // the menu's next look; to the game it would be crouch
  await page.keyboard.press("Enter");
  await expect.poll(cue).toBe("all"); // the look after the liquid (CUE_STYLES)
});

test("the lab's speed test: each part of the scene off in turn, a verdict to copy, and everything back as it was", async ({ context, serviceWorker }) => {
  // Owner, 2026-12-27: "It's still very slow. It's 30 frames per second" (measured on their machine, not ours).
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  type G = import("../lib/game-instance").GameInstance;
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html`);
  await expect.poll(() => page.evaluate(() => { const s = (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.status(); return !!s && s.scan.scanned === s.scan.total && s.scan.total > 0; }), { timeout: 15_000 }).toBe(true);
  await page.locator("#speed-test").click();
  await expect(page.locator("#speed-card")).toContainText("Testing");
  await expect(page.locator("#speed-card pre")).toContainText("Nothing of ours drawn", { timeout: 30_000 });
  const lines = (await page.locator("#speed-card pre").textContent())!.split("\n");
  expect(lines).toHaveLength(10); // the machine, eight passes, the verdict
  for (const l of lines.slice(1, 9)) expect(l).toMatch(/\d+ fps · +\d+% slow frames · game \d+(\.\d)? ms$/);
  expect(lines[9]).toMatch(/fps/);
  await expect(page.locator(".speed-verdict")).toHaveText(lines[9]!);
  // Put back: the sky drawn, the game's layers shown, no style of the test left.
  await expect(page.locator("svg.sky")).toBeVisible();
  expect(await page.evaluate(() => (globalThis as unknown as { __webwizGame: G }).__webwizGame.layerHosts!().map((h) => getComputedStyle(h).visibility))).toEqual(["visible", "visible"]);
  expect(await page.evaluate(() => [...document.head.querySelectorAll("style")].some((s) => (s.textContent ?? "").includes("display: none !important")))).toBe(false);
  await page.locator(".speed-close").click();
  await expect(page.locator("#speed-card")).toBeHidden();
  await page.close();
});


test("the lab's glove as a hand (G2): a press takes what's loose, the drag carries it, stopped time holds it, letting go keeps its own speed", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  type G = import("../lib/game-instance").GameInstance;
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.status() ?? null);
  const held = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.gloveHeld?.() ?? null);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=text`);
  await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total; }, { timeout: 15_000 }).toBe(true);
  // Something loose, free and still on the sand: kick along the letters until a prop rests off its
  // hinge. (A hinged one stays on its line in G2: peeling it off is G3's.)
  const resting = async () => (await status())!.props.props.find((p) => p.phase === "resting" && p.at && !p.dormant && !p.hinged) ?? null;
  await expect.poll(async () => {
    if (await resting()) return true;
    await page.keyboard.down("d"); await page.waitForTimeout(150); await page.keyboard.up("d");
    await page.keyboard.press("x");
    await page.waitForTimeout(1500);
    return (await resting()) !== null;
  }, { timeout: 40_000, intervals: [0] }).toBe(true);
  const p0 = (await resting())!;
  await page.keyboard.press("g"); // the glove on
  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  const client = (x: number, y: number) => ({ x: x - scroll.x, y: y - scroll.y });
  const start = client(p0.at!.x, p0.at!.y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // Held still, a press flags; dragged, it takes: a prop of ours once the room grants it to the glove, a piece at once.
  expect(await held()).toBeNull();
  await page.mouse.move(start.x, start.y - 20);
  await expect.poll(held, { timeout: 3000 }).toBe(p0.obj);
  const of = async () => (await status())!.props.props.find((p) => p.obj === p0.obj);
  // The drag carries it up off the sand, in its own plane, colliding as itself (not kinematic in a hand).
  for (let i = 1; i <= 6; i++) await page.mouse.move(start.x, start.y - i * 30);
  await expect.poll(async () => p0.at!.y - (await of())!.at!.y, { timeout: 3000 }).toBeGreaterThan(100);
  expect((await of())!.phase).toBe("flying");
  expect((await of())!.plane).toBe(p0.plane);
  // Time stopped: it holds where it is, however the glove moves, until a step.
  await page.keyboard.press("z");
  const still = (await of())!.at!;
  await page.mouse.move(start.x + 200, start.y - 180);
  await page.waitForTimeout(400);
  expect((await of())!.at).toEqual(still);
  await page.keyboard.press("Period");
  await expect.poll(async () => (await of())!.at!.x, { timeout: 2000 }).toBeGreaterThan(still.x);
  await page.keyboard.press("z");
  // A flick, then let go: it flies on with the speed it had, and the glove is empty.
  for (let i = 1; i <= 4; i++) await page.mouse.move(start.x + 200 + i * 40, start.y - 180);
  await page.waitForTimeout(50);
  const flung = (await of())!.at!.x;
  await page.mouse.up();
  await expect.poll(held, { timeout: 3000 }).toBeNull();
  // It carries on to the right on its own speed, then lands; a piece may then heal home (L8).
  await expect.poll(async () => { const p = await of(); return !p || p.at!.x > flung + 20; }, { timeout: 3000 }).toBe(true);
  await expect.poll(async () => { const p = await of(); return !p || p.phase === "resting"; }, { timeout: 15_000 }).toBe(true);
  // A quick tap on nothing loose takes nothing.
  await page.mouse.click(700, 120);
  expect(await held()).toBeNull();
});

test("the lab's glove cuts (G3): a stroke across a word cuts it where it crosses, its halves stay on the page, and a hard pull peels one off", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  type G = import("../lib/game-instance").GameInstance;
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.status() ?? null);
  const held = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: G }).__webwizGame?.gloveHeld?.() ?? null);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=words`);
  await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total && s.props.pieces.live > 0; }, { timeout: 15_000 }).toBe(true);
  // The camera eases in at the start: wait until the page stops scrolling, then read in page px.
  let lastScroll = -1;
  await expect.poll(async () => { const x = await page.evaluate(() => scrollX); const still = x === lastScroll; lastScroll = x; return still; }, { timeout: 10_000, intervals: [250] }).toBe(true);
  // The word he starts beside in the Words room (three letters, one compound, two bonds): its letters' boxes, page px.
  const w = (await status())!.wizard;
  const word = await page.evaluate(({ x, y }) => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let best: { d: number; chars: { l: number; r: number; t: number; b: number }[] } | null = null;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = n.textContent ?? "";
      for (const m of text.matchAll(/[A-Za-z]{3,}/g)) {
        const chars = [...m[0]].map((_, i) => { const r = document.createRange(); r.setStart(n, m.index! + i); r.setEnd(n, m.index! + i + 1); const b = r.getBoundingClientRect(); return { l: b.left + scrollX, r: b.right + scrollX, t: b.top + scrollY, b: b.bottom + scrollY }; });
        const c = chars[0]!;
        if (c.r - c.l < 3 || c.t < scrollY || c.b > scrollY + innerHeight) continue;
        // In the live zone round his centre (zoneHalfW 260, zoneHalfH 120).
        const last = chars[chars.length - 1]!;
        const dx = (c.l + last.r) / 2 - (x + 27), dy = (c.t + c.b) / 2 - (y + 22);
        const d = Math.hypot(dx, dy);
        if (Math.abs(dx) < 240 && Math.abs(dy) < 110 && (!best || d < best.d)) best = { d, chars };
      }
    }
    return best?.chars ?? null;
  }, { x: w.x, y: w.y });
  expect(word, "a word near him").not.toBeNull();
  const [c0, c1] = word!;
  await page.keyboard.press("g"); // the glove on
  const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  const view = (x: number, y: number) => ({ x: x - scroll.x, y: y - scroll.y });
  const cut0 = (await status())!.props.pieces.cut;
  // A stroke down between its first and second letters, from above the line (off the text: a press on text tugs it).
  const gap = (c0!.r + c1!.l) / 2;
  const top = view(gap, c0!.t - 24);
  await page.mouse.move(top.x, top.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(top.x + i * 0.5, top.y + i * ((c0!.b - c0!.t + 40) / 8));
  await page.mouse.up();
  await expect.poll(async () => (await status())!.props.pieces.cut, { timeout: 3000 }).toBeGreaterThan(cut0);
  // Its halves stay on the page (L3): the glove holds nothing.
  expect(await held()).toBeNull();
  // A press on the first letter, now a half of its own, and a hard pull up: it peels off, and the glove holds it.
  const freed0 = (await status())!.props.pieces.freed;
  const from = view((c0!.l + c0!.r) / 2, (c0!.t + c0!.b) / 2);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x, from.y - i * 25);
  await expect.poll(held, { timeout: 4000 }).not.toBeNull();
  expect((await status())!.props.pieces.freed).toBeGreaterThan(freed0);
  await page.mouse.up();
  await expect.poll(held, { timeout: 3000 }).toBeNull();
});

// Readings part 4 (owner, 2026-12-29): the instruments read their own targets, in the real lab.
test("readings part 4: the fastest letter in 04; the solver and the frame's time at the lowest frame rate; the cap in the stats", async ({ context, serviceWorker }, info) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: import("../lib/game-instance").GameInstance }).__webwizGame?.status() ?? null);
  const report = async () => { await page.locator("#report").dispatchEvent("click"); return (await page.locator("#report").getAttribute("data-text"))!; };
  const host = new URL(serviceWorker.url()).host;
  const open = async (chamber: string) => {
    await page.goto(`chrome-extension://${host}/options.html?chamber=${chamber}`);
    await expect.poll(async () => { const s = await status(); return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total; }, { timeout: 15_000 }).toBe(true);
  };

  let text = "";
  // 04: kick along the row of letters: the fastest piece.
  await open("text");
  for (let i = 0; i < 24; i++) {
    await page.keyboard.down("d"); await page.waitForTimeout(120); await page.keyboard.up("d");
    await page.keyboard.press("x");
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1500);
  text = await report();
  const fastest = /The same kick sends a small letter faster[^\n]*/.exec(text)?.[0] ?? "";
  const measured = /\n04 [^\n]*\n(?:[^\n]*\n)*? {3}measured: ([^\n]*)/.exec(text)?.[1] ?? "";
  info.annotations.push({ type: "04 check", description: fastest }, { type: "04 measured", description: measured });
  expect(measured).toMatch(/fastest piece \d+\.\d\d m\/s/);

  // 09: break as much as he can for a while, then let it settle: the profile at the lowest frame rate, the cap.
  await open("stress");
  for (let i = 0; i < 40; i++) {
    await page.keyboard.down(i % 16 < 8 ? "d" : "a"); await page.waitForTimeout(140); await page.keyboard.up(i % 16 < 8 ? "d" : "a");
    await page.keyboard.press("x");
    if (i % 5 === 0) { await page.keyboard.press("w"); }
    await page.waitForTimeout(120);
  }
  const loose = (await status())!.props.props.filter((q) => q.at).length;
  await page.waitForTimeout(12_000);
  text = await report();
  const stats = text.slice(text.indexOf("\nStats\n"));
  const s9 = /\n09 [^\n]*\n(?:[^\n]*\n)*? {3}measured: ([^\n]*)/.exec(text)?.[1] ?? "";
  info.annotations.push({ type: "09 loose after breaking", description: String(loose) }, { type: "09 measured", description: s9 }, { type: "stats", description: stats.split("\n").slice(0, 8).join(" | ") });
  expect(stats).toMatch(/most live words \d+ of 60/);
  expect(s9).toMatch(/at \d+ fps: \d+ bodies, \d+ awake, \d+ asleep, \d+ of \d+ contacts touching, \d+ joints · [\d.]+ ms a frame: [\d.]+ ms in the solver, [\d.]+ ms in the rest of the game, [\d.]+ ms in the lab's own instruments, [\d.]+ ms in the browser/);
});
