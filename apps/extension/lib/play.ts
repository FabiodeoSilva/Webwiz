// Play (extension doc, Sections 5.5, 5.6, 5.10 and 5.11): the game loop that
// joins the layout scan, the sim, input, drawing and the camera.
//
// - Each animation frame: scan within its budget; run fixed 1/60 s steps (at most
//   5); draw the wizard between the last two steps; let the camera nudge.
// - The sim starts once the first scan is complete (under a second on the longest
//   fixture), so the wizard never falls through platforms not scanned yet.
// - Rescans: a layout change (resize, zoom, images, fonts, the page's appearance
//   classes) re-measures the same blocks; a content change re-reads the text
//   first. Either way the old level stays in play until the new one is complete,
//   then the wizard is put back on the same character (or, after a content
//   change, where it was, to land again: block numbers may have shifted).
// - Pauses while the tab is hidden; keys are released when the window loses focus.
import { createScanner, type Scanner } from "@webwiz/adapters";
import type { PlatformDensity, Tuning } from "@webwiz/content";
import { DEFAULT_BINDINGS } from "@webwiz/content";
import { createCommandLog } from "@webwiz/effects";
import type { Disposables } from "@webwiz/platform";
import { initialCamera, planCamera, type ScreenLayer } from "@webwiz/render";
import { FIXED_DT, buildLevel, createWorld, fixedSteps, reanchor, step, type Level, type World } from "@webwiz/sim";
import { createKeyInput, isTyping } from "./input";

/** Layout scanning per frame (Section 9: scanning ≤ 2 ms). */
export const SCAN_BUDGET_MS = 2;
/** Rescan triggers settle for this long before a rescan starts. */
const RESCAN_DEBOUNCE_MS = 150;
/** A scroll this soon after the player's own scroll input (wheel, touch, keys, scrollbar) is theirs. */
const USER_SCROLL_MS = 1000;
/** Keys that scroll the page and that the game doesn't bind. */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);

export type PlayOptions = {
  doc: Document;
  win: Window;
  root: Element;
  tuning: Tuning;
  spawn: { x: number; y: number };
  disposables: Disposables;
  screen: ScreenLayer;
  /** Draws the wizard at a document position. */
  draw(x: number, y: number): void;
  /** Runs one frame's work; a crash in it ends the game. */
  guard(work: () => void): void;
};

export type PlayStatus = {
  wizard: { x: number; y: number; onGround: boolean; ground: string | null };
  steps: number;
  camera: "attached" | "detached";
  scan: { density: PlatformDensity; scanned: number; total: number; maxStepMs: number };
  playing: boolean;
  /** Section 9 checks: summon → playable, and the longest frame of engine plus drawing plus camera. */
  perf: { playableAfterMs: number | null; maxFrameMs: number };
};

