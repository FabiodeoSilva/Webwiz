// The S1 playtest build (spike S1): the tuning panel opens on the backquote key and
// changes movement live, keyboard included, without the game taking its keys; the
// level inspector toggles on backslash.
import { DEFAULT_JAY_MATTER, JAY_MATTER_RANGES, TUNING_FIELDS } from "@webwiz/content";
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");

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

test("the private physics lab summons the real animated Jay and resets rooms", async ({ context, serviceWorker }) => {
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
  // He starts on the sand (owner, 2026-12-27), at the lab's mark: no sign to stand on.
  await expect(page.locator("p", { hasText: /^START$/ })).toHaveCount(0);
  const sand = await page.evaluate(() => { const r = document.getElementById("lab-start")!.getBoundingClientRect(); return { x: r.left + scrollX, y: r.bottom + scrollY }; });
  await expect.poll(async () => { const w = (await status())!.wizard; return w.onGround && Math.abs(w.y + 44 - sand.y) < 3 && Math.abs(w.x - sand.x) < 3; }).toBe(true); // 44: his box (WIZARD_SIZE.h)
  // Draft 1's notes in the scene: the check's hint, dashed hitboxes, the plinth's height, the night's names.
  await expect(page.locator("#scene-hint")).toHaveText("Kick ash, lantern or constellation on the sand.");
  await expect(page.locator("#scene-hint")).toBeVisible();
  expect(await page.locator("#hitboxes rect").count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".furniture-note[data-of=plinth]")).toHaveText(/^plinth · \d\.\d\d m$/);
  await expect(page.locator(".sky .constellation")).toHaveCount(2);
  await expect(page.locator(".sky .glove-stand")).toHaveCount(1);
  // Quiet (toward draft 1): the panel waits past the right edge and the room list keeps only this room, till the mouse goes to them.
  await expect(page.locator("html")).toHaveClass(/quiet/);
  const panelX = async () => (await page.locator("#panel").boundingBox())?.x ?? 0;
  const otherRoom = () => page.locator("#rooms li:not(.here)").first().evaluate((e) => Number(getComputedStyle(e).opacity));
  await page.mouse.move(700, 450);
  await expect.poll(panelX).toBeGreaterThanOrEqual(1280);
  await expect.poll(otherRoom).toBeLessThan(0.3);
  await page.locator("#rooms").hover();
  await expect.poll(otherRoom).toBe(1);
  await page.locator("#panel-edge").hover();
  await expect.poll(panelX).toBeLessThan(1280 - 200);
  await page.locator("#boxes button", { hasText: "Off" }).click();
  await expect(page.locator("#hitboxes")).toBeHidden();
  await expect(page.locator("#sum-look")).toHaveText("Hitboxes Off");
  await page.locator("#boxes button", { hasText: "On" }).click();
  await expect(page.locator("#hitboxes")).toBeVisible();
  // Quiet off: the panel stays out, and the choice lasts through a room change (the URL carries it).
  await page.locator("#quiet button", { hasText: "Off" }).click();
  await expect(page.locator("html")).not.toHaveClass(/quiet/);
  await page.mouse.move(700, 450);
  await expect.poll(panelX).toBeLessThan(1280 - 200);
  expect(new URL(page.url()).searchParams.get("set")).toBe("quiet:off");
  // The grid as a measure: hover reads metres along and up; Shift snaps to 20 cm; a drag is a tape.
  const room = (await page.locator("#decor").boundingBox())!;
  const left = room.x + 240, floor = room.y + 640; // ROOM.x and ROOM.floor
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
  // Jay's height on a slider: 2 m tall makes 220 px 2 m, so the same point reads higher in metres
  // per px less; the plinth's note follows, and the URL carries it.
  const plinth = page.locator(".furniture-note[data-of=plinth]");
  const plinthAt175 = await plinth.textContent();
  await page.locator("#height").fill("2");
  await expect(page.locator("#height-out")).toHaveText("2.00 m");
  await page.mouse.move(left + 500, floor - 121);
  await expect(read).toHaveText(/^\d\.\d\d m along · 1\.10 m up$/);
  await expect(plinth).not.toHaveText(plinthAt175!);
  expect(new URL(page.url()).searchParams.get("set")).toContain("height:2.00");
  // Defaults (owner, 2026-12-27): propose a new default; nothing changes now, the report carries it.
  await page.locator(".sec[data-sec=defaults] .sec-head").click();
  await expect(page.locator("#sum-defaults")).toHaveText("as shipped");
  await page.locator(".default-row[data-setting=cue] button[data-value=fireflies]").click();
  await page.locator(".default-row[data-setting=height] .use-current").click();
  await expect(page.locator("#sum-defaults")).toHaveText("2 proposed");
  await expect(page.locator(".default-row[data-setting=cue] .was")).toHaveText("ships as All in one");
  await expect(page.locator("#cue button[aria-checked=true]")).toHaveText("All in one"); // in use: unchanged
  expect(new URL(page.url()).searchParams.get("defaults")).toBe("cue:fireflies,height:2.00");
  await page.locator("#report").dispatchEvent("click"); // the checks card is folded here; the text is what matters
  const text = (await page.locator("#report").getAttribute("data-text"))!;
  expect(text).toContain("Settings in use\n   Quiet: Off\n   Jay's height: 2.00 m");
  expect(text).toContain("Proposed defaults\n   Grab cue: All in one → Fireflies\n   Jay's height: 1.75 m → 2.00 m");
  await page.locator("#height").fill("1.75");
  await expect(page.locator("#height-out")).toHaveText("1.75 m");
  await expect(plinth).toHaveText(plinthAt175!);
  const before = (await status())!.wizard.x;
  await page.keyboard.down("d");
  await expect.poll(async () => (await status())?.wizard.x ?? before).toBeGreaterThan(before + 4);
  await page.keyboard.up("d");
  // The tag: what he's aiming at, by name, with its size.
  await expect.poll(async () => (await status())?.targeting.selected?.name ?? "", { timeout: 5000 }).not.toBe("");
  const aimed = (await status())!.targeting.selected!.name;
  await expect(page.locator("#tag")).toBeVisible();
  await expect(page.locator("#tag-name")).toHaveText(aimed);
  await expect(page.locator("#tag-stats")).toContainText(/\d\.\d\d × \d\.\d\d m/);
  await page.keyboard.press("x");
  await expect(page.locator("#lab-stats")).toContainText("Live");
  // A piece in the game's hands (here, the sign he grabs) has its own box, in brass, that follows it.
  await page.keyboard.press("e");
  await expect.poll(() => page.locator("#hitboxes rect.live").count(), { timeout: 5000 }).toBe(1);
  // One room per page: the rail's numerals change room (a reload); the heading names it.
  await page.locator("#rooms li").nth(10).locator("button").click();
  await expect(page).toHaveURL(/chamber=rules/);
  await expect(page).toHaveURL(/set=quiet%3Aoff/);
  await expect(page.locator("html")).not.toHaveClass(/quiet/);
  await expect(page.locator("hr[data-specimen^=rule-]")).toHaveCount(4);
  await expect(page.locator("#here")).toHaveText("11Line strength");
  await expect(page.locator("#rooms li.here .name")).toHaveText("Line strength");
  // The checks: the line shows the next one; a verdict moves it on and marks the room when all are judged.
  await expect(page.locator("#checks-count")).toHaveText("1 / 2");
  await expect(page.locator("#check-now")).toHaveText(/1, 2 and 4 px lines break/);
  await page.locator("#yes").click();
  await expect(page.locator("#checks-count")).toHaveText("2 / 2");
  await expect(page.locator("#check-now")).toHaveText(/8 px bar holds/);
  await page.locator("#yes").click();
  await expect(page.locator("#rooms li.here .v")).toHaveClass(/pass/);
  await expect(page.locator("#rooms li.here .v")).toHaveText("✓");
  // Verdicts survive a room change, which reloads the page; nothing is saved anywhere.
  await page.locator("#rooms li").nth(1).locator("button").click();
  await expect(page).toHaveURL(/chamber=text/);
  await expect(page.locator("#rooms li").nth(10).locator(".v")).toHaveClass(/pass/);
  // The whole list opens on ▴, and judging any check there works too.
  await page.locator("#checks-more").click();
  await expect(page.locator("#checks-all li")).toHaveCount(2);
  await page.locator("#checks-all li").nth(1).locator(".pill.n").click();
  await expect(page.locator("#rooms li.here .v")).toHaveClass(/fail/);
  await expect.poll(() => new URL(page.url()).searchParams.get("results")).toBe("rules.1:y,rules.2:y,text.2:n");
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
  await expect.poll(async () => (await status())?.scan.complete ?? false, { timeout: 20_000 }).toBe(true);
});

