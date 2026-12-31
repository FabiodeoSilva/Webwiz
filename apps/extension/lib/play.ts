// Play (extension doc, Sections 5.5, 5.6, 5.10 and 5.11): the game loop that
// joins the layout scan, the sim, input, drawing and the camera.
//
// - Each animation frame: scan within its budget; run fixed 1/60 s steps (at most
//   5); draw the wizard between the last two steps; let the camera follow.
// - The sim starts once the first scan is complete (under a second on the longest
//   fixture), so the wizard never falls through platforms not scanned yet.
// - Rescans: a layout change (resize, zoom, images, fonts, the page's appearance
//   classes) re-measures the same blocks; a content change re-reads the text
//   first. Either way the old level stays in play until the new one is complete,
//   then the wizard is put back on the same character (or, after a content
//   change, where it was, to land again: block numbers may have shifted).
// - Pauses while the tab is hidden, and while the pause menu is open (the loop
//   stops and input is freed); keys are released when the window loses focus.
import { createInk, createPageScanner, domInk, elementAtPath, structuralPath, type InkCache, type PageScanner } from "@webwiz/adapters";
import type { PlatformDensity, Tuning } from "@webwiz/content";
import { DEFAULT_BINDINGS, DEFAULT_JAY_BODY, DEFAULT_JAY_MATTER, INK_TRIM_MIN_PX, type JayMatter } from "@webwiz/content";
import { createCommandLog } from "@webwiz/effects";
import { seededRng, type BlockRef, type ElementRef } from "@webwiz/protocol";
import type { Disposables } from "@webwiz/platform";
import { CAMERA_TUNING, type CameraTuning, CLIMB_MS, type CombatFrame, climbOffset, IMPACT_SECONDS, initialCamera, jayBody, planCamera, startClimb, WIZARD_SIZE, type Climb, type JayInput, type ScreenLayer, type Strain, type StrainMark, type WizardPose } from "@webwiz/render";
import { sameLayout } from "./same-layout";
import { FIXED_DT, carryLoad, createDropWatch, createJayState, stepJay, type JayState, createLandingJudge, resetDrop, createMelee, cancelMelee, kickRecord, watchDrop, meleePoint, meleePoseProgress, stepCombat, canMelee, buildLevel, createSwarm, createWorld, detach, jayBodyOf, loadOf, fixedSteps, groundOf, heightOf, onGround, reanchor, resetSwarm, step, type Bug, type Level, type Spider, type Swarm, type World } from "@webwiz/sim";
import { browserOrImeKey, createKeyInput, keyOrigin, nativeControl, nativeControlKey, typingEvent } from "./input";
import type { ContextHint } from "./controls";
import { floorProbe } from "./floor-probe";
import { createViewportProbe } from "./viewport-probe";
import { chooseLayoutLane, type LayoutAction } from "./layout-lane";
import { createCssomWatch } from "./cssom-watch";
export { floorProbe } from "./floor-probe";
import type { Props, PropsStatus } from "./props";
import type { LinkTravel, LinkTravelStatus } from "./links";
import type { HitReactions, ReactionsStatus } from "./reactions";
import type { Targeting, TargetingStatus } from "./targeting";

/**
 * Scanning per frame (Section 9; ruling 4 on the week 2 report): up to 8 ms a
 * frame before the game is playable, 2 ms during play. The unit of work is a
 * line, so a frame overruns its budget by one line at most.
 */
export const SCAN_BUDGET_MS = { loading: 8, playing: 2 } as const;
/** Scan frame times kept for the budget check, per phase. */
const MAX_FRAME_RECORDS = 20_000;
/** Rescan triggers settle for this long before a rescan starts. */
const RESCAN_DEBOUNCE_MS = 150;
/** Restarts of the scan are at least this far apart (liveness: a trigger storm can't starve it). */
const MIN_RESTART_GAP_MS = 500;
/** B3: a refused lift strains at least this long, so a click shows it too. */
const STRAIN_LIFT_MS = 200;
/** The solver touches a pushed body only in the steps he moves, so his lean outlasts a gap this long. */
const PUSH_GRACE_STEPS = 6;
/**
 * He pushes something this step (the lab's push readings and his lean): a capped push holds
 * (ADR-029 decision 6, amended), or, on the ground, he faces a body beside him and walks into it or strains against it.
 */
export const pushingNow = (world: World): boolean => {
  const w = world.wizard;
  if (w.contact.kind !== "ground") return false;
  if (world.pushing) return true;
  const into = world.straining.length > 0 || w.vx * w.facing > 0;
  return into && world.contacts.some((c) => c.state !== "held" && Math.abs(c.normal.x) >= Math.abs(c.normal.y) && w.facing * -c.normal.x > 0);
};
/** A scroll this soon after the player's own scroll input (wheel, touch, keys, scrollbar) is theirs. */
const USER_SCROLL_MS = 1000;
/** Keys that scroll the page and that the game doesn't bind. */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);

/**
 * Play frames per frame-time sample: about 10 s at 60 fps. Each window sends its
 * slowest frame's bucket (the closed list's `frame_ms_bucket`), so a session of a
 * few minutes sends a few dozen samples, and a stutter is never averaged away.
 */
export const FRAME_SAMPLE_WINDOW = 600;

export type PlayOptions = {
  doc: Document;
  win: Window;
  root: Element;
  tuning: Tuning;
  spawn: { x: number; y: number };
  disposables: Disposables;
  screen: ScreenLayer;
  /**
   * Draws the wizard at a document position (its box is w × h), in a pose (B2-06). `dt`, when given,
   * is the game's time since the last frame, s (the lab's slowed or stopped time); otherwise the page's.
   */
  draw(x: number, y: number, w: number, h: number, pose: WizardPose, look: JayInput | null, dt?: number, tilt?: number): { x: number; y: number } | void;
  /** Where a throw aims: the pointer if the mouse moved lately, else null (forward). */
  aim(): { x: number; y: number } | null;
  /** Runs one frame's work; a crash in it ends the game. */
  guard(work: () => void): void;
  /** Grab, carry, throw and heal (Section 5.8). */
  props: Props;
  partitionFrames?: boolean;
  /** The selected target, the one outline and inspect (Section 5.11). */
  targeting: Targeting;
  reactions: HitReactions;
  /** P2 B3: draws what strains, against his push or in his hand; absent (some tests), nothing strains visibly. */
  strain?: Strain;
  /** M3 combat prototype: draws the bugs, spiders and hearts each frame, and says "Bugged out!"; absent, no foes. */
  combat?: {
    draw(frame: CombatFrame): void;
    buggedOut(): void;
  };
  /** Interact: the touched link (M1 PR H). */
  links: LinkTravel;
  /** Elements in the document layer now (ADR-021, decision 10: at most 100 while playing). */
  layerElements(): number;
  /** The slowest game frame of each window of FRAME_SAMPLE_WINDOW play frames (stats, M1 PR I). */
  sampleFrame?(ms: number): void;
  /** Each play frame, after the steps and the camera, with the frame's time (S12: record the run, draw an echo). */
  ghost?(t: number, world: World): void;
  /** Discard pending mouse gestures when input ownership changes (no page reads). */
  cancelGestures?(): void;
  /** The keys card (ADR-025): K opens or closes it while playing, without pausing. */
  keysCard?: { toggle(): void; shown(): boolean; context?(kind: ContextHint | null): void };
};

