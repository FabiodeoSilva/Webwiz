// P3 A3 (docs/plans/P3.md): the large-page targets, measured on long fixtures with heavy
// damage. He throws headings into paragraphs all the way down the page, then runs through
// the damage while we count: frames per second and the longest gap (rAF), the game's frame
// and the pre-paint phase (p95, the game's own records), and summon → playable. The
// targets are reported, not gated, until the owner approves them as gates (run with
// WEBWIZ_A3=1 on the timing project). Damage stops at the 30 drawn slots (MAX_DRAWN_PROPS).
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, WIZARD } from "./fixtures";

const PAGES = ["United_States", "Mount_Everest", "Hebrew_alphabet"];
/** The owner's targets (P3 A3), for the report. */
const TARGETS = { fps: 55, gameP95: 4, prePaintP95: 4, gapMs: 100, playableMs: 500 };
const THROWS = 10;
const MIN_FRAMES = 1_000;
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * q) - 1)] ?? NaN;

type Box = { x: number; y: number; w: number; h: number };
/** For each second-level heading: its first line's middle and the first tall paragraph of its section, document px. */
const sections = (page: Page) =>
  page.evaluate(() => {
    const out: { heading: { x: number; y: number }; para: { x: number; y: number; w: number; h: number } }[] = [];
    const box = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };
    document.querySelectorAll("#mw-content-text .mw-parser-output h2").forEach((h) => {
      let e = (h.closest(".mw-heading") ?? h).nextElementSibling;
      while (e && !e.matches("h2, .mw-heading2") && !(e.localName === "p" && e.getBoundingClientRect().height > 100)) e = e.nextElementSibling;
      if (!e || e.localName !== "p") return;
      const r = document.createRange();
      r.selectNodeContents(h);
      const b = r.getClientRects()[0];
      if (b) out.push({ heading: { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY }, para: box(e) });
    });
    return out;
  });