test("B3: a heading too heavy to lift strains while E is held, doesn't move, and the strain is gone within 300 ms of letting go", async ({ context, serviceWorker }) => {
  type Status = { strain: { id: string; level: number }[]; targeting: { selected: { name: string } | null } };
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: { status(): unknown } }).__webwizGame?.status() as Status | undefined);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=strain`);
  await expect.poll(async () => !!(await status())).toBe(true);
  const heading = page.locator("h2[data-specimen=monument]");
  const before = await heading.boundingBox();
  // Over 96 kg at heading density (1.2 kg per 1,024 px²): about 82,000 px².
  expect(before!.width * before!.height).toBeGreaterThan(82_000);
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
  expect(await heading.boundingBox()).toEqual(before);
});

test("the grab cue picker opens with a mouse click on the article, and the game leaves its keys alone", async ({ context, serviceWorker }) => {
  type Status = { targeting: { cue: string } };
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(serviceWorker, TOASTER);
  const cue = async () => ((await gameStatus(serviceWorker, TOASTER)) as unknown as Status | null)?.targeting.cue ?? null;
  await expect.poll(cue).toBe("all");
  // The picker's label, top left under the frame meter (left 8, top 32). The screen layer
  // passes the mouse through to the page, so a click there reaches the picker only if it
  // takes pointer events back (owner, 2026-12-26: "the drop down does not work").
  await page.mouse.click(130, 44); // the select, right of its label: opens its menu
  await page.keyboard.press("ArrowDown"); // the menu's next look; to the game it would be crouch
  await page.keyboard.press("Enter");
  await expect.poll(cue).toBe("liquid");
});
