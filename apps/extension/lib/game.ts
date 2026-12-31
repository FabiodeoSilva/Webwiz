// The game's start-up (extension doc, Section 5.2): idempotency check,
// eligibility, page identity, the document layer with a placeholder wizard, the
// pause menu (Escape), and teardown on dismiss, an unload, a move to another tab,
// or a crash ("The wizard tripped"). Every
// element and listener goes through one Disposables registry, so the page is left
// exactly as it was.
//
// The game tells the service worker it started (game.ready, with its page), and
// that the player dismissed it (game.toggle); the worker then registers or
// unregisters the relay (ADR-016). An unload tears our layers down but never ends
// the game: the relay brings it to the next article. A page going into the
// back/forward cache keeps its game, paused, and resumes it on the way back once the
// worker agrees (game.resume, M2 N1).
// Following a link (F on a touched page link, V or a click on a link prop; Section 7.3)
// sends game.linkUsed with the item in hand and navigates after the worker's
// acknowledgment; game.ready's reply hands that item to the next page's game.
import { boxOf, contentRoot, isEligiblePage, isSpecialPage, readPageIdentity, resetSources, ruleBox, skinOf, specialPageOf } from "@webwiz/adapters";
import { CLASSIFIER_RULES, CLOSED_SPECIAL_PAGES, DEFAULT_BINDINGS, LETTER_PIECE_PHYSICS, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, type Tuning } from "@webwiz/content";
import { browserOf, createGhostRecorder, osOf, scrubCrash } from "@webwiz/effects";
import { createBridge, createDisposables, type Bridge, type RuntimeLike } from "@webwiz/platform";
import {
  GHOST_FRAME_MS,
  LocalRoomAuthority,
  bagOf,
  frameMsBucket,
  isArrival,
  isElsewhere,
  isGhostRuns,
  isNoticeShown,
  isPush,
  isRes,
  isShortcut,
  withLatency,
  type CommandLogEntry,
  type GhostRun,
  type Arrival,
  type Item,
  type LatencyMs,
  type PageRef,
} from "@webwiz/protocol";
import type { Level } from "@webwiz/sim";
import {
  WIZARD_SIZE,
  createBag,
  createCombatView,
  createDocumentLayer,
  createStrain,
  createKeysCard,
  createPauseMenu,
  createPlaceholderWizard,
  createJayDriver,
  createJayLook,
  jayRest,
  JAY_HEIGHT_PX,
  JAY_CARRY_PX,
  readJayArt,
  makeMovement,
  makeRig,
  type ClipData,
  createScreenLayer,
  showToast,
  type Toast,
  type CueStyle,
  type CameraTuning,
  type DrawPlane,
} from "@webwiz/render";
import { contextHint, controlsList, keysCardText, shortcutLine } from "./controls";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY, type BagStatus, type GameInstance } from "./game-instance";
import { anchorNear, createGhostReplay, ghostPosOf, type GhostReplay } from "./ghost";
import { bagKeyIntent, isBagKey, isPauseKey, typingEvent } from "./input";
import { createLinkTravel } from "./links";
import { startPlay } from "./play";
import { probeFrameMask } from "./frame-mask";
import { createProps, itemName } from "./props";
import type { TxRecord } from "./props/transactions";
import { createStoreSession } from "./store-session";
import { createReach } from "./reach";
import { createHitReactions } from "./reactions";
import { createTargeting } from "./targeting";
import { mountPlaytestTools } from "./playtest";
import { createRenewal } from "./store-renewal";
import { TOAST_MS } from "./timings";
import { createConsentClient, type ConsentClient } from "./consent-client";
import jayClips from "../assets/jay/clips.json";
import jaySvg from "../assets/jay/jay-profile.svg?raw";
import { buildStampParts } from "./build-stamp";

export type StartResult = "started" | "already-running" | "ineligible" | "closed" | "no-identity" | "orphaned";

/** A special page whose content is an account or settings form, or one with no readable name (ADR-024, amendment 1). */
const isClosedSpecialPage = (name: string | null): boolean =>
  name === null || CLOSED_SPECIAL_PAGES.some((closed) => closed.toLowerCase() === name.toLowerCase());

export { TOAST_MS };
/** How long "Bugged out!" shows (M3 combat prototype), ms. */
const BUGGED_OUT_MS = 1500;
/** A once-per-profile notice stays longer than a toast: it's read once, so it must be read (M2 N3). */
export const NOTICE_MS = 8000;
/** "Reconnecting…" stays until the Store answers again (H1, I11); this only bounds it. */
export const RECONNECT_NOTICE_MS = 10 * 60_000;
/** How long a click on a link prop waits for a second click (a double click selects its text), ms. */
const LINK_CLICK_WAIT_MS = 350;
/** A run shorter than this isn't kept: a summon and a dismissal leave no echo (S12), ms. */
const MIN_GHOST_RUN_MS = 3000;
/** The toast on screen, kept across injections in the isolated world. */
const TOAST_KEY = "__webwizToast";
/** How often a game in play checks that its extension is still there (M2 N2). */
const ORPHAN_CHECK_MS = 1000;
/** game.resume's reply: the arrival, or null when the game ended or moved to another tab (M2 N1). */
const isArrivalOrNull = (x: unknown): x is Arrival | null => x === null || isArrival(x);