export const startPlay = (o: PlayOptions) => {
  const { doc, win, disposables } = o;
  let tuning = o.tuning;
  const makeScanner = (density: PlatformDensity): Scanner =>
    createScanner({ doc, win, root: o.root, density, now: () => win.performance.now() });

  let scanner = makeScanner(tuning.density);
  let scanning = true;
  /** What the rescan in progress was for: a content change re-reads the text, so anchors don't carry over. */
  let renormalized = false;
  let world: World | null = null;
  const input = createKeyInput(DEFAULT_BINDINGS);
  const log = createCommandLog();
  let frameNo = 0;
  let accumulator = 0;
  let last: number | null = null;
  let prev = { x: o.spawn.x, y: o.spawn.y };
  let camera = initialCamera;
  let recenter = false;
  let userScrolled = false;
  let userInputAt = Number.NEGATIVE_INFINITY;
  let raf = 0;
  const startedAt = win.performance.now();
  let playableAfterMs: number | null = null;
  let maxFrameMs = 0;
  const reducedMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const swapIn = (level: Level) => {
    if (!world) {
      world = createWorld(level, tuning, o.spawn);
      playableAfterMs = win.performance.now() - startedAt;
      return;
    }
    if (renormalized) {
      world.level = level;
      world.wizard.anchor = null;
      world.wizard.onGround = false;
      world.wizard.ground = null;
    } else {
      reanchor(world, level);
    }
  };

  const scanWork = () => {
    if (!scanning) return;
    if (!scanner.step(SCAN_BUDGET_MS)) return;
    scanning = false;
    swapIn(buildLevel(scanner.levelInput()));
    renormalized = false;
  };

  const simWork = (elapsed: number) => {
    if (!world) return;
    const plan = fixedSteps(accumulator, elapsed);
    accumulator = plan.accumulator;
    for (let i = 0; i < plan.steps; i++) {
      const commands = i === 0 ? input.drain() : [];
      for (const c of commands) log.push(frameNo, c);
      prev = { x: world.wizard.x, y: world.wizard.y };
      step(world, commands, FIXED_DT);
      frameNo++;
    }
    const w = world.wizard;
    o.draw(prev.x + (w.x - prev.x) * plan.alpha, prev.y + (w.y - prev.y) * plan.alpha);
  };

  const cameraWork = () => {
    if (!world) return;
    const now = win.performance.now();
    const w = world.wizard;
    const result = planCamera(camera, {
      wizard: { x: w.x, y: w.y, w: w.w, h: w.h },
      view: { scrollX: win.scrollX, scrollY: win.scrollY, width: win.innerWidth, height: win.innerHeight },
      doc: { width: world.level.width, height: world.level.height },
      now,
      userScrolled,
      reducedMotion,
      recenter,
    });
    camera = result.state;
    recenter = false;
    userScrolled = false;
    if (result.scrollTo) win.scrollTo(result.scrollTo);
    o.screen.pointTo(result.arrow);
  };

  const frame = (t: number) => {
    o.guard(() => {
      const elapsed = last === null ? 0 : (t - last) / 1000;
      last = t;
      scanWork();
      const t0 = win.performance.now();
      simWork(elapsed);
      cameraWork();
      if (world) maxFrameMs = Math.max(maxFrameMs, win.performance.now() - t0);
      raf = win.requestAnimationFrame(frame);
    });
  };
  const resume = () => {
    win.cancelAnimationFrame(raf);
    last = null;
    raf = win.requestAnimationFrame(frame);
  };
  disposables.add(() => win.cancelAnimationFrame(raf));
  o.draw(o.spawn.x, o.spawn.y);
  resume();

  // Input (Section 5.11): bound keys are ours, unless focus is in a text field or a
  // browser shortcut is meant (Ctrl, Alt, Meta). Key-ups always count, so nothing sticks.
  const onKey = (down: boolean) => (event: Event) => {
    const e = event as KeyboardEvent;
    if (down && (e.ctrlKey || e.altKey || e.metaKey || e.isComposing || isTyping(doc.activeElement))) return;
    const action = input.key(e.code, down);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    if (down && action === "recenter") recenter = true;
  };
  disposables.listen(win, "keydown", onKey(true), { capture: true });
  disposables.listen(win, "keyup", onKey(false), { capture: true });
  disposables.listen(win, "blur", () => input.releaseAll());
  disposables.listen(doc, "visibilitychange", () => {
    input.releaseAll();
    if (doc.visibilityState === "hidden") win.cancelAnimationFrame(raf);
    else resume();
  });
  // Only the player's own scrolling detaches the camera: not ours, and not the
  // browser's (scroll anchoring moves the page when content above changes size).
  const userInput = () => {
    userInputAt = win.performance.now();
  };
  disposables.listen(win, "wheel", userInput, { passive: true, capture: true });
  disposables.listen(win, "touchmove", userInput, { passive: true, capture: true });
  disposables.listen(win, "keydown", (e) => {
    if (SCROLL_KEYS.has((e as KeyboardEvent).code)) userInput();
  }, { capture: true });
  disposables.listen(win, "pointerdown", (e) => {
    if ((e as PointerEvent).clientX >= doc.documentElement.clientWidth) userInput(); // the scrollbar
  }, { passive: true, capture: true });
  disposables.listen(win, "scroll", () => {
    if (win.performance.now() - userInputAt < USER_SCROLL_MS) userScrolled = true;
  }, { passive: true });

  // Rescans (Section 5.5).
  let pending: "layout" | "content" | null = null;
  let timer = 0;
  const requestRescan = (kind: "layout" | "content") => {
    pending = pending === "content" ? "content" : kind;
    if (kind === "content") scanning = false; // the scan's text nodes may be stale: stop reading them now
    win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      if (pending === "content") {
        scanner = makeScanner(tuning.density);
        renormalized = true;
      } else {
        scanner.rescan();
      }
      pending = null;
      scanning = true;
    }, RESCAN_DEBOUNCE_MS);
  };
  disposables.add(() => win.clearTimeout(timer));
  disposables.listen(win, "resize", () => requestRescan("layout"));
  disposables.listen(o.root, "load", () => requestRescan("layout"), { capture: true }); // images
  if (doc.fonts) disposables.listen(doc.fonts, "loadingdone", () => requestRescan("layout"));
  let firstResize = true;
  const resizes = new ResizeObserver(() => {
    if (firstResize) firstResize = false; // fires once on observe
    else requestRescan("layout");
  });
  resizes.observe(o.root);
  disposables.add(() => resizes.disconnect());
  const appearance = new MutationObserver(() => requestRescan("layout"));
  appearance.observe(doc.documentElement, { attributes: true, attributeFilter: ["class"] });
  disposables.add(() => appearance.disconnect());
  const content = new MutationObserver(() => requestRescan("content"));
  content.observe(o.root, { childList: true, subtree: true, characterData: true });
  disposables.add(() => content.disconnect());

  return {
    status: (): PlayStatus => ({
      wizard: world
        ? { x: world.wizard.x, y: world.wizard.y, onGround: world.wizard.onGround, ground: world.wizard.ground?.kind ?? null }
        : { x: o.spawn.x, y: o.spawn.y, onGround: false, ground: null },
      steps: frameNo,
      camera: camera.mode,
      scan: { density: scanner.density, ...scanner.progress },
      playing: world !== null,
      perf: { playableAfterMs, maxFrameMs },
    }),
    level: () => scanner.levelInput(),
    setDensity: (density: PlatformDensity) => {
      tuning = { ...tuning, density };
      if (world) world.tuning = tuning;
      scanner.setDensity(density);
      scanning = true;
    },
    commandLog: () => log.entries(),
  };
};

export type Play = ReturnType<typeof startPlay>;