export type RescanTrigger = "resize" | "rootResize" | "image" | "fonts" | "appearance" | "content";

export type PlayStatus = {
  /** `hanging`: from a ledge (ADR-025, B2); `contact`: decision 4's contact kind. */
  wizard: { x: number; y: number; onGround: boolean; ground: string | null; hanging: boolean; contact: string };
  steps: number;
  camera: "attached" | "detached";
  /** `restStarted`: the article is scanned and the rest of the page has begun (ADR-024, decision 6).
   *  `complete`: both are scanned and the level in play holds everything. */
  scan: { density: PlatformDensity; scanned: number; total: number; maxStepMs: number; restStarted: boolean; complete: boolean };
  playing: boolean;
  /** The pause menu stopped the loop (M1 PR F). */
  paused: boolean;
  /** The page is in the back/forward cache, or back and waiting for the Store (M2 N1). */
  parked: boolean;
  /** Waiting at the edge of the scanned part of the page (ruling 3). */
  held: boolean;
  /** The first scan is still adding to the level in play. */
  growing: boolean;
  /** Key presses the game took as its own (a bound key, not typing): tests check keys meant for something else never land here. */
  keysTaken: number;
  /** The keys card is open (ADR-025). */
  keysCard: boolean;
  /** The movement values in use (the S1 tuning panel changes them). */
  tuning: Tuning;
  /** ADR-029's six values in use (the playtest panel changes them). */
  matter: JayMatter;
  /** Rescan requests by trigger, and how many times a scan was restarted (ruling 3 stall watch). */
  rescans: { requested: Partial<Record<RescanTrigger, number>>; restarts: number };
  /** Section 9 checks: summon → playable, and the longest frame of engine plus drawing plus camera. */
  perf: {
    playableAfterMs: number | null;
    maxFrameMs: number;
    /** The last game frame's work, ms: the lab's meter. */
    lastFrameMs: number;
    scannerBuildMs: number;
    /** How long each frame's scan took, in ms, before playable and during play (the ruling 4 budget check). */
    scanFrames: { loading: number[]; playing: number[] };
    /** The most work the scan did in one frame, per phase: units and layout reads (ADR-017). */
    maxScanWork: {
      loading: { units: number; layoutReads: number; elementsWalked: number };
      playing: { units: number; layoutReads: number; elementsWalked: number };
    };
    /** ADR-019 amendment 1: all the scan's work before playable, summed (its units are gated per fixture). */
    scanBeforePlayable: { units: number; layoutReads: number; elementsWalked: number; frames: number };
    /** ADR-019: engine + drawing + camera time of each play frame, and the most sim steps and document-layer writes in one frame. */
    gameFrames: number[];
    /** Full pre-paint layout-phase callback cost, separate from the game and scan budgets. */
    layoutFrames: number[];
    maxGameWork: { steps: number; draws: number };
  };
  props: PropsStatus;
  /** M3 combat prototype: bugs alive, hearts left, and whether he is safe after a hit. */
  combat: { bugs: number; spiders: number; hearts: number; safe: boolean; buggedOuts: number };
  targeting: TargetingStatus;
  reactions: ReactionsStatus;
  /** P2 B3: what strains now, by id ("lift" for a refused lift, "prop:N" for a body he pushes), and how strongly. */
  strain: { id: string; level: number }[];
  links: LinkTravelStatus;
  /** The document layer's element count now and the most seen while playing (ADR-021, decision 10). */
  layer: { elements: number; maxElements: number };
};