for (const name of PAGES) {
  test(`large page with heavy damage: ${name} (P3 A3)`, { tag: "@timing" }, async ({ context, serviceWorker }, info) => {
    test.skip(info.project.name !== "timing", "wall clock: the timing project only");
    test.skip(!process.env.WEBWIZ_A3, "a measurement until the owner approves the targets as gates: WEBWIZ_A3=1");
    test.setTimeout(300_000);
    const url = articleUrl(name);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await toggleGame(serviceWorker, url);
    const status = async (sw: Worker) => (await gameStatus(sw, url))!;
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.playing, { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => (await status(serviceWorker)).wizard.ground, { timeout: 20_000 }).not.toBeNull();
    const playableMs = (await status(serviceWorker)).perf.playableAfterMs ?? NaN;

    // 1. Heavy damage: a heading thrown into a paragraph, section after section, down the page.
    const all = await sections(page);
    const picks = all.map((_, i) => i).filter((i) => i % Math.max(1, Math.floor(all.length / THROWS)) === 0).slice(0, THROWS);
    const done: Box[] = [];
    const skipped: unknown[] = [];
    for (const i of picks) {
      // Measured again here: the page's layout moves as its images load and as it is damaged.
      const s = (await sections(page))[i] ?? all[i]!;
      await page.evaluate((y) => window.scrollTo(0, y - 300), s.heading.y);
      // Whatever he still holds from the round before goes first. Where there's no room to let go
      // it stays in his hand (ruling 3), so he lets go at the top of the page, over open space.
      const holding = async () => (await status(serviceWorker)).props.props.some((p) => p.phase === "carried");
      if (await holding()) {
        await gameCall(serviceWorker, url, "placeWizard", { x: s.para.x + 20, y: 20, hold: true });
        await page.waitForTimeout(300);
        await gameCall(serviceWorker, url, "dropCarried");
        await expect.poll(holding, { timeout: 5000 }).toBe(false);
      }
      // The heading, else the paragraph's first word (a heading already holed or moved by the damage).
      const obj = (await gameCall<string | null>(serviceWorker, url, "grabAt", s.heading))
        ?? (await gameCall<string | null>(serviceWorker, url, "grabAt", { x: s.para.x + 12, y: s.para.y + 10 }));
      const why = async (what: string) => { const st = await status(serviceWorker); skipped.push({ what, props: st.props.props.length, holes: st.props.holes.open, refused: st.props.holes.refused, room: st.props.room, phases: st.props.props.map((p) => p.phase).filter((p) => p !== "resting") }); };
      if (!obj) { await why("no-object"); continue; }
      const phase = async () => (await status(serviceWorker)).props.props.find((p) => p.obj === obj)?.phase;
      try { await expect.poll(phase, { timeout: 3000 }).toBe("carried"); } catch { await why(`not-carried:${await phase()}`); continue; }
      await gameCall(serviceWorker, url, "placeWizard", { x: s.para.x + 20, y: s.para.y + 60 - WIZARD.h });
      await page.waitForTimeout(300);
      await page.keyboard.down("ArrowRight");
      await page.waitForTimeout(60);
      await page.keyboard.up("ArrowRight");
      await page.waitForTimeout(300);
      await page.keyboard.press("KeyE");
      await page.waitForTimeout(1500);
      // Kick about in the wreck.
      for (let k = 0; k < 4; k++) {
        await page.keyboard.down(k % 2 ? "ArrowLeft" : "ArrowRight");
        await page.waitForTimeout(120);
        await page.keyboard.up(k % 2 ? "ArrowLeft" : "ArrowRight");
        await page.keyboard.press("KeyX");
        await page.waitForTimeout(250);
      }
      done.push(s.para);
    }
    const damaged = await status(serviceWorker);
    const damage = { regions: done.length, freed: damaged.props.pieces.freed, cracked: damaged.props.pieces.cracked, holes: damaged.props.holes.open, loose: damaged.props.props.length };

    // 2. Run through the damage: frames per second and the longest gap, then game and pre-paint records.
    const from = { game: damaged.perf.gameFrames.length, layout: damaged.perf.layoutFrames.length };
    const last = done.at(-1) ?? all[0]!.para;
    await gameCall(serviceWorker, url, "placeWizard", { x: last.x + 20, y: last.y + 60 - WIZARD.h });
    await page.waitForTimeout(500);
    await page.keyboard.down("ArrowRight");
    const { framesPerSecond, longestGapMs } = await page.evaluate(
      () => new Promise<{ framesPerSecond: number; longestGapMs: number }>((resolve) => {
        let frames = 0;
        let longestGapMs = 0;
        const start = performance.now();
        let lastT = start;
        const tick = (now: number) => {
          frames++;
          longestGapMs = Math.max(longestGapMs, now - lastT);
          lastT = now;
          const elapsed = performance.now() - start;
          if (elapsed < 2000) requestAnimationFrame(tick);
          else resolve({ framesPerSecond: (frames * 1000) / elapsed, longestGapMs });
        };
        requestAnimationFrame(tick);
      }),
    );
    await page.keyboard.up("ArrowRight");
    for (let round = 0; round < 120; round++) {
      if ((await status(serviceWorker)).perf.gameFrames.length - from.game >= MIN_FRAMES) break;
      const region = done[round % Math.max(1, done.length)];
      if (region && round % 4 === 0) await gameCall(serviceWorker, url, "placeWizard", { x: region.x + 20, y: region.y + 60 - WIZARD.h });
      const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
      await page.keyboard.down(key);
      await page.keyboard.press("Space");
      await page.waitForTimeout(500);
      await page.keyboard.up(key);
    }
    const { perf } = await status(serviceWorker);
    const g = perf.gameFrames.slice(from.game);
    const pre = perf.layoutFrames.slice(from.layout);
    const measured = {
      fps: +framesPerSecond.toFixed(1),
      gapMs: Math.round(longestGapMs),
      gameP95: +pct(g, 0.95).toFixed(2),
      prePaintP95: +pct(pre, 0.95).toFixed(2),
      playableMs: Math.round(playableMs),
      frames: g.length,
    };
    const meets = {
      fps: measured.fps >= TARGETS.fps, gapMs: measured.gapMs <= TARGETS.gapMs, gameP95: measured.gameP95 <= TARGETS.gameP95,
      prePaintP95: measured.prePaintP95 <= TARGETS.prePaintP95, playableMs: measured.playableMs <= TARGETS.playableMs,
    };
    info.annotations.push({ type: "large-page", description: JSON.stringify({ name, damage, measured, meets, skipped, sections: all.length, picks: picks.length }) });
    console.log(`${name}: ${JSON.stringify({ damage, measured, meets })}`);
    expect(done.length, "damage in several regions down the page").toBeGreaterThanOrEqual(5);
    expect(g.length).toBeGreaterThanOrEqual(MIN_FRAMES);
    await toggleGame(serviceWorker, url);
  });
}