const randomId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `ww-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

/**
 * Where the wizard first stands: on top of the article's first paragraph that has
 * text and a box on screen, in document coordinates. Live pages start with an
 * empty, hidden <p class="mw-empty-elt">, so the first <p> won't do.
 */
const spawnPoint = (doc: Document, win: Window, lab: boolean): { x: number; y: number } => {
  // The lab (playtest builds, its own page only) marks where he stands, on the sand, outside what
  // the game reads: no sign to stand on, nothing aimed at before he moves (owner, 2026-12-27).
  const mark = lab ? doc.getElementById("lab-start") : null;
  if (mark) {
    const r = mark.getBoundingClientRect();
    return { x: Math.round(r.left + win.scrollX), y: Math.max(0, Math.round(r.bottom + win.scrollY - WIZARD_SIZE.h)) };
  }
  const paragraphs = [...(contentRoot(doc)?.querySelectorAll("p") ?? [])];
  const first = paragraphs.find((p) => p.textContent?.trim() && p.getClientRects().length > 0) ?? doc.body;
  const rect = first.getBoundingClientRect();
  return { x: Math.round(rect.left + win.scrollX), y: Math.max(0, Math.round(rect.top + win.scrollY - WIZARD_SIZE.h)) };
};


const defaultBridge = (): Bridge =>
  createBridge(() => (globalThis as unknown as { chrome?: { runtime?: RuntimeLike } }).chrome?.runtime);

const isNull = (x: unknown): x is null => x === null;

type Runtime = { id?: string; getManifest?: () => { version?: string } };
type UserAgentData = { brands?: { brand: string; version: string }[]; platform?: string };
/** The scrubbed report for a crash (Section 10.3): closed fields only, no error message, no page data. */
const crashReport = (error: unknown, commands: readonly CommandLogEntry[], density: "A" | "B" | "C", doc: Document) => {
  const runtime = (globalThis as unknown as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  const ua = (globalThis as unknown as { navigator?: { userAgentData?: UserAgentData } }).navigator?.userAgentData;
  const version = runtime?.getManifest?.().version ?? "0";
  return scrubCrash({
    error,
    extensionId: runtime?.id ?? "",
    where: "game",
    commands,
    env: { ext: /^\d+(\.\d+){0,3}$/.test(version) ? version : "0", browser: browserOf(ua?.brands), os: osOf(ua?.platform ?? ""), skin: skinOf(doc), density },
  });
};

type I18n = { getMessage(key: string, substitutions?: string | string[]): string };
const chromeI18n = (): I18n | undefined => (globalThis as unknown as { chrome?: { i18n?: I18n } }).chrome?.i18n;
/** A locale string; its key if there's none (tests without the extension). */
/** A locale text, or its key when there's none, or when the extension is gone (getMessage then throws, M2 N2). */
/** The build's stamp in the locale's words (lib/build-stamp.ts). */
const buildStamp = (): string => {
  const runtime = (globalThis as unknown as { chrome?: { runtime?: { getManifest?: () => { version: string } } } }).chrome?.runtime;
  const parts = buildStampParts(runtime?.getManifest?.().version ?? "0");
  try {
    return chromeI18n()?.getMessage("buildStamp", parts) || parts.join(" · ");
  } catch {
    return parts.join(" · ");
  }
};
const message = (key: string, substitution?: string): string => {
  try {
    return chromeI18n()?.getMessage(key, substitution) || key;
  } catch {
    return key;
  }
};

/** One toast at a time across injections in the isolated world: the newest replaces the last. */
const toast = (win: Window, text: string): void => {
  const toasts = globalThis as unknown as Record<string, Toast | undefined>;
  toasts[TOAST_KEY]?.remove();
  toasts[TOAST_KEY] = showToast(win, randomId(), text, TOAST_MS);
};

export const startGame = (win: Window = window, bridge: Bridge = defaultBridge(), sandbox?: { lab: true }): StartResult => {
  const registry = globalThis as unknown as Record<string, GameInstance | boolean | undefined>;
  // Injection is idempotent: a second game.js finds the running instance and stops (Section 2.3).
  if (registry[GAME_INSTANCE_KEY]) return "already-running";

  const doc = win.document;
  // The only exception to article eligibility is the bundled, explicitly
  // opened playtest Options page. It uses a separate in-memory bridge, never
  // a simulated Wikipedia identity or the real service worker's Store.
  const lab = import.meta.env.MODE === "playtest" && sandbox?.lab === true &&
    win.location.protocol === "chrome-extension:" && win.location.pathname === "/options.html" &&
    win.location.host === (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime?.id;
  if (sandbox && !lab) return "ineligible";
  // Toasts for these cases come with the screen layer (Section 5.2, step 3).
  // Any page in normal view, every edition and namespace (ADR-024, decision 7).
  if (!lab && !isEligiblePage(doc)) return "ineligible";
  // Special pages play with no identity, so nothing is saved, recorded or anchored
  // there; an account or settings form turns the wizard away (ADR-024, amendment 1).
  const special = !lab && isSpecialPage(doc);
  if (special && isClosedSpecialPage(specialPageOf(doc))) {
    toast(win, message("toastPageClosed"));
    return "closed";
  }
  const page = special || lab ? null : readPageIdentity(doc, new URL(win.location.href));
  if (!special && !lab && !page) return "no-identity";
  // No extension context (updated or removed since injection, Section 7.4): nothing to report to.
  if (!bridge.alive()) return "orphaned";

  const disposables = createDisposables();
  // Registered first, so it runs last: no source number outlives the game (R4, finding 9).
  disposables.add(() => resetSources());
  const teardown = () => disposables.disposeAll();
  // Read now: once the extension is updated, its APIs (i18n included) stop answering.
  const updatedText = message("toastUpdated");
  let wasOrphaned = false;
  /**
   * The extension was updated or removed under the game (M2 N2, Section 7.4): tear
   * down once and say so. The new worker's onInstalled already put the hand in the bag.
   */
  const orphaned = () => {
    if (wasOrphaned) return;
    wasOrphaned = true;
    teardown();
    toast(win, updatedText);
  };
  /** A failed send: the extension is gone (orphaned), or the worker couldn't answer (tear down). */
  const sendFailed = () => (bridge.alive() ? teardown() : orphaned());
  /** Requests to the worker; checked before each one: an orphaned game tears down instead (Section 7.4). */
  const tell = (request: unknown): void => {
    if (!bridge.alive()) {
      orphaned();
      return;
    }
    void bridge.send(request).then(
      (reply) => {
        if (!isRes(reply, isNull) || !reply.ok) console.warn("[web wizard] the service worker refused", request, reply);
      },
      sendFailed,
    );
  };
  /** A request whose reply matters: resolves with the reply, or null when there's none (orphaned: torn down). */
  const ask = async (request: unknown): Promise<unknown> => {
    if (!bridge.alive()) {
      orphaned();
      return null;
    }
    try {
      return await bridge.send(request);
    } catch {
      sendFailed();
      return null;
    }
  };
  /**
   * game.ready: the worker records the game, hands over the item in hand (Section 7.3)
   * and says where consent stands; or, while the game runs in another tab, records
   * nothing and says so (M2 N3): the player then chooses with the claim card.
   * Refused (stale): this document doesn't hold the game, because a later page
   * claimed it (H1, T8), so this game tears down.
   */
  const announce = (page: PageRef | null, welcome: (arrival: Arrival) => void, elsewhere: () => void, refused: () => void) =>
    void ask({ v: 1, t: "game.ready", page }).then((reply) => {
      if (isRes(reply, isElsewhere) && reply.ok) {
        elsewhere();
        return;
      }
      if (isRes(reply, isArrival) && !reply.ok && reply.error === "stale") {
        refused();
        return;
      }
      if (!isRes(reply, isArrival) || !reply.ok) {
        console.warn("[web wizard] the service worker refused", "game.ready", reply);
        return;
      }
      welcome(reply.data);
    });
  /** Consent as the worker confirmed it (R3): the game sends frame buckets only while the player shares stats (M1 PR I). Set with the menu. */
  let consent: ConsentClient | null = null;
  /** The density being played, for the crash report; set once play starts. */
  let densityNow: () => "A" | "B" | "C" = () => DEFAULT_TUNING.density;
  /** The commands before a crash, for the report; set once play starts. */
  let commandsNow: () => readonly CommandLogEntry[] = () => [];
  /**
   * The game ends here (Escape, the toolbar, a crash): mark the page, tear down,
   * and tell the worker, which forgets the game and unregisters the relay. An
   * unload and a move to another tab only tear down: the game goes on elsewhere.
   */
  const end = () => {
    registry[GAME_ENDED_KEY] = true;
    teardown();
    tell({ v: 1, t: "game.toggle" });
  };
  /**
   * A crash ends the game like a dismissal, then says so (M1 PR F). Its scrubbed
   * report goes first; the worker keeps it only with consent (Section 10.3).
   */
  const crashed = (error?: unknown) => {
    // An extension API throwing because the extension is gone is an update, not a trip (M2 N2).
    if (!bridge.alive()) {
      orphaned();
      return;
    }
    try {
      tell({ v: 1, t: "crash.report", report: crashReport(error, commandsNow(), densityNow(), doc) });
    } catch {
      // a report that can't be built is not sent; the game still ends
    }
    end();
    toast(win, message("toastTripped"));
  };
  delete registry[GAME_ENDED_KEY];
  return startOrTeardown(() => {
    const layer = createDocumentLayer(doc, randomId());
    disposables.add(() => layer.destroy());
    const wizard = createPlaceholderWizard(layer);
    // Jay: the lab's motion on his own rig, posed live from the wizard's state each drawn frame.
    let tuningNow: () => Tuning = () => DEFAULT_TUNING;
    const movement = makeMovement(makeRig(jayClips as ClipData));
    const jay = {
      driver: createJayDriver(movement, () => tuningNow()),
      look: createJayLook(wizard.el, readJayArt(win, jaySvg), jayRest(movement)),
      last: 0,
      at: { x: 0, y: 0 },
      /** His motion as last drawn, and how far into it (the lab's flags). */
      frame: null as { motion: string; phase: number } | null,
    };
    wizard.el.classList.add("has-jay");
    disposables.add(() => jay.look.destroy());
    const spawn = spawnPoint(doc, win, lab);

    // Keep the layer the size of the page (Section 5.5's rescan triggers): window
    // size and zoom, and the body changing size when sections collapse or images load.
    disposables.listen(win, "resize", () => layer.resize());
    // Play may go on with no request to the worker for a long while: an update is
    // noticed within a second all the same (M2 N2).
    const watch = win.setInterval(() => {
      if (!bridge.alive()) orphaned();
    }, ORPHAN_CHECK_MS);
    disposables.add(() => win.clearInterval(watch));
    const observer = new ResizeObserver(() => layer.resize());
    observer.observe(doc.body);
    disposables.add(() => observer.disconnect());

    // The worker stops this game when the wizard moves to another tab.
    disposables.add(
      bridge.listen((message) => {
        if (isPush(message) && message.t === "game.stop") teardown();
      }),
    );

    // Play: the layout scan, the sim, input, drawing and the camera (Sections 5.5–5.11).
    const screen = createScreenLayer(doc, randomId());
    disposables.add(() => screen.destroy());
    // The keys card (ADR-025): K shows every key while playing; a corner hint says so.
    const keysCard = createKeysCard(screen, keysCardText(DEFAULT_BINDINGS, message));
    disposables.add(() => keysCard.destroy());

    // Room state through the local authority (ADR-011): its replies come after the
    // build's injected round trip (250 ms in the latency build, CI's second run).
    const latencyMs = Number((import.meta.env as Record<string, string | undefined>)["WXT_LATENCY_MS"] ?? 0) as LatencyMs;
    const localRoom = new LocalRoomAuthority();
    const delayedRoom = withLatency(localRoom.as("local"), {
      latencyMs,
      delay: (ms) => new Promise<void>((resolve) => win.setTimeout(resolve, ms)),
    });
    // E2E only (test hardening 06): hold a single grab reply *after* the real room
    // decides it, so a test can change the page or dismiss without racing a timer.
    let grabBarrier: { ready: boolean; used: boolean; wait: Promise<void>; release: () => void } | null = null;
    const room = import.meta.env.MODE === "e2e" ? {
      ...delayedRoom,
      grab: async (req: Parameters<typeof delayedRoom.grab>[0]) => {
        const barrier = grabBarrier && !grabBarrier.used ? grabBarrier : null;
        if (barrier) barrier.used = true;
        const res = await delayedRoom.grab(req);
        if (barrier) {
          barrier.ready = true;
          await barrier.wait;
        }
        return res;
      },
    } : delayedRoom;
    if (import.meta.env.MODE === "e2e") disposables.add(() => grabBarrier?.release());
    // The Store (M2 S1–S3) through operations (H1c): numbered in this document's claim,
    // one in flight, over the same round trip. The worker decides; the view only moves
    // forward; a rejection is felt at once; no answer for 2 s pauses play, "reconnecting".
    const storeLink = withLatency({ ask: (request: unknown) => ask(request) }, {
      latencyMs,
      delay: (ms) => new Promise<void>((resolve) => win.setTimeout(resolve, ms)),
    });
    const renewal = createRenewal(() => performance.now());
    const session = createStoreSession((request) => storeLink.ask(request), {
      setTimeout: (fn, ms) => win.setTimeout(fn, ms),
      clearTimeout: (id) => win.clearTimeout(id as number),
    }, {
      rejected: (status, payload) => {
        if (gone || payload.kind !== "hand") return; // the bag and putting down say so themselves
        // What's in hand wasn't saved: show what is (I10), and say so.
        const view = session.view();
        if (view) props.reconcile(view.items.find((i) => i.held) ?? null, false);
        targeting.notice(message("toastStoreRejected"), TOAST_MS);
      },
      reconnecting: (on) => {
        if (gone) return;
        if (on) {
          play.pause();
          targeting.notice(message("noticeReconnecting"), RECONNECT_NOTICE_MS);
        } else {
          targeting.notice("", 0);
          if (menu.view() === null && bagState === "closed" && !claiming) play.unpause();
        }
      },
      // R1: this namespace can't take more operations (the worker failed them, or a gap).
      // The claim is renewed through game.resume, now: a fresh namespace, which reads the
      // Store; the hand shows what's saved, and the player hears of it. Refused: the
      // game ended or moved meanwhile, so this one tears down, as on a restore.
      suspended: () => {
        if (gone) return;
        // At most one renewal per 30 s (architect, 12-30): past that, saving stays stopped.
        const step = renewal.next();
        if (step !== "renew") {
          if (step === "stuck") targeting.notice(message("toastStoreStopped"), TOAST_MS);
          return;
        }
        void ask({ v: 1, t: "game.resume", page, at: performance.timeOrigin + performance.now() }).then((reply) => {
          if (gone) return;
          if (!isRes(reply, isArrivalOrNull) || !reply.ok || reply.data === null) {
            teardown();
            return;
          }
          session.setNamespace(reply.data.ns);
          props.reconcile(reply.data.held);
          targeting.notice(message("toastStoreRecovered"), TOAST_MS);
        });
      },
    });
    disposables.add(() => session.dispose());
    const store = session.authority;
    // S12: this visit is recorded as a ghost run, kept on the device when the game leaves the page.
    const newRecorder = () => (page ? createGhostRecorder({ page, widthPx: win.innerWidth, recordedAt: Date.now() }) : null);
    let recorder = newRecorder();
    const saveRun = () => {
      if (!recorder) return; // a special page: nothing is recorded
      const run = recorder.run();
      if (run && recorder.frames() * GHOST_FRAME_MS >= MIN_GHOST_RUN_MS) tell({ v: 1, t: "ghost.save", run });
    };
    disposables.add(saveRun);
    /** The level in play, for anchors from the level (set each frame). */
    let levelNow: Level | null = null;
    // The physics preset is fixed at build time (wxt.config.ts): `preview` turns on every
    // preview kind at once (letters, rules, images, paint, frames, structures, containment);
    // `p1`, what players get, compiles them out. The lab is in every playtest build (#252),
    // with p1's rooms in p1; only its debris canvas is preview-only.
    const preview = __PHYSICS_PREVIEW__;
    let frameMaskReady = false;
    // E2E only: the matter transaction records (#206), for the suites to check against the invariants.
    const txLog: TxRecord[] = [];
    const props = createProps({
      ...(import.meta.env.MODE === "e2e" ? { transactions: (r: TxRecord) => { if (txLog.length < 5000) txLog.push(structuredClone(r)); } } : {}),
      doc,
      page,
      win,
      root: contentRoot(doc) as Element,
      layer,
      room,
      // The lab's glove, a second holder on the same room (G2): playtest builds only, session-only.
      ...(import.meta.env.MODE === "playtest" ? { gloveRoom: withLatency(localRoom.as("lab-glove"), { latencyMs, delay: (ms) => new Promise<void>((resolve) => win.setTimeout(resolve, ms)) }) } : {}),
      rules: CLASSIFIER_RULES,
      // B4's measurement builds raise the body limit to the load they measure (0 elsewhere).
      physics: __BENCH_CAPACITY__ ? { ...DEFAULT_PROP_PHYSICS, maxDynamicProps: Math.max(DEFAULT_PROP_PHYSICS.maxDynamicProps, __BENCH_CAPACITY__ + 10) } : DEFAULT_PROP_PHYSICS,
      // Opt-in build, not production; native moving-text selection needs owner approval.
      // The debris canvas stays opt-in (ADR-028): compiled only into preview, used only in the lab.
      debrisCanvas: __PHYSICS_PREVIEW__ && lab,
      debrisFault: crashed,
      // Physics P1: the words around the wizard are live (weld and break); never on a special page.
      // P2 B1: they break into letters (each a glyph-sized piece), in release too.
      ...(page || lab ? { pieces: LETTER_PIECE_PHYSICS, physicalLetters: true, physicalRules: preview } : {}),
      blockRefOf: (id) => play?.blocks.refOf(id) ?? null,
      ruleOwner: (p) => play?.solidOwner(ruleBox(p)) ?? null,
      physicalImages: preview,
      imageFracture: preview,
      paintFracture: preview,
      paintFrames: () => frameMaskReady,
      structureFrames: preview,
      containmentFrames: preview,
      imageOwner: (s) => play?.solidOwner(s) ?? null,
      gravityPx: DEFAULT_TUNING.gravity,
      now: () => win.performance.now(),
      // Read live: the playtest panel can change it (play starts below).
      healAfterS: () => play?.tuning().healAfter ?? DEFAULT_TUNING.healAfter,
      send: tell,
      // Nothing on the page matches it exactly, so it stays (ADR-023, as built E2): say so.
      refused: () => targeting.notice(message("toastGrabRefused"), TOAST_MS),
      tooHeavy: () => targeting.notice(message("toastImageTooHeavy"), TOAST_MS),
      held: (item) => void session.hand(item),
      rest: (itemId) => store.restHeld(itemId),
      restRefused: () => targeting.notice(message("toastRestFull"), TOAST_MS),
      observe: {
        grabbed: (t, grab, snapshot) => recorder?.event(t, { kind: "grab", grab, snapshot }),
        thrown: (t, msg) => recorder?.event(t, { kind: "throw", throw: msg }),
        settled: (t, msg) => recorder?.event(t, { kind: "settle", settle: msg }),
        healed: (t, msg) => recorder?.event(t, { kind: "heal", heal: msg }),
        anchorNear: (x, y) => (levelNow ? anchorNear(levelNow, play.blocks, x, y) : null),
      },
    });
    disposables.add(() => props.dispose());
    if (__PHYSICS_PREVIEW__) void probeFrameMask(win).then((ok) => { frameMaskReady = ok; if (ok) props.geometryChanged(); });
    // The reach ring (ADR-024, decision 1): the mouse grabs and throws near the wizard.
    // It answers once the pause menu exists (play draws before the menu is made).
    let menuClosed = (): boolean => false;
    const reach = createReach({
      win,
      layer,
      disposables,
      now: () => win.performance.now(),
      scroll: () => play?.scroll() ?? { x: 0, y: 0 },
      active: () => menuClosed() && play.active(),
      holding: () => props.holdsProp(),
      click: (at, grain) => play.click(at, grain),
    });
    const targeting = createTargeting({
      win,
      root: contentRoot(doc) as Element,
      layer,
      screen,
      reading: () => props.reading(),
      classifier: props.classifier,
      t: (key) => {
        const text = message(key);
        return text === key ? "" : text; // no text rather than a key on screen
      },
      now: () => win.performance.now(),
      preview: (x, y, grain, ink) => props.preview(x, y, grain, ink),
      pointerInRing: () => reach.inRing(),
      looseNear: (body, r) => props.looseNear(body, r),
    });
    disposables.add(() => targeting.dispose());
    // M3 combat prototype: bugs, spiders and hearts (at most 5 bugs and 4 spiders: the tuning's bugMax and spiderMax ranges).
    const combatView = createCombatView(layer, screen, 5, 4, (n) => message("combat_hearts", String(n)));
    disposables.add(() => combatView.destroy());
    const reactions = createHitReactions({
      win,
      root: contentRoot(doc) as Element,
      layer,
      reading: () => props.reading(),
      classifier: props.classifier,
      reducedMotion: win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
      solidOwner: (box) => play.solidOwner(box),
    });
    disposables.add(() => reactions.dispose());
    // P2 B3: strain, drawn in the document layer only (in release since the owner's 2026-12-24 decision).
    const strain = createStrain(layer.root, { win });
    disposables.add(() => strain.destroy());
    const links = createLinkTravel({
      win,
      root: contentRoot(doc) as Element,
      heldItem: () => props.heldItem(),
      linksTouching: (box, slack, withHeld) => props.linksTouching(box, slack, withHeld),
      heldLink: () => props.heldLink(),
      linkUsed: async (linkText, held) => {
        // What's in hand is written before the worker hears of the link (one queue).
        // A session disposed meanwhile (teardown) stops the travel: nothing is sent after.
        if ((await session.idle()) === "cancelled") return false;
        const reply = await ask({ v: 1, t: "game.linkUsed", linkText, held });
        return isRes(reply, isNull) && reply.ok;
      },
      notice: (key) => targeting.notice(message(key), TOAST_MS),
      ...(win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? {} : { kickClock: () => win.performance.now() }),
      navigate: (path) => win.location.assign(path),
    });
    disposables.add(() => links.dispose());
    // A click on a link prop follows it (ADR-023, decision 6); the page under it gets
    // nothing. Its text stays selectable (as built E3): a double click, or a click that
    // ends a selection, selects instead, so a single click waits out the double-click time.
    let clickTimer = 0;
    disposables.add(() => win.clearTimeout(clickTimer));
    disposables.listen(
      win,
      "click",
      (event) => {
        const e = event as MouseEvent;
        if (!e.isTrusted || !menuClosed() || !play.active() || e.button !== 0) return;
        const at = { x: e.pageX, y: e.pageY, w: 0, h: 0 };
        const [prop] = props.linksTouching(at, 1, true);
        if (!prop) return;
        e.preventDefault();
        e.stopPropagation();
        win.clearTimeout(clickTimer);
        if (e.detail > 1) return;
        clickTimer = win.setTimeout(() => {
          if (!menuClosed() || !play.active() || win.getSelection()?.isCollapsed === false) return;
          const stillThere = props.linksTouching(at, 1, true).find((p) => p.obj === prop.obj && p.href === prop.href);
          if (stillThere) links.click(stillThere);
        }, LINK_CLICK_WAIT_MS);
      },
      { capture: true },
    );
    densityNow = () => play.tuning().density;
    tuningNow = () => play.tuning();
    commandsNow = () => play.commandLog();
    const play = startPlay({
      partitionFrames: preview,
      doc,
      win,
      root: contentRoot(doc) as Element,
      // End-to-end builds start with no bugs (tests about other things stay still); combat.spec turns them on.
      tuning: lab || import.meta.env.MODE === "e2e" ? { ...DEFAULT_TUNING, bugMax: 0, spiderMax: 0 } : DEFAULT_TUNING,
      spawn,
      disposables,
      screen,
      draw: (x, y, w, h, pose, look, gameDt, tilt) => {
        wizard.moveTo(x, y);
        wizard.tilt(tilt ?? 0);
        wizard.size(w, h);
        wizard.pose(pose);
        // His reach is around his drawn body, not the box at his feet.
        if (!look) reach.moveTo(x + w / 2, y + h - JAY_HEIGHT_PX / 2);
        if (look) {
          const now = win.performance.now();
          // After a pause, a new page or a teleport (respawn, bring-him-here), no cosmetic state carries over.
          const jumped = Math.abs(x - jay.at.x) > 120 || Math.abs(y - jay.at.y) > 120;
          // With the lab's time in charge, only a teleport counts: a stopped game lives no time however long the page waits.
          if (!jay.last || (gameDt === undefined && now - jay.last > 250) || jumped) {
            jay.driver.reset();
            jay.last = 0;
          }
          // The game's own time when the lab slows or stops it; otherwise the page's.
          const dt = gameDt !== undefined ? Math.min(0.1, gameDt) : jay.last ? Math.min(0.1, (now - jay.last) / 1000) : 0;
          jay.last = now;
          jay.at = { x, y };
          const f = jay.driver.step(look, dt);
          jay.frame = { motion: f.motion, phase: f.phase };
          jay.look.place(w, h, f.offset);
          const grip = look.ledge && (f.motion === "hang" || f.motion === "climb") ? {
            x: look.ledge.dx - f.offset.x * f.facing,
            y: look.ledge.dy + f.offset.y,
            progress: look.climb ?? 0,
          } : look.carrying && f.motion !== "wallslide" ? { x: 0, y: JAY_CARRY_PX, progress: 0, nearOnly: true } : undefined;
          const kick = f.motion === "kick" && look.kick ? {
            x: look.kick.dx * f.facing, y: look.kick.dy, progress: look.kick.progress, spark: look.kick.spark ?? true,
          } : undefined;
          jay.look.draw(f.pose, f.facing, f.motion, dt, grip, kick);
          reach.moveTo(x + w / 2 + f.offset.x, y + h + f.offset.y - JAY_HEIGHT_PX / 2);
          return f.offset;
        }
      },
      aim: () => reach.aim(),
      cancelGestures: () => { reach.cancelGesture(); win.clearTimeout(clickTimer); clickTimer = 0; },
      // Frames run outside this start-up's try, so each one ends the game on a crash itself.
      guard: (work) => startOrTeardown(work, crashed),
      props,
      targeting,
      reactions,
      strain,
      combat: {
        draw: (frame) => combatView.draw(frame),
        buggedOut: () => targeting.notice(message("combat_buggedOut"), BUGGED_OUT_MS),
      },
      links,
      keysCard: { toggle: keysCard.toggle, shown: keysCard.shown, context: kind => keysCard.context(kind ? contextHint(kind, DEFAULT_BINDINGS, message) : null) },
      layerElements: () => [...layer.root.querySelectorAll("*")].filter((el) => el.localName !== "style").length,
      // One frame-time sample per window of play, only for a player who shares stats (M1 PR I).
      sampleFrame: (ms) => {
        if (consent?.sharesStats()) tell({ v: 1, t: "telemetry.count", metric: "frame_ms_bucket", value: frameMsBucket(ms) });
      },
      // S12: a position for the run every 100 ms, and the echo if one is replaying.
      ghost: (t, world) => {
        levelNow = world.level;
        if (recorder?.due(t)) recorder.position(t, ghostPosOf(world.wizard, world.level, play.blocks));
        replay?.frame(t, world.level);
      },
    });

    // Race your echo (S12): the last run on this page, replayed beside the player.
    let replay: GhostReplay | null = null;
    disposables.add(() => replay?.destroy());
    const replayRun = (run: GhostRun) => {
      replay?.destroy();
      const tuning = play.tuning();
      replay = createGhostReplay({
        run,
        layer,
        label: message("echoLabel"),
        blocks: play.blocks,
        size: { w: tuning.wizardWidth, h: tuning.wizardHeight },
        gravityPx: tuning.gravity,
        start: win.performance.now(),
        // An element's box (an image) isn't on the level's lines: the page's reading places it.
        fallback: (a) => {
          const b = boxOf(props.reading(), a);
          return b ? { x: b.x + b.w / 2, y: b.y } : null;
        },
      });
    };
    let echoAsked = 0;
    const raceEcho = () => {
      const asked = ++echoAsked;
      if (!page) {
        targeting.notice(message("toastNoEchoKept"), TOAST_MS); // a special page keeps no runs
        return;
      }
      void ask({ v: 1, t: "ghost.list", page }).then((reply) => {
        if (asked !== echoAsked || registry[GAME_INSTANCE_KEY] === undefined) return;
        const run = isRes(reply, isGhostRuns) && reply.ok ? reply.data.runs[0] : undefined;
        if (run) replayRun(run);
        else targeting.notice(message("toastNoEcho"), TOAST_MS);
      });
    };

    // The pause menu (Section 2.3; ADR-021, decision 6): Esc stops the loop, frees
    // input and opens the menu; Esc again, or Resume, closes it and plays on.
    let shortcutAsked = 0;
    const menu = createPauseMenu(
      screen,
      {
        title: message("pauseTitle"),
        resume: message("pauseResume"),
        echo: message("pauseEcho"),
        recenter: message("pauseRecenter"),
        controls: message("pauseControls"),
        privacy: message("pausePrivacy"),
        dismiss: message("pauseDismiss"),
        back: message("pauseBack"),
        privacyIntro: message("pausePrivacyIntro"),
        statsSwitch: message("consentStats"),
        crashSwitch: message("consentCrashes"),
        consentTitle: message("consentTitle"),
        consentIntro: message("consentIntro"),
        consentContinue: message("consentContinue"),
        consentUnsaved: message("consentUnsaved"),
        consentRetry: message("consentRetry"),
        claimTitle: message("claimTitle"),
        claimIntro: message("claimIntro"),
        claimYes: message("claimYes"),
        claimNo: message("claimNo"),
        build: buildStamp(),
        bindings: controlsList(DEFAULT_BINDINGS, message),
        ...(__PHYSICS_PREVIEW__ ? { jayBodySwitch: message("pauseJayBody") } : {}),
      },
      {
        resume: () => unpause(),
        echo: () => {
          unpause();
          raceEcho();
        },
        recenter: () => {
          unpause();
          play.recenter();
        },
        dismiss: () => end(),
        consentChanged: (change) => consent?.change(change),
        consentAnswered: (telemetry, crashReports) => consent?.change({ telemetry, crashReports }),
        consentRetry: () => consent?.retry(),
        claimAnswered: (bring) => answerClaim(bring),
        jayBodyChanged: (on) => play.setJayBody(on),
        // Read each time: the player may have changed it at chrome://extensions/shortcuts meanwhile.
        controlsOpened: () => {
          const asked = ++shortcutAsked;
          menu.setShortcut(shortcutLine(null, message));
          void bridge.send({ v: 1, t: "game.shortcut" }).then(
            (reply) => {
              if (asked !== shortcutAsked) return;
              menu.setShortcut(shortcutLine(isRes(reply, isShortcut) && reply.ok ? reply.data.shortcut : null, message));
            },
            () => undefined,
          );
        },
      },
    );
    disposables.add(() => menu.destroy());
    const consentNow = createConsentClient({ ask, show: (s, unsaved) => menu.setConsent(s, unsaved), lab });
    consent = consentNow;
    disposables.add(() => consentNow.dispose());
    menuClosed = () => menu.view() === null;
    const pause = () => {
      play.pause();
      menu.open();
    };
    const unpause = () => {
      menu.close();
      play.unpause();
    };

    // The bag (M2 S2): I opens it with empty hands, or stows what's held; it pauses
    // the loop like the pause menu. Every change goes through the Store (the worker)
    // at its rev, and the game shows it only once confirmed (ADR-011).
    let bagState: BagStatus["state"] = "closed";
    let stowing = false;
    /** Bumped on every open and close: a reply to an older one is dropped. */
    let bagAsked = 0;
    let bagRev = 0;
    let bagItems = new Map<string, Item>();
    let gone = false;
    disposables.add(() => {
      gone = true;
    });
    const bagNotice = (key: string, substitution?: string) => targeting.notice(message(key, substitution), TOAST_MS);
    const showBag = (items: readonly Item[], rev: number) => {
      bagRev = rev;
      bagItems = new Map(items.map((i) => [i.id, i]));
      return items.map((i) => ({ id: i.id, look: props.itemLook(i), name: itemName(i.snapshot) }));
    };
    const closeBag = () => {
      if (bagState === "closed") return;
      bagAsked++;
      bagState = "closed";
      bag.close();
      play.unpause();
    };
    const openBag = () => {
      if (bagState !== "closed" || menu.view() !== null) return;
      const asked = ++bagAsked;
      bagState = "opening";
      play.pause();
      void store.getInventory().then((res) => {
        if (gone || asked !== bagAsked) return;
        if (!res.ok) {
          closeBag();
          bagNotice("toastBagUnavailable");
          return;
        }
        const cells = showBag(bagOf(res.data.items), res.data.rev);
        const look = props.pageLook();
        if (look) bag.setPageLook(look);
        bagState = "open";
        bag.open(cells);
        targeting.announce(message("bagOpened", String(cells.length)));
      });
    };
    const takeFromBag = (id: string) => {
      const item = bagItems.get(id);
      if (bagState !== "open" || !item) return;
      // The game is paused while the bag is open. Keep the item saved in
      // the bag if we cannot allocate its body and view on this page.
      if (!props.canArrive()) {
        targeting.notice(message("toastGrabRefused"), TOAST_MS);
        return;
      }
      const asked = bagAsked;
      bagState = "taking";
      void store.takeItem(id, bagRev).then(async (res) => {
        if (gone || asked !== bagAsked) return;
        if (res.ok) {
          closeBag();
          props.arrive({ ...item, held: true });
          targeting.announce(message("bagTook", itemName(item.snapshot)));
          return;
        }
        // Changed meanwhile (another tab, a link): read it again and show what's there now.
        const again = await store.getInventory();
        if (gone || asked !== bagAsked) return;
        if (!again.ok) {
          closeBag();
          bagNotice("toastBagUnavailable");
          return;
        }
        bagState = "open";
        bag.update(showBag(bagOf(again.data.items), again.data.rev));
        targeting.announce(message("bagChanged"));
      });
    };
    /** I with something in hand: into the bag, at the Store's rev (read again on a stale answer, 3 tries). */
    const stowHeld = async () => {
      const item = props.heldItem();
      if (!item) {
        // Lifted around the article: it can't be kept. Otherwise a grab or a throw is
        // waiting for its answer: say so, so the key is never silent.
        bagNotice(props.holdsProp() ? "toastBagCantStow" : "toastBagHandsBusy");
        return;
      }
      if (stowing) return;
      stowing = true;
      props.lockHands(true);
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const now = await store.getInventory();
          if (gone) return;
          if (!now.ok) continue;
          const res = await store.stowHeld(now.data.rev);
          if (gone) return;
          if (res.ok) {
            props.stowCarried(item.id);
            const stowed = message("bagStowed", itemName(item.snapshot));
            targeting.announce(stowed);
            noticeOnce("badges", "noticeBadges", stowed);
            return;
          }
          if (res.error === "full") {
            bagNotice("toastBagFull");
            return;
          }
          // stale (the Store moved on since the read): read again
        }
        bagNotice("toastBagUnavailable");
      } finally {
        stowing = false;
        if (!gone) props.lockHands(false);
      }
    };
    /**
     * A notice shown once per profile (M2 N3): the worker says whether this is the first
     * time. The live region keeps what it just announced (`after`), the notice behind it.
     */
    const noticesShown: string[] = [];
    const noticeOnce = (notice: "badges", key: string, after: string) =>
      void ask({ v: 1, t: "notice.once", notice }).then((reply) => {
        if (gone || !isRes(reply, isNoticeShown) || !reply.ok || !reply.data.show) return;
        noticesShown.push(notice);
        const text = message(key);
        targeting.notice(text, NOTICE_MS);
        targeting.announce(`${after} ${text}`);
      });
    const bag = createBag(
      screen,
      {
        title: message("bagTitle"),
        hint: message("bagHint"),
        empty: message("bagEmpty"),
        close: message("bagClose"),
        cellLabel: (name) => message("bagTake", name),
      },
      {
        take: (id) => takeFromBag(id),
        close: () => {
          if (bagState !== "taking") closeBag();
        },
      },
    );
    disposables.add(() => bag.destroy());

    disposables.listen(
      win,
      "keydown",
      (event) => {
        const e = event as KeyboardEvent;
        if (!e.isTrusted || e.defaultPrevented || play.keyboardSuspended()) return;
        // A retargeted focus from our own dialog is not a page editor. This
        // exception is only for an open modal, not the playtest panel.
        const ownModal = doc.activeElement === screen.host && (menu.view() !== null || bagState !== "closed");
        if (!ownModal && (doc.activeElement === screen.host || typingEvent(e, doc.activeElement))) return;
        // Esc closes the bag first; the pause menu opens only from play.
        if (isPauseKey(e, null)) {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat) return; // holding Escape is not a series of toggles
          if (bagState === "taking") return; // the Store is answering: the bag closes with its answer
          if (bagState !== "closed") closeBag();
          else if (menu.view() === "claim") answerClaim(false); // Esc on the claim card: leave him
          else if (menu.view() === null) pause();
          else unpause();
          return;
        }
        if (menu.view() !== null) return; // the page's while paused, I included
        if (!bagKeyIntent(e, null, DEFAULT_BINDINGS)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!isBagKey(e, null, DEFAULT_BINDINGS)) return;
        if (bagState === "open" || bagState === "opening") closeBag();
        else if (bagState === "closed" && props.handsBusy()) void stowHeld();
        else if (bagState === "closed") openBag();
      },
      { capture: true },
    );

    // S1 playtest build only: the tuning panel and the level inspector.
    if (import.meta.env.MODE === "playtest") {
      mountPlaytestTools({ doc, win, screenRoot: screen.root, screenHost: screen.host, documentRoot: layer.root, play, disposables, setCueStyle: (s) => targeting.setCueStyle(s), lab });
    }

    registry[GAME_INSTANCE_KEY] = {
      dismiss: end,
      namespace: () => session.namespace(),
      status: () => ({
        page,
        ...play.status(),
        menu: menu.view(),
        privacy: { shown: menu.consentShown(), sharesStats: consentNow.sharesStats() },
        store: { suspended: session.suspended() },
        bag: { state: bagState, shown: bag.shown(), stowing },
        cache: { ...cache },
        notices: { shown: [...noticesShown] },
        ghost: { recording: recorder ? { bytes: recorder.bytes(), full: recorder.full, frames: recorder.frames() } : null, replay: replay?.status() ?? null },
      }),
      level: () => play.level(),
      setDensity: (density) => play.setDensity(density),
      // Playtest builds: the cue's look, and the movement values (the lab's Settings sheet).
      ...(import.meta.env.MODE === "playtest" ? { setCueStyle: (s: CueStyle) => targeting.setCueStyle(s), setTuning: (c: Partial<Tuning>) => play.setTuning({ ...play.tuning(), ...c }),
        // Everything that moves follows the lab's clock: the game, the grab cue, the hit effects.
        setTimeScale: (scale: number) => { play.setTimeScale(scale); const r = play.timeScale(); targeting.setCueRate(r); reactions.setRate(r); },
        timeScale: () => play.timeScale(),
        labTrace: () => play.trace(),
        setCamera: (c: Partial<CameraTuning>) => play.setCamera(c),
        seeBehind: (on: boolean) => props.seeBehind(on),
        showPlane: (plane: DrawPlane, on: boolean) => props.showPlane(plane, on),
        layerHosts: () => [layer.host, screen.host],
        // The lab's glove as a hand (G2): document px; the joint follows on the game's own steps.
        gloveTake: (x: number, y: number) => props.glove?.take(x, y) ?? "none",
        gloveTo: (x: number, y: number) => props.glove?.to(x, y),
        gloveLetGo: () => props.glove?.letGo(),
        gloveHeld: () => props.glove?.held() ?? null,
        stepFrame: () => { play.stepFrame(); targeting.stepCue(1000 / 60); reactions.step(1000 / 60); },
        jayAngles: () => { const a = jay.look.angles(); return a && jay.frame ? { ...a, motion: jay.frame.motion } : null; },
        jayAt: (clientX: number, clientY: number) => {
          const parts = jay.look.partAt(clientX, clientY);
          return parts && jay.frame ? { parts, motion: jay.frame.motion, phase: jay.frame.phase } : null;
        } } : {}),
      // End-to-end builds only: grab at a document point, as if it were in reach.
      ...(import.meta.env.MODE === "e2e"
        ? {
            setDebrisCanvas: (enabled: boolean) => props.setDebrisCanvas(enabled),
            setPieceRenderer: (kind: string) => props.setPieceRenderer(kind),
            // Synthetic browser event on a real candidate canvas, not a generic
            // game fault. Wait for the next mount so tests do not race a short flight.
            loseNextDebrisContext: () => new Promise<boolean>((resolve) => {
              let finished = false;
              let timer = 0;
              const done = (result: boolean) => {
                if (finished) return;
                finished = true;
                observer.disconnect();
                win.clearTimeout(timer);
                resolve(result);
              };
              const trigger = () => {
                const canvas = layer.root.querySelector("canvas.ww-debris");
                if (!canvas) return;
                done(true);
                canvas.dispatchEvent(new Event("contextlost"));
              };
              const observer = new MutationObserver(trigger);
              observer.observe(layer.root, { childList: true });
              timer = win.setTimeout(() => done(false), 15_000);
              disposables.add(() => done(false));
              trigger();
            }),
            commandLog: () => play.commandLog(),
            transactions: () => structuredClone(txLog),
            // Proves the trace actually attributes a synchronous forced layout to
            // the injected game.js. The test runs this before its play marker.
            forceLayoutProbe: () => {
              const probe = doc.createElement("div");
              probe.style.cssText = "position:absolute;display:block;visibility:hidden;contain:strict;width:7px;height:1px";
              layer.root.append(probe);
              try {
                const before = probe.getBoundingClientRect().width;
                probe.style.width = "17px";
                return { before, after: probe.getBoundingClientRect().width };
              } finally { probe.remove(); }
            },
            grabAt: (p: { x: number; y: number; grain?: "character" | "word" | "element" }) => props.grabAt(p.x, p.y, p.grain),
            holdGrabReply: () => {
              if (grabBarrier) throw new Error("grab barrier already armed");
              let release!: () => void;
              const wait = new Promise<void>(resolve => { release = resolve; });
              grabBarrier = { wait, release, ready: false, used: false };
            },
            grabReplyHeld: () => grabBarrier?.ready ?? false,
            releaseGrabReply: () => {
              grabBarrier?.release();
              grabBarrier = null;
            },
            roomSnapshot: () => localRoom.snapshot(),
            placeWizard: (p: { x: number; y: number; hold?: boolean }) => play.place(p.x, p.y, p.hold === true),
            interactPath: () => play.interactPath(),
            dropCarried: () => play.drop(),
            setDrawnCap: (n: number) => props.setDrawnCap(n),
            setDormantCap: (n: number) => props.setDormantCap(n),
            placePropAt: (p: { obj: string; x: number; y: number }) => props.placePropAt(p.obj as never, p.x, p.y),
            setHealAfter: (s: number) => play.setTuning({ ...play.tuning(), healAfter: s }),
            setCombat: (
              c: Partial<Pick<Tuning, "bugMax" | "bugSpawnEvery" | "hearts" | "hurtInvulnerable" | "bugSpeed" | "bugChaseSpeed" | "spiderMax" | "spiderSpawnEvery" | "spiderChaseLines">>,
            ) => play.setTuning({ ...play.tuning(), ...c }),
            bugs: () => play.bugs(),
            spiders: () => play.spiders(),
            injectFault: () => play.fault(),
            ghostRun: () => recorder?.run() ?? null,
            replayRun: (run: GhostRun) => replayRun(run),
            raceEcho: () => raceEcho(),
          }
        : {}),
    };
    disposables.add(() => {
      delete registry[GAME_INSTANCE_KEY];
    });

    // The back/forward cache (M2 N1, Section 7.4). A page going into the cache keeps
    // its game, paused: its run so far is saved, the bag closes. Coming back, the game
    // asks the worker (game.resume) before it plays again: if the game ended or moved
    // to another tab meanwhile, it tears down here (the page restores); otherwise the
    // props match the Store's hand again and play goes on. A page that unloads tears down.
    let resumeAsked = 0;
    const cache = { stored: 0, resumed: 0 };
    disposables.listen(win, "pagehide", (event) => {
      if (!(event as PageTransitionEvent).persisted) {
        teardown();
        return;
      }
      resumeAsked++;
      cache.stored++;
      play.park();
      closeBag();
      saveRun();
      recorder = newRecorder();
    });
    disposables.listen(win, "pageshow", (event) => {
      if (!(event as PageTransitionEvent).persisted) return;
      const asked = ++resumeAsked;
      // The restore's activation, the same the relay reports for it (H1, "Claims").
      const at = performance.timeOrigin + event.timeStamp;
      void ask({ v: 1, t: "game.resume", page, at }).then((reply) => {
        if (gone || asked !== resumeAsked) return;
        if (!isRes(reply, isArrivalOrNull) || !reply.ok || reply.data === null) {
          teardown(); // ended, moved to another tab, or no answer: this page restores
          return;
        }
        session.setNamespace(reply.data.ns);
        props.reconcile(reply.data.held);
        links.resumed();
        consentNow.adopt(reply.data.consent); // changed in another tab meanwhile, maybe (R3)
        cache.resumed++;
        play.unpark();
      });
    });
    const welcome = (arrival: Arrival) => {
      session.setNamespace(arrival.ns);
      if (arrival.held) props.arrive(arrival.held);
      if (arrival.keptInHand) targeting.notice(message("toastHeldBecauseFull"), TOAST_MS);
      consentNow.adopt(arrival.consent);
      // The first summon asks (ADR-021, decision 7): the game waits behind the card, and plays whatever the answer.
      if (!arrival.consent.asked && menu.view() === null) {
        play.pause();
        menu.openConsent();
      }
    };
    // Where's my wizard (M2 N3): the game runs in another tab, so this one waits behind
    // the claim card. Yes asks the worker to move it here (the old tab's game stops, the
    // item in hand comes along); No, Esc, tears this one down and leaves him there.
    let claiming = false;
    const answerClaim = (bring: boolean) => {
      if (!claiming) return;
      claiming = false;
      if (!bring) {
        tell({ v: 1, t: "game.claim", confirm: false, page });
        teardown();
        return;
      }
      void ask({ v: 1, t: "game.claim", confirm: true, page }).then((reply) => {
        if (gone) return;
        if (!isRes(reply, isArrival) || !reply.ok) {
          teardown(); // the worker couldn't move him: he stays where he is
          return;
        }
        menu.close();
        welcome(reply.data);
        if (menu.view() === null) play.unpause();
      });
    };
    announce(
      page,
      welcome,
      () => {
        if (gone) return;
        claiming = true;
        play.pause();
        menu.openClaim();
      },
      () => {
        if (!gone) teardown(); // not the holder: the page restores, and the worker keeps the game where it is
      },
    );
    return "started" as const;
  }, crashed);
};

/**
 * Runs `start`; if it throws, tears down with the crash (a crash always removes
 * our layers, Section 1.2; the crash makes the report, M1 PR I) and rethrows it. If teardown fails too, both errors are
 * thrown together, the crash first, so the real cause is never hidden.
 */
export const startOrTeardown = <T>(start: () => T, teardown: (crash: unknown) => void): T => {
  try {
    return start();
  } catch (crash) {
    try {
      teardown(crash);
    } catch (cleanupError) {
      throw new AggregateError([crash, cleanupError], "Game start-up crashed, and teardown failed too");
    }
    throw crash;
  }
};