export const startPlay = (o: PlayOptions) => {
  const { doc, win, disposables } = o;
  let tuning = o.tuning;
  let matter: JayMatter = DEFAULT_JAY_MATTER; // ADR-029's six (the playtest panel can change them)
  // The whole page (ADR-024, decision 6): the article first, the rest of the body once playable.
  // Big text on its ink (Section 5.5, amended): one canvas measure for the game; none without OffscreenCanvas.
  const inkMeasure = domInk(win);
  const inkCache: InkCache = new Map();
  const makeInk = inkMeasure ? () => createInk(inkMeasure, { minPx: INK_TRIM_MIN_PX, cache: inkCache }) : undefined;
  const makeScanner = (density: PlatformDensity): PageScanner =>
    createPageScanner({ doc, win, root: o.root, body: doc.body, density, partitionFrames: o.partitionFrames, now: () => win.performance.now(), ...(makeInk ? { makeInk } : {}) });

  const ctorStart = win.performance.now();
  let scanner = makeScanner(tuning.density);
  /** Structural paths of the rest of the page's block elements, read once each (DOM only, no layout). */
  const paths = new WeakMap<Element, string | null>();
  const scannerBuildMs = win.performance.now() - ctorStart;
  let scanning = true;
  /**
   * The first scan grows the level in play (ruling 3 on the week 2 report): play
   * starts once the viewport and one screen above and below are measured, and the
   * rest joins block by block, nearest the wizard first. Later rescans keep the old
   * level in play until the new one is complete.
   */
  let growing = true;
  /** A rescan's level waits to replace the one in play until it covers enough to play on. */
  let swapPending = false;
  let focusY: number | null = null;
  let held = false;
  let keysTaken = 0;
  /** What the rescan in progress was for: a content change re-reads the text, so anchors don't carry over. */
  let renormalized = false;
  let contentChanged = false;
  let world: World | null = null;
  const input = createKeyInput(DEFAULT_BINDINGS);
  // P2 B3: what strains this step. A push strain lasts while the sim holds it (world.straining,
  // keyed as his contacts are); a refused lift while the grab key is down, at least STRAIN_LIFT_MS.
  const strainIds = new Map<string, number>();
  let liftSince = -Infinity;
  const showStrain = (strain: Strain) => {
    if (!world) return;
    for (const c of world.contacts) strainIds.set(c.key, c.id);
    const marks: StrainMark[] = [];
    for (const s of world.straining) {
      const id = strainIds.get(s.key);
      const mark = id === undefined ? null : o.props.strainOf(id);
      if (mark) marks.push(mark);
    }
    if (strainIds.size > 64) for (const key of [...strainIds.keys()].slice(0, strainIds.size - 64)) strainIds.delete(key);
    const now = win.performance.now(), lift = o.props.heavyStrain();
    if (lift && liftSince === -Infinity) liftSince = now;
    if (lift && !input.holding("grab") && now - liftSince >= STRAIN_LIFT_MS) { o.props.letGoHeavy(); liftSince = -Infinity; }
    else if (lift) marks.push(lift);
    strain.set(marks);
  };
  const log = createCommandLog();
  let frameNo = 0;
  // The lab's per-step trace (playtest builds): Jay at every step of the game, not every frame of
  // the screen, so a reading never misses a jump's top between two frames. Read and emptied by the lab.
  const TRACE_MAX = 600;
  const trace: { step: number; x: number; y: number; w: number; h: number; vx: number; pushing: boolean; onGround: boolean; contact: "ground" | "wall" | "ledge" | "air" }[] = [];
  let accumulator = 0;
  let last: number | null = null;
  let prev = { x: o.spawn.x, y: o.spawn.y };
  /** A ledge climb being drawn (B2-06): the sim has him on top already; the drawing catches up. */
  let climb: Climb | null = null;
  let hangCorner: { x: number; y: number; side: -1 | 1 } | null = null;
  let camera = initialCamera;
  let recenter = false;
  let userScrolled = false;
  let userInputAt = Number.NEGATIVE_INFINITY;
  let raf = 0;
  const startedAt = win.performance.now();
  let playableAfterMs: number | null = null;
  let maxFrameMs = 0;
  let lastFrameMs = 0;
  /** The most work the scan did in one frame, per phase (ADR-017's hard check). */
  const scanWork_ = { loading: { units: 0, layoutReads: 0, elementsWalked: 0 }, playing: { units: 0, layoutReads: 0, elementsWalked: 0 } };
  /** All the scan's work before playable, summed (ADR-019 amendment 1). */
  const beforePlayable = { units: 0, layoutReads: 0, elementsWalked: 0, frames: 0 };
  /** ADR-019: each play frame's engine + drawing + camera time, and the most sim steps and draws in one frame. */
  const gameFrames: number[] = [];
  const gameWork = { steps: 0, draws: 0 };
  let drawsThisFrame = 0;
  const scanFrames = { loading: [scannerBuildMs] as number[], playing: [] as number[] }; // building the scanner is scan work too
  // ADR-019, proposed follow-up to amendment 3: passive events only mark the viewport
  // stale. The probe's layout-phase callback owns page reads; a queued task after
  // paint does not guarantee clean layout (e.g. an image can finish loading).
  const viewport = { scrollX: win.scrollX, scrollY: win.scrollY, width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio || 1 };
  let viewportStale = false;
  const markViewportStale = () => {
    viewportStale = true;
  };
  const readViewport = () => {
    viewportStale = false;
    viewport.scrollX = win.scrollX;
    viewport.scrollY = win.scrollY;
    viewport.width = win.innerWidth;
    viewport.height = win.innerHeight;
    viewport.dpr = win.devicePixelRatio || 1;
  };
  const reducedMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  /** The level in play: the last complete scan (a rescan in progress has only part of one). */
  let levelInPlay: ReturnType<PageScanner["levelInput"]> | null = null;

  /** Placeholders follow the page after a rescan (measured in the task after the frame). */
  let relayoutProps = false;
  let maxLayerElements = 0;
  /** M3 combat prototype: the bugs and hearts, and the seeded generator that places them. */
  let swarm: Swarm | null = null;
  const melee = createMelee();
  /** How far he has dropped since he left the ground, for a hard landing's strike on the live words (P1). */
  const dropWatch = createDropWatch();
  // ADR-032 spike (preview builds): out of control, his body is the engine's, by the pause menu's switch.
  let jayBodyOn = false;
  const jayState: { current: JayState } = { current: createJayState() };
  // Session-only control discovery. No storage or telemetry.
  const learned = new Set<string>();
  let lastContext: ContextHint | null | undefined;
  let impact: { x: number; y: number; age: number } | null = null;
  /** End-to-end builds: where placeWizard with hold keeps him (document px), or null. */
  let pinned: { x: number; y: number } | null = null;
  let pushLeft = 0;
  const bugRng = seededRng(0x5eed);
  let buggedOuts = 0;
  const swapIn = (level: Level, complete: boolean) => {
    const preserve = complete && !contentChanged && world && sameLayout(world.level, level);
    contentChanged = false;
    if (preserve) {
      // A paint change can still move a range inside an unchanged line.
      // Refresh targeting and masks without healing debris or resetting combat.
      if (renormalized) o.props.textChanged();
      o.targeting.invalidate();
      relayoutProps = true;
      return;
    }
    o.props.setLevel(level);
    o.targeting.invalidate();
    if (!world) {
      world = createWorld(level, tuning, o.spawn);
      world.matter = matter;
      // Landings judged before they resolve (P1, L6): a strike on the line under his feet, whose holes open in the same call.
      const pt = o.props.pieceTuning();
      if (pt) world.judge = createLandingJudge({ world, physics: { strike: (r) => o.props.strike(r) }, watch: dropWatch, pieces: pt, wordDensity: o.props.wordDensity(), onLoose: () => {} });
      swarm = createSwarm(tuning);
      playableAfterMs = win.performance.now() - startedAt;
      return;
    }
    relayoutProps = true;
    climb = null;
    hangCorner = null;
    o.links.cancelKick();
    cancelMelee(melee);
    impact = null;
    if (renormalized) o.props.textChanged();
    if (swarm) { swarm.bugs = []; swarm.spiders = []; } // IDs belong to the old level
    resetDrop(dropWatch); // a new level's coordinates: the fall starts again from here
    if (renormalized) {
      world.level = level;
      detach(world.wizard); // the text moved: air, every contact and lock cleared (ADR-025, decision 4)
    } else {
      reanchor(world, level);
    }
  };

  /** The viewport plus one screen above and below is measured: enough to play. */
  const enoughToPlay = (): boolean => {
    const band = scanner.band();
    const h = viewport.height;
    return band !== null && band.top <= viewport.scrollY - h && band.bottom >= viewport.scrollY + 2 * h;
  };

  const layoutFrames: number[] = [];
  // Measure the scanner first; keep any level swap (which can close holes and write
  // styles) until all other background measurements are done.
  const scanWork = (): (() => void) | undefined => {
    if (!scanning) return;
    const phase = world ? "playing" : "loading";
    const t0 = win.performance.now();
    // Before playable, the frame's scan stops as soon as enough is measured to play.
    const done = scanner.step(SCAN_BUDGET_MS[phase], phase, growing && !world ? enoughToPlay : undefined);
    const work = scanner.lastWork;
    const most = scanWork_[phase];
    scanWork_[phase] = {
      units: Math.max(most.units, work.units),
      layoutReads: Math.max(most.layoutReads, work.layoutReads),
      elementsWalked: Math.max(most.elementsWalked, work.elementsWalked),
    };
    if (phase === "loading") {
      beforePlayable.units += work.units;
      beforePlayable.layoutReads += work.layoutReads;
      beforePlayable.elementsWalked += work.elementsWalked;
      beforePlayable.frames++;
    }
    if (scanFrames[phase].length < MAX_FRAME_RECORDS) scanFrames[phase].push(win.performance.now() - t0);
    // band() and levelInput() themselves can read geometry (scroll, page size,
    // computed font size). Capture them now, not in the publication closure.
    const willSwap = growing ? (!world || swapPending) && (done || enoughToPlay()) : done;
    const snapshot = willSwap || done ? scanner.levelInput() : null;
    return () => {
      if (growing) {
        if (willSwap) {
          scanner.takeNew(); // already in the level built now
          scanner.takeNewSolids();
          swapIn(buildLevel(snapshot!), done);
          swapPending = false;
          renormalized = false;
        } else if (world && !swapPending) {
          const fresh = scanner.takeNew();
          if (fresh.length > 0) world.level.addPlatforms(fresh);
          const solids = scanner.takeNewSolids(); // the rest of the page's, once its boxes are read
          if (solids.length > 0) world.level.addSolids(solids);
        }
        if (!done) return;
        growing = false;
        scanning = false;
        levelInPlay = snapshot!;
        return;
      }
      if (!done) return;
      scanning = false;
      levelInPlay = snapshot!;
      swapIn(buildLevel(levelInPlay), true);
      renormalized = false;
    };
  };

  const simWork = (elapsed: number) => {
    if (!world) return;
    if (swapPending && focusY === null) {
      focusY = world.wizard.y + world.wizard.h / 2; // a rescan measures around the wizard first
      scanner.setFocus(focusY);
    }
    if (growing && !swapPending) {
      // The frontier stays ahead of the wizard; a wizard that reaches unscanned
      // space waits there until the scan catches up. (Before a rescan's level
      // replaces the old one, the wizard plays on the old one.)
      const w = world.wizard;
      const cy = w.y + w.h / 2;
      if (focusY === null || Math.abs(cy - focusY) > viewport.height / 4) {
        focusY = cy;
        scanner.setFocus(cy);
      }
      const band = scanner.band();
      held = band !== null && (w.y < band.top || w.y + w.h > band.bottom);
      if (held) {
        accumulator = 0;
        return;
      }
    } else {
      held = false;
    }
    const plan = fixedSteps(accumulator, elapsed);
    accumulator = plan.accumulator;
    gameWork.steps = Math.max(gameWork.steps, plan.steps);
    for (let i = 0; i < plan.steps; i++) {
      const commands = i === 0 ? input.drain() : [];
      for (const c of commands) log.push(frameNo, c);
      prev = { x: world.wizard.x, y: world.wizard.y };
      const beforeWizard = { ...prev, w: world.wizard.w, h: world.wizard.h };
      const grabbed = commands.some((c) => c.t === "grab");
      // Planck steps the props first, with his weight on what he stood on (ADR-029, decision 5);
      // the controller then reads this step's prop surfaces (ADR-023, decision 3).
      world.heldKg = o.props.heldMassKg(); // what he carries slows him and weighs on his support (ADR-029 point 10)
      o.props.bear(loadOf(world, matter.jayMassKg));
      o.props.setJay(jayBodyOf(world.wizard));
      o.props.setKick(world.wizard, melee);
      o.props.step(world.wizard, o.aim);
      world.surfaces = o.props.surfaces();
      world.contacts = o.props.jayContacts();
      // Fields beyond gravity push him as the solver's report does (P2 A5; none until spells).
      const field = o.props.fieldAt(world.wizard.x + world.wizard.w / 2, world.wizard.y + world.wizard.h / 2);
      if (field) world.field = field;
      else delete world.field;
      world.wizard.hands = o.props.handsBusy() ? "carrying" : "empty"; // read from props (ADR-025, decision 4)
      const before = world.wizard.contact;
      const hung = before.kind === "ledge";
      if (before.kind === "ledge") hangCorner = { x: before.corner.x, y: before.corner.y, side: before.side };
      const jayBody = __PHYSICS_PREVIEW__ && jayBodyOn ? o.props.jayBody() : null;
      if (jayBody) stepJay({ world, physics: jayBody, state: jayState, matter, body: DEFAULT_JAY_BODY, watch: dropWatch }, commands, FIXED_DT);
      else step(world, commands, FIXED_DT); // knock events: the reactions hook up in a later step
      // End-to-end builds: a wizard placed with hold stays where he was put, in the air, until placed again.
      if (import.meta.env.MODE === "e2e" && pinned) {
        Object.assign(world.wizard, { x: pinned.x, y: pinned.y, vx: 0, vy: 0 });
        detach(world.wizard);
      }
      pushLeft = pushingNow(world) ? PUSH_GRACE_STEPS : Math.max(0, pushLeft - 1);
      if (o.strain) showStrain(o.strain);
      watchDrop(dropWatch, world.wizard);
      const pieceTuning = o.props.pieceTuning();
      if (hung && world.wizard.contact.kind === "ground") climb = startClimb(prev, world.wizard, simNow());
      else if (climb && (world.wizard.contact.kind !== "ground" || Math.abs(world.wizard.vx) > 10 || Math.abs(world.wizard.vy) > 10)) climb = null;
      if (grabbed) o.props.press(world.wizard, { kind: "grab", at: o.targeting.grabPoint(), aim: o.aim() });
      o.reactions.queue(o.props.takeHits(), world.level);
      if (swarm && o.combat) {
        if (impact) { impact.age += FIXED_DT; if (impact.age >= IMPACT_SECONDS) impact = null; }
        const view = { x: viewport.scrollX, y: viewport.scrollY, w: viewport.width, h: viewport.height };
        const combat = stepCombat(world, swarm, melee, commands, beforeWizard, view, bugRng, FIXED_DT, o.props.hitters(), !o.links.kickBusy() && climb === null);
        if (melee.active?.tick === 1 || combat.impact) learned.add("kick");
        if (combat.impact) impact = { x: combat.impact.x, y: combat.impact.y, age: 0 };
        for (const e of combat.events) {
          if (e.t === "hurt") { cancelMelee(melee); o.links.cancelKick(); }
          if (e.t === "buggedOut") {
            // Respawn on the same page with full hearts: nothing saved, the bag and the hand untouched.
            o.combat.buggedOut();
            buggedOuts++;
            detach(world.wizard);
            Object.assign(world.wizard, { x: o.spawn.x, y: o.spawn.y, vx: 0, vy: 0 });
            prev = { x: o.spawn.x, y: o.spawn.y };
            resetDrop(dropWatch); // nor is a respawn
            climb = null;
            hangCorner = null;
            o.links.cancelKick();
            cancelMelee(melee);
            impact = null;
            resetSwarm(swarm, tuning);
          }
        }
      }
      // The kick's boot on the live words (P1): once per kick, at its first active tick.
      const kick = pieceTuning ? kickRecord(world.wizard, melee, pieceTuning) : null;
      if (kick) {
        const result = o.props.strike(kick);
        // The existing short combat spark now follows a real physical hit,
        // not just an enemy hit. No spark for a missed kick.
        if ((result.hit === "piece" || result.hit === "prop") &&
            Math.hypot(result.impulse.x,result.impulse.y) > 0) {
          impact = { x:result.at.x, y:result.at.y, age:0 };
        }
      }
      frameNo++;
      if (import.meta.env.MODE === "playtest") {
        trace.push({ step: frameNo, x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h, vx: world.wizard.vx, pushing: pushingNow(world), onGround: onGround(world.wizard), contact: world.wizard.contact.kind });
        if (trace.length > TRACE_MAX) trace.shift();
      }
    }
    const w = world.wizard;
    const now = simNow();
    const off = climbOffset(climb, now);
    if (off.x === 0 && off.y === 0) climb = null;
    // A climb draws from the hang, not between steps: the step that climbed is already in prev.
    drawn = climb ? { x: w.x + off.x, y: w.y + off.y } : { x: prev.x + (w.x - prev.x) * plan.alpha, y: prev.y + (w.y - prev.y) * plan.alpha };
    const pose = climb ? "climb" : w.contact.kind === "ledge" ? "hang" : w.locomotion === "slide" ? "slide" : w.posture === "crouch" ? "crouch" : "stand";
    const c = w.contact;
    if (c.kind === "ledge") hangCorner = { x: c.corner.x, y: c.corner.y, side: c.side };
    // The ledge he hangs from or climbs over, from his feet: dx toward his side, dy up.
    const corner = c.kind === "ledge" || climb ? hangCorner : null;
    const seen = o.targeting.lookAt();
    const portal = o.links.kickFrame(w);
    const attack = melee.active;
    const kick = portal ?? (attack ? { point: meleePoint(w, attack.facing), facing: attack.facing, progress: meleePoseProgress(attack) } : null);
    const look: JayInput = {
      contact: c.kind,
      side: corner ? corner.side : c.kind === "wall" || c.kind === "ledge" ? c.side : 0,
      vx: w.vx,
      vy: w.vy,
      facing: w.facing,
      posture: w.posture,
      locomotion: w.locomotion,
      carrying: w.hands === "carrying",
      pushing: pushLeft > 0,
      load: carryLoad(world.heldKg ?? 0, world.matter),
      airJumpsLeft: w.airJumpsLeft,
      dropping: w.droppingThrough !== null || w.droppingProp !== null,
      climb: climb ? Math.min(1, Math.max(0, (now - climb.start) / CLIMB_MS)) : null,
      ledge: corner ? { dx: (corner.x - (drawn.x + w.w / 2)) * corner.side, dy: drawn.y + w.h - corner.y } : null,
      floor: floorProbe(world.level, world.surfaces, drawn.x + w.w / 2, drawn.y + w.h, {
        grounded: c.kind === "ground",
        ...(c.kind === "ground" && c.surface.kind === "platform" ? { supportPlatform: c.surface.id } : {}),
        droppingPlatform: w.droppingThrough, droppingProp: w.droppingProp,
        passThroughLines: tuning.density === "C" && w.vy > tuning.fallThroughSpeed,
      }),
      kick: kick ? { dx: kick.point.x - (drawn.x + w.w / 2), dy: kick.point.y - (drawn.y + w.h), progress: kick.progress, facing: kick.facing, spark: portal !== null } : null,
      look: seen ? { dx: seen.x - (drawn.x + w.w / 2), dy: seen.y - (drawn.y + w.h) } : null,
      width: w.w,
    };
    const tilt = jayState.current.mode === "loose" ? jayState.current.angle : 0;
    visualOffset = o.draw(drawn.x, drawn.y, w.w, w.h, pose, look, timeScale === 1 && !stepped ? undefined : drawDt, tilt) ?? { x: 0, y: 0 };
    o.props.draw({ x: drawn.x, y: drawn.y, w: w.w, h: w.h }, { x: viewport.scrollX, y: viewport.scrollY, width: viewport.width, height: viewport.height, dpr: viewport.dpr });
    // One relevant hint at a time, derived from already-known game state.
    // No layout reads, no extra target scans, no key combos.
    if (o.keysCard?.context) {
      const nearFoe = !learned.has("kick") && swarm && canMelee(w) && [...swarm.bugs, ...swarm.spiders].some(f =>
        Math.abs(f.x + f.w / 2 - (w.x + w.w / 2)) <= 100 && Math.abs(f.y + f.h / 2 - (w.y + w.h)) <= 25);
      if (o.props.holdsProp()) learned.add("grab");
      const hint = !learned.has("move") ? "move" : nearFoe && !learned.has("kick") ? "kick"
        : !learned.has("jump") ? "jump" : o.props.holdsProp() && !learned.has("throw") ? "throw"
        : !learned.has("grab") && o.targeting.grabPoint() ? "grab"
        : !learned.has("interact") && o.targeting.selectedIsLink() ? "link" : null;
      if (hint !== lastContext) { lastContext = hint; o.keysCard.context(hint); }
    }
    if (swarm && o.combat) o.combat.draw({ bugs: swarm.bugs, spiders: swarm.spiders, hearts: swarm.hearts, maxHearts: tuning.hearts, safe: swarm.safe > 0, impact });
    drawsThisFrame++;
  };

  /** The camera's scroll for this frame, applied in the task after it. */
  let pendingScroll: { left: number; top: number; behavior: "instant"; from: { x: number; y: number } } | null = null;
  const applyScroll = () => {
    const to = pendingScroll;
    pendingScroll = null;
    if (!to) return;
    // Planned from where the page was last known to be: if something else scrolled it
    // since (a link to a section, a page script), drop this one and plan again from there.
    if (viewport.scrollX !== to.from.x || viewport.scrollY !== to.from.y) return;
    win.scrollTo({ left: to.left, top: to.top, behavior: to.behavior });
    // The next probe confirms the actual clamped position, including foreign scrolls.
    viewport.scrollX = to.left;
    viewport.scrollY = to.top;
    viewportStale = true;
  };
  /** Where the wizard was drawn this frame: the camera follows what the player sees. */
  let drawn: { x: number; y: number } | null = null;
  /** The camera's values (playtest builds: the lab's Settings sheet); the shipped ones until changed. */
  let cameraTuning: CameraTuning | undefined;
  let visualOffset = { x: 0, y: 0 };
  const cameraWork = (view: { scrollX: number; scrollY: number; width: number; height: number }, dt: number) => {
    if (!world) return;
    // The player scrolled and the viewport hasn't been read since (the layout phase): planning now would see the wizard where it was, still in view, and take the
    // page back. Wait a frame, keeping the player's scroll.
    if (userScrolled && viewportStale) return;
    const w = world.wizard;
    const result = planCamera(camera, {
      wizard: jayBody({ x: (drawn?.x ?? w.x) + visualOffset.x, y: (drawn?.y ?? w.y) + visualOffset.y, w: w.w, h: w.h }), // his drawn body, centred
      wizardVy: w.vy,
      view,
      doc: { width: world.level.width, height: world.level.height },
      dt,
      userScrolled,
      reducedMotion,
      recenter,
      tuning: cameraTuning,
    });
    // Re-attached (C, or the wizard back in the middle): scroll input from before no
    // longer counts, so the camera's own next scrolls aren't taken for the player's.
    if (camera.mode === "detached" && result.state.mode === "attached") userInputAt = Number.NEGATIVE_INFINITY;
    camera = result.state;
    recenter = false;
    userScrolled = false;
    // Scroll only in the layout-phase callback, before background writes.
    if (result.scrollTo) pendingScroll = { ...result.scrollTo, from: { x: view.scrollX, y: view.scrollY } };
    o.screen.pointTo(result.arrow);
  };

  // One layout opportunity, one lane. Interactive operations may synchronously
  // write a toast or activate a page action; do not follow them with geometry reads.
  // A continuous stream of actions cannot starve background scanning/targeting.
  let previousAction: LayoutAction | null = null;
  let lastAction: LayoutAction = "link";
  const backgroundDue = () => scanning || o.props.liveZoneDue() || (world !== null && o.props.matterIndexDue()) || relayoutProps ||
    (world !== null && (o.targeting.due(world.wizard) || o.reactions.due()));
  // Only preview builds mask page paint through selector rules (U3) that need watching.
  const pollCssom = __PHYSICS_PREVIEW__ ? createCssomWatch(doc, o.props.ownsSheet) : null;
  let nextCssomPoll = 0;
  const layoutWork = () => {
    if (paused || parked || doc.visibilityState === "hidden") {
      pendingScroll = null;
      return;
    }
    const t0 = win.performance.now();
    const playing = world !== null;
    try {
      // A scroll plan is checked against the real position even if its event has
      // not arrived yet. Never discard a coalesced external scroll event.
      if (viewportStale || pendingScroll) readViewport();
      const lane = chooseLayoutLane({
        props: playing && o.props.hasPendingAction(),
        link: playing && o.links.hasPending(),
        background: backgroundDue(),
        previousAction,
        lastAction,
      });
      if (lane === "props" || lane === "link") {
        previousAction = lastAction = lane;
        // These actions can write host or HUD styles. Leave the camera position
        // alone for this one opportunity; a fresh plan is made next frame.
        pendingScroll = null;
        if (lane === "props") o.props.processActions();
        else o.links.afterFrame(world?.wizard);
      } else {
        previousAction = null;
        // Read phase: no DOM writes. Snapshot each operation before publishing
        // anything, even if a scan completes or several holes are remeasured.
        if (pollCssom && o.props.pieceTuning() && t0 >= nextCssomPoll) {
          nextCssomPoll = t0 + 250;
          if (pollCssom()) appearanceChanged();
        }
        const publishScan = scanning ? scanWork() : undefined;
        const zoneRead = !pending && !swapPending && o.props.liveZoneDue();
        if (zoneRead) o.props.readLiveZone();
        // P3 A1: the page's matter record, a slice at a time once he is playing, and never in the frame a scan or a zone read took.
        else if (world && !scanning && !pending && !swapPending && o.props.matterIndexDue()) o.props.matterIndexSlice();
        const publishHoles = relayoutProps && !scanning ? o.props.prepareRelayout() : undefined;
        const publishTarget = world && o.targeting.due(world.wizard)
          ? o.targeting.prepareFrame(world.wizard, world.level) : undefined;
        const publishHits = world && o.reactions.due() ? o.reactions.prepareFrame() : undefined;
        // Scroll needs clean layout too: after the last read, before any write.
        applyScroll();
        if (publishHoles) {
          relayoutProps = false;
          publishHoles();
        }
        publishTarget?.();
        publishHits?.();
        // A new level invalidates targeting and can close pieces; publish it last.
        publishScan?.();
      }
      if (world) maxLayerElements = Math.max(maxLayerElements, o.layerElements());
    } finally {
      if (playing && layoutFrames.length < MAX_FRAME_RECORDS) layoutFrames.push(win.performance.now() - t0);
    }
  };
  const probe = createViewportProbe({
    root: o.screen.root,
    doc,
    ResizeObserver: (win as Window & typeof globalThis).ResizeObserver,
    onLaidOut: () => o.guard(layoutWork),
  });
  disposables.add(() => probe.destroy());

  let sampleFrames = 0;
  let sampleMs = 0;
  /** The lab's time scale (1, ½, ¼, ⅒, or 0 for stopped) and the single steps asked for while stopped. */
  let timeScale = 1;
  let stepsDue = 0;
  let stepped = false;
  let drawDt = 0;
  /** Time not lived by the game while slowed or stopped, ms: the game's clock is the page's less this. */
  let lostMs = 0;
  const simNow = () => win.performance.now() - lostMs;
  const frame = (t: number) => {
    o.guard(() => {
      if (faultArmed) {
        faultArmed = false;
        throw new Error("Injected fault (end-to-end builds)");
      }
      const elapsed = last === null ? 0 : (t - last) / 1000;
      last = t;
      const t0 = win.performance.now();
      drawsThisFrame = 0;
      // The lab's time (playtest builds): scaled, stopped, or one step at a time. At 1 nothing changes.
      stepped = timeScale === 0 && stepsDue > 0;
      if (stepped) stepsDue--;
      drawDt = stepped ? FIXED_DT : elapsed * timeScale;
      lostMs += (elapsed - drawDt) * 1000;
      simWork(drawDt);
      cameraWork(viewport, elapsed);
      // Includes work queued by this frame's simulation. One request, from rAF
      // only; the probe is never toggled inside its own observer.
      if (viewportStale || pendingScroll || backgroundDue() || o.props.hasPendingAction() || o.links.hasPending()) probe.request();
      if (world) {
        o.ghost?.(t, world);
        const ms = win.performance.now() - t0;
        maxFrameMs = Math.max(maxFrameMs, ms);
        lastFrameMs = ms;
        sampleMs = Math.max(sampleMs, ms);
        if (++sampleFrames >= FRAME_SAMPLE_WINDOW) {
          o.sampleFrame?.(sampleMs);
          sampleFrames = 0;
          sampleMs = 0;
        }
        if (gameFrames.length < MAX_FRAME_RECORDS) gameFrames.push(ms);
        gameWork.draws = Math.max(gameWork.draws, drawsThisFrame);
      }
      raf = win.requestAnimationFrame(frame);
    });
  };
  /** The pause menu is open: no frames, no keys of ours (Section 2.3). */
  let paused = false;
  /**
   * The page is in the back/forward cache, or back from it and waiting for the Store
   * (M2 N1, Section 7.4): no frames and no keys, apart from any pause, so showing the
   * tab again can't start the loop before the game is reconciled.
   */
  let parked = false;
  /** End-to-end builds only: the next frame throws, to test the restore after a crash. */
  let faultArmed = false;
  const resume = () => {
    win.cancelAnimationFrame(raf);
    last = null;
    pendingScroll = null;
    markViewportStale();
    raf = win.requestAnimationFrame(frame);
  };
  disposables.add(() => win.cancelAnimationFrame(raf));
  o.draw(o.spawn.x, o.spawn.y, WIZARD_SIZE.w, WIZARD_SIZE.h, "stand", null);
  resume();

  // Release unpublished input on every ownership boundary, even between two
  // fixed steps. Already submitted authority work is not canceled here.
  const releaseInput = () => {
    input.releaseAll();
    melee.buffered = 0;
    o.props.cancelPress();
    o.links.cancelKick();
    o.cancelGestures?.();
  };
  const keyboardSuspended = () => parked || doc.visibilityState === "hidden";
  const onKey = (down: boolean) => (event: Event) => {
    if (paused || keyboardSuspended()) return;
    const e = event as KeyboardEvent;
    // A page script is not a player's input. In particular F/V can lead to a
    // real page action. Playwright's real keyboard events are trusted.
    if (!e.isTrusted) return;
    const origin = keyOrigin(e, doc.activeElement);
    const reserved = e.defaultPrevented || browserOrImeKey(e) || typingEvent(e, doc.activeElement)
      || doc.activeElement === o.screen.host || nativeControlKey(e.code, origin);
    if (reserved) { releaseInput(); return; }
    if (DEFAULT_BINDINGS[e.code] === "bag") return; // one owner: game.ts's modal listener
    const fresh = down && !e.repeat && !input.owns(e.code);
    const action = input.key(e.code, down, e.repeat);
    if (!action) return; // unowned up/repeat, or unbound
    e.preventDefault();
    e.stopPropagation();
    if (fresh) {
      keysTaken++;
      if (action === "left" || action === "right") learned.add("move");
      if (action === "jump") learned.add("jump");
      if (action === "grab" && o.props.holdsProp()) learned.add("throw");
      if (action === "interact") learned.add("interact");
      if (action === "recenter") recenter = true;
      if (action === "cycle") o.targeting.cycle();
      if (action === "inspect") o.targeting.inspect();
      if (action === "interact" && world) {
        cancelMelee(melee);
        input.clearKick();
        o.links.press(world.wizard, climb === null);
      }
      if (action === "putDown" && world) o.props.press(world.wizard, { kind: "putDown" });
      if (action === "travel") { cancelMelee(melee); input.clearKick(); o.links.travelHeld(); }
      if (action === "keys") o.keysCard?.toggle();
    }
  };
  disposables.listen(win, "keydown", onKey(true), { capture: true });
  disposables.listen(win, "keyup", onKey(false), { capture: true });
  disposables.listen(win, "blur", releaseInput);
  // Focus can move without a key-up (Tab, a mouse click or a page script).
  disposables.listen(doc, "focusin", (e) => {
    const origin = keyOrigin(e, doc.activeElement);
    if (doc.activeElement === o.screen.host || typingEvent(e, doc.activeElement) || nativeControl(origin)) releaseInput();
  }, { capture: true });
  disposables.listen(doc, "compositionstart", releaseInput, { capture: true });
  disposables.listen(doc, "visibilitychange", () => {
    releaseInput();
    if (doc.visibilityState === "hidden") {
      win.cancelAnimationFrame(raf);
      o.guard(o.props.freezeDebris);
    }
    else if (!paused && !parked) resume();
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
  disposables.listen(win, "scroll", markViewportStale, { passive: true });
  disposables.listen(win, "resize", markViewportStale);
  disposables.listen(win, "scroll", () => {
    if (win.performance.now() - userInputAt < USER_SCROLL_MS) userScrolled = true;
  }, { passive: true });

  // Rescans (Section 5.5). Every request is counted by its trigger, and every
  // restart: a scan that keeps restarting never finishes (the ruling 3 stall).
  let pending: "layout" | "content" | null = null;
  /** The next layout restart trusts no cached line geometry (an appearance change). */
  let remeasure = false;
  let timer = 0;
  let lastRestartAt = Number.NEGATIVE_INFINITY;
  const rescans = { requested: {} as Partial<Record<RescanTrigger, number>>, restarts: 0 };
  const requestRescan = (kind: "layout" | "content", trigger: RescanTrigger) => {
    if (trigger === "content") contentChanged = true;
    rescans.requested[trigger] = (rescans.requested[trigger] ?? 0) + 1;
    o.props.geometryChanged(); // at once, not after the debounce: a word read before this may not break (finding 6)
    pending = pending === "content" ? "content" : kind;
    if (kind === "content") scanning = false; // the scan's text nodes may be stale: stop reading them now
    // Liveness (week 3 review): triggers settle for 150 ms, restarts are at least
    // 500 ms apart, and a new trigger never postpones a restart already pending, so a
    // stream of triggers can delay the scan but not starve it.
    if (timer !== 0) return;
    const wait = Math.max(RESCAN_DEBOUNCE_MS, lastRestartAt + MIN_RESTART_GAP_MS - win.performance.now());
    timer = win.setTimeout(() => {
      timer = 0;
      lastRestartAt = win.performance.now();
      rescans.restarts++;
      if (pending === "content") {
        scanner = makeScanner(tuning.density);
        renormalized = true;
      } else if (remeasure) {
        scanner.remeasure();
      } else {
        scanner.rescan();
      }
      remeasure = false;
      // Like the first scan (ruling 3): nearest the wizard first; the new level
      // replaces the old once it covers the viewport and a screen around it, then grows.
      growing = true;
      swapPending = world !== null;
      focusY = null;
      pending = null;
      scanning = true;
    }, wait);
  };
  disposables.add(() => win.clearTimeout(timer));
  disposables.listen(win, "resize", () => requestRescan("layout", "resize"));
  // An image that finishes loading changes the layout only if its size wasn't
  // fixed in the markup. Wikipedia's images carry width and height, and on a slow
  // network they load over seconds: rescanning for each would keep restarting the
  // scan (CI's real image loads did). Real size changes reach the ResizeObserver.
  disposables.listen(
    o.root,
    "load",
    (e) => {
      const img = e.target as Element;
      if (img.tagName === "IMG" && img.hasAttribute("width") && img.hasAttribute("height")) return;
      requestRescan("layout", "image");
    },
    { capture: true },
  );
  if (doc.fonts) disposables.listen(doc.fonts, "loadingdone", () => requestRescan("layout", "fonts"));
  let firstResize = true;
  const resizes = new ResizeObserver(() => {
    if (firstResize) firstResize = false; // fires once on observe
    else requestRescan("layout", "rootResize");
  });
  resizes.observe(o.root);
  disposables.add(() => resizes.disconnect());
  // An appearance change keeps the text (and so anchors: ADR-025 detaches only on a
  // content change) but trusts no cached line geometry (remeasure).
  const appearanceChanged = () => {
    remeasure = true;
    requestRescan("layout", "appearance");
  };
  const appearance = new MutationObserver(appearanceChanged);
  // Paint-only changes need not resize the root. Do not reuse cached line
  // geometry for appearance changes, even if a block's outer box is unchanged.
  const appearanceAttributes = ["class", "style", "hidden", "open", "dir", "width", "height", "src", "srcset", "sizes"];
  appearance.observe(o.root, { attributes: true, subtree: true, attributeFilter: appearanceAttributes });
  if (doc.body !== o.root) appearance.observe(doc.body, { attributes: true, attributeFilter: appearanceAttributes });
  if (doc.documentElement !== o.root) appearance.observe(doc.documentElement, { attributes: true, attributeFilter: appearanceAttributes });
  if (doc.head) appearance.observe(doc.head, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["href", "media", "disabled", "rel"] });
  disposables.listen(doc, "load", (e) => {
    if ((e.target as Element | null)?.localName === "link") appearanceChanged();
  }, { capture: true });
  disposables.add(() => appearance.disconnect());
  const content = new MutationObserver(() => requestRescan("content", "content"));
  content.observe(o.root, { childList: true, subtree: true, characterData: true });
  disposables.add(() => content.disconnect());

  const api = {
    active: () => world !== null && !paused && !keyboardSuspended(),
    keyboardSuspended,
    status: (): PlayStatus => ({
      wizard: world
        ? { x: world.wizard.x, y: world.wizard.y, onGround: onGround(world.wizard), ground: groundOf(world.wizard)?.kind ?? null, hanging: world.wizard.contact.kind === "ledge", contact: world.wizard.contact.kind }
        : { x: o.spawn.x, y: o.spawn.y, onGround: false, ground: null, hanging: false, contact: "air" },
      steps: frameNo,
      camera: camera.mode,
      scan: { density: scanner.density, ...scanner.progress, restStarted: scanner.restStarted, complete: !scanning },
      playing: world !== null,
      paused,
      parked,
      held,
      growing,
      keysTaken,
      keysCard: o.keysCard?.shown() ?? false,
      tuning: { ...tuning },
      matter: { ...matter },
      rescans: { requested: { ...rescans.requested }, restarts: rescans.restarts },
      perf: {
        playableAfterMs,
        maxFrameMs,
        lastFrameMs,
        scannerBuildMs,
        scanFrames,
        maxScanWork: { loading: { ...scanWork_.loading }, playing: { ...scanWork_.playing } },
        scanBeforePlayable: { ...beforePlayable },
        gameFrames,
        layoutFrames,
        maxGameWork: { ...gameWork },
      },
      props: o.props.status(),
      combat: { bugs: swarm?.bugs.length ?? 0, spiders: swarm?.spiders.length ?? 0, hearts: swarm?.hearts ?? 0, safe: (swarm?.safe ?? 0) > 0, buggedOuts },
      targeting: o.targeting.status(),
      reactions: o.reactions.status(),
      strain: o.strain?.showing() ?? [],
      links: o.links.status(),
      layer: { elements: o.layerElements(), maxElements: maxLayerElements },
    }),
    // The level in play: the growing one, or the last complete one.
    level: () => (growing && !swapPending ? scanner.levelInput() : (levelInPlay ?? scanner.levelInput())),
    /** ADR-029's six values, live (playtest α: the tuning panel). */
    setJayMatter: (next: JayMatter) => {
      matter = { ...next };
      if (world) world.matter = matter;
      o.props.setJayMatter(matter);
    },
    /** New movement values, live (the S1 tuning panel); a new preset rescans. */
    setTuning: (next: Tuning) => {
      if (swarm && next.hearts !== tuning.hearts) swarm.hearts = next.hearts; // a new heart count starts full
      const densityChanged = next.density !== tuning.density;
      tuning = { ...next };
      if (world) {
        world.tuning = tuning;
        world.wizard.w = tuning.wizardWidth;
        world.wizard.h = heightOf(world.wizard.posture, tuning);
      }
      if (densityChanged) api.setDensity(tuning.density);
    },
    /** The element the scan made a solid from (hit reactions). */
    solidOwner: (box: { x: number; y: number; w: number; h: number }): Element | null => scanner.solidOwner(box),
    /** The article's blocks by platform blockId and back (S12: a ghost run's positions from the level). */
    blocks: {
      refOf: (blockId: number) => scanner.blockRefOf(blockId),
      idOf: (ref: BlockRef) => scanner.blockIdOf(ref),
      // Outside the article, a block by its element's structural path (M2 G1, ADR-024 amendment 1).
      elementOf: (blockId: number): ElementRef | null => {
        const el = scanner.elementOfBlock(blockId);
        if (!el) return null;
        let path = paths.get(el);
        if (path === undefined) paths.set(el, (path = structuralPath(doc, el)));
        return path === null ? null : { el: path };
      },
      idOfElement: (ref: ElementRef): number | null => {
        const el = elementAtPath(doc, ref.el);
        return el ? scanner.blockIdOfElement(el) : null;
      },
    },
    setDensity: (density: PlatformDensity) => {
      tuning = { ...tuning, density };
      if (world) world.tuning = tuning;
      contentChanged = true;
      scanner.setDensity(density);
      scanning = true;
      growing = true;
      swapPending = world !== null;
      focusY = null;
    },
    commandLog: () => log.entries(),
    /** The movement values in play (live in the S1 tuning panel). */
    tuning: (): Tuning => tuning,
    /** Stops the loop and frees input (the pause menu). */
    pause: () => {
      if (paused) return;
      paused = true;
      pendingScroll = null;
      o.guard(o.props.freezeDebris);
      win.cancelAnimationFrame(raf);
      releaseInput();
    },
    /** ADR-032 spike (preview builds): out-of-control Jay as a body, on or off; off lands him at once. */
    setJayBody: (on: boolean) => {
      if (!__PHYSICS_PREVIEW__) return;
      jayBodyOn = on;
      if (!on && jayState.current.mode !== "control") {
        o.props.jayBody()?.landJay();
        jayState.current = createJayState();
      }
    },
    jayBodyOn: () => jayBodyOn,
    /** Brings the camera back to the wizard on the next frame (the pause menu's entry; H in play). */
    recenter: () => {
      recenter = true;
    },
    /** Starts the loop again, unless the tab is hidden (it starts when shown). */
    unpause: () => {
      if (!paused) return;
      paused = false;
      if (doc.visibilityState !== "hidden" && !parked) resume();
    },
    /** Holds the loop while the page is in the back/forward cache (M2 N1), whatever the pause menu does. */
    park: () => {
      if (parked) return;
      parked = true;
      pendingScroll = null;
      o.guard(o.props.freezeDebris);
      win.cancelAnimationFrame(raf);
      releaseInput();
    },
    /** Lets the loop go again once the game is reconciled, unless paused or hidden. */
    unpark: () => {
      if (!parked) return;
      parked = false;
      if (doc.visibilityState !== "hidden" && !paused) resume();
    },
    /** The lab's time (playtest builds): 1, ½, ¼, ⅒, or 0 to stop it. */
    setTimeScale: (scale: number) => {
      timeScale = Number.isFinite(scale) ? Math.min(1, Math.max(0, scale)) : 1;
      if (timeScale !== 0) stepsDue = 0;
    },
    timeScale: (): number => timeScale,
    /** The lab's trace since it last asked (playtest builds): Jay at each step, with the step's number. */
    trace: () => trace.splice(0, trace.length),
    /** The camera's values (playtest builds: the lab's Settings sheet); the rest stay as they are. */
    setCamera: (change: Partial<CameraTuning>) => { cameraTuning = { ...(cameraTuning ?? CAMERA_TUNING), ...change }; },
    /** While time is stopped, the next frame lives one step of the game (1/60 s). */
    stepFrame: () => {
      if (timeScale === 0) stepsDue++;
    },
    /** End-to-end builds only: makes the next frame throw. */
    fault: () => {
      faultArmed = true;
    },
    /** The page's scroll as last read after a frame (no layout read). */
    scroll: () => ({ x: viewport.scrollX, y: viewport.scrollY }),
    /** A click in the reach ring (ADR-024, decision 1): grab there, or throw toward it. */
    click: (at: { x: number; y: number }, grain: "character" | "word"): void => {
      if (world && !paused && !keyboardSuspended()) o.props.press(world.wizard, { kind: "click", at, grain });
    },
    /** End-to-end builds only: lets go of what's carried where it is (reaction tests). */
    drop: (): boolean => {
      if (!world) return false;
      o.props.press(world.wizard, { kind: "drop" });
      return true;
    },
    /** The bugs now (end-to-end tests). */
    bugs: (): Bug[] => (swarm ? swarm.bugs.map((b) => ({ ...b })) : []),
    spiders: (): Spider[] => (swarm ? swarm.spiders.map((s) => ({ ...s, wall: s.wall && { ...s.wall } })) : []),
    /** End-to-end builds only: the path F would follow from where the wizard is now, or null. */
    interactPath: (): string | null => (world ? o.links.aimedPath(world.wizard) : null),
    /**
     * End-to-end builds only: puts the wizard at a document point, falling (targeting
     * tests); with hold, he stays there until placed again, so what he touches can't
     * change before a key is handled on a slow runner (link travel by F).
     */
    place: (x: number, y: number, hold = false): boolean => {
      if (!world) return false;
      pinned = import.meta.env.MODE === "e2e" && hold ? { x, y } : null;
      detach(world.wizard); // moved by hand (ADR-025, decision 4)
      o.links.cancelKick();
      cancelMelee(melee);
      impact = null;
      Object.assign(world.wizard, { x, y, vx: 0, vy: 0 });
      prev = { x, y };
      resetDrop(dropWatch); // a placement is no fall
      o.targeting.invalidate();
      return true;
    },
  };
  return api;
};

export type Play = ReturnType<typeof startPlay>;
