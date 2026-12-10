// The game's start-up (extension doc, Section 5.2): idempotency check,
// eligibility, page identity, the document layer with a placeholder wizard, the
// pause menu (Escape), and teardown on dismiss, page hide, a move to another tab,
// or a crash ("The wizard tripped"). Every
// element and listener goes through one Disposables registry, so the page is left
// exactly as it was.
//
// The game tells the service worker it started (game.ready, with its page), and
// that the player dismissed it (game.toggle); the worker then registers or
// unregisters the relay (ADR-016). Page hide tears our layers down but never ends
// the game: the relay brings it back on the next article or a back/forward restore.
// Following a link (F on a touched page link, V or a click on a link prop; Section 7.3)
// sends game.linkUsed with the item in hand and navigates after the worker's
// acknowledgment; game.ready's reply hands that item to the next page's game.
import { contentRoot, isEligibleArticle, isSupportedEdition, readPageIdentity } from "@webwiz/adapters";
import { CLASSIFIER_RULES, DEFAULT_BINDINGS, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } from "@webwiz/content";
import { createBridge, createDisposables, type Bridge, type RuntimeLike } from "@webwiz/platform";
import { LocalRoomAuthority, isArrival, isPush, isRes, isShortcut, withLatency, type Item, type LatencyMs, type PageRef } from "@webwiz/protocol";
import {
  WIZARD_SIZE,
  createDocumentLayer,
  createPauseMenu,
  createPlaceholderWizard,
  createScreenLayer,
  showToast,
  type Toast,
} from "@webwiz/render";
import { controlsList, shortcutLine } from "./controls";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY, type GameInstance } from "./game-instance";
import { isPauseKey } from "./input";
import { createLinkTravel } from "./links";
import { startPlay } from "./play";
import { createProps } from "./props";
import { createReach } from "./reach";
import { createHitReactions } from "./reactions";
import { createTargeting } from "./targeting";
import { mountPlaytestTools } from "./playtest";

export type StartResult = "started" | "already-running" | "ineligible" | "other-edition" | "no-identity" | "orphaned";

/** How long a toast stays (Section 5.2, step 3). */
export const TOAST_MS = 4000;
/** How long a click on a link prop waits for a second click (a double click selects its text), ms. */
const LINK_CLICK_WAIT_MS = 350;
/** The toast on screen, kept across injections in the isolated world. */
const TOAST_KEY = "__webwizToast";

const randomId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `ww-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

/**
 * Where the wizard first stands: on top of the article's first paragraph that has
 * text and a box on screen, in document coordinates. Live pages start with an
 * empty, hidden <p class="mw-empty-elt">, so the first <p> won't do.
 */
const spawnPoint = (doc: Document, win: Window): { x: number; y: number } => {
  const paragraphs = [...(contentRoot(doc)?.querySelectorAll("p") ?? [])];
  const first = paragraphs.find((p) => p.textContent?.trim() && p.getClientRects().length > 0) ?? doc.body;
  const rect = first.getBoundingClientRect();
  return { x: Math.round(rect.left + win.scrollX), y: Math.max(0, Math.round(rect.top + win.scrollY - WIZARD_SIZE.h)) };
};


const defaultBridge = (): Bridge =>
  createBridge(() => (globalThis as unknown as { chrome?: { runtime?: RuntimeLike } }).chrome?.runtime);

const isNull = (x: unknown): x is null => x === null;

type I18n = { getMessage(key: string, substitutions?: string | string[]): string };
const chromeI18n = (): I18n | undefined => (globalThis as unknown as { chrome?: { i18n?: I18n } }).chrome?.i18n;
/** A locale string; its key if there's none (tests without the extension). */
const message = (key: string, substitution?: string): string => chromeI18n()?.getMessage(key, substitution) || key;

/** One toast at a time across injections in the isolated world: the newest replaces the last. */
const toast = (win: Window, text: string): void => {
  const toasts = globalThis as unknown as Record<string, Toast | undefined>;
  toasts[TOAST_KEY]?.remove();
  toasts[TOAST_KEY] = showToast(win, randomId(), text, TOAST_MS);
};

export const startGame = (win: Window = window, bridge: Bridge = defaultBridge()): StartResult => {
  const registry = globalThis as unknown as Record<string, GameInstance | boolean | undefined>;
  // Injection is idempotent: a second game.js finds the running instance and stops (Section 2.3).
  if (registry[GAME_INSTANCE_KEY]) return "already-running";

  const doc = win.document;
  // Toasts for these cases come with the screen layer (Section 5.2, step 3).
  if (!isEligibleArticle(doc)) return "ineligible";
  // Season 0 is English only (week 4 ruling 1): a toast, then nothing of ours is left.
  if (!isSupportedEdition(win.location.host)) {
    // Each summon injects game.js again: one toast at a time, the newest restarting its time.
    toast(win, message("toastOtherEdition"));
    return "other-edition";
  }
  const page = readPageIdentity(doc, new URL(win.location.href));
  if (!page) return "no-identity";
  // No extension context (updated or removed since injection, Section 7.4): nothing to report to.
  if (!bridge.alive()) return "orphaned";

  const disposables = createDisposables();
  const teardown = () => disposables.disposeAll();
  /** Requests to the worker; an orphaned game (extension updated) tears down instead (Section 7.4). */
  const tell = (request: unknown): void => {
    if (!bridge.alive()) {
      teardown();
      return;
    }
    void bridge.send(request).then(
      (reply) => {
        if (!isRes(reply, isNull) || !reply.ok) console.warn("[web wizard] the service worker refused", request, reply);
      },
      () => teardown(),
    );
  };
  /** A request whose reply matters: resolves with the reply, or null when there's none (orphaned: torn down). */
  const ask = async (request: unknown): Promise<unknown> => {
    if (!bridge.alive()) {
      teardown();
      return null;
    }
    try {
      return await bridge.send(request);
    } catch {
      teardown();
      return null;
    }
  };
  /** game.ready: the worker records the game and hands over the item carried in through a link (Section 7.3). */
  const announce = (page: PageRef, arrived: (item: Item) => void) =>
    void ask({ v: 1, t: "game.ready", page }).then((reply) => {
      if (!isRes(reply, isArrival) || !reply.ok) {
        console.warn("[web wizard] the service worker refused", "game.ready", reply);
        return;
      }
      if (reply.data.held) arrived(reply.data.held);
    });
  /**
   * The game ends here (Escape, the toolbar, a crash): mark the page, tear down,
   * and tell the worker, which forgets the game and unregisters the relay. A page
   * hide and a move to another tab only tear down: the game goes on elsewhere.
   */
  const end = () => {
    registry[GAME_ENDED_KEY] = true;
    teardown();
    tell({ v: 1, t: "game.toggle" });
  };
  /** A crash ends the game like a dismissal, then says so (M1 PR F). */
  const crashed = () => {
    end();
    toast(win, message("toastTripped"));
  };
  delete registry[GAME_ENDED_KEY];
  return startOrTeardown(() => {
    const layer = createDocumentLayer(doc, randomId());
    disposables.add(() => layer.destroy());
    const wizard = createPlaceholderWizard(layer);
    const spawn = spawnPoint(doc, win);

    // Keep the layer the size of the page (Section 5.5's rescan triggers): window
    // size and zoom, and the body changing size when sections collapse or images load.
    disposables.listen(win, "resize", () => layer.resize());
    const observer = new ResizeObserver(() => layer.resize());
    observer.observe(doc.body);
    disposables.add(() => observer.disconnect());
    disposables.listen(win, "pagehide", teardown);

    // The worker stops this game when the wizard moves to another tab.
    disposables.add(
      bridge.listen((message) => {
        if (isPush(message) && message.t === "game.stop") teardown();
      }),
    );

    // Play: the layout scan, the sim, input, drawing and the camera (Sections 5.5–5.11).
    const screen = createScreenLayer(doc, randomId());
    disposables.add(() => screen.destroy());

    // Room state through the local authority (ADR-011): its replies come after the
    // build's injected round trip (250 ms in the latency build, CI's second run).
    const latencyMs = Number((import.meta.env as Record<string, string | undefined>)["WXT_LATENCY_MS"] ?? 0) as LatencyMs;
    const room = withLatency(new LocalRoomAuthority().as("local"), {
      latencyMs,
      delay: (ms) => new Promise<void>((resolve) => win.setTimeout(resolve, ms)),
    });
    const i18n = chromeI18n();
    const props = createProps({
      doc,
      page,
      win,
      root: contentRoot(doc) as Element,
      layer,
      room,
      rules: CLASSIFIER_RULES,
      physics: DEFAULT_PROP_PHYSICS,
      gravityPx: DEFAULT_TUNING.gravity,
      now: () => win.performance.now(),
      // Read live: the playtest panel can change it (play starts below).
      healAfterS: () => play?.tuning().healAfter ?? DEFAULT_TUNING.healAfter,
      send: tell,
      // Nothing on the page matches it exactly, so it stays (ADR-023, as built E2): say so.
      refused: () => targeting.notice(i18n?.getMessage("toastGrabRefused") || "toastGrabRefused", TOAST_MS),
      held: (item) => tell({ v: 1, t: "game.held", held: item }),
    });
    disposables.add(() => props.dispose());
    // The reach ring (ADR-024, decision 1): the mouse grabs and throws near the wizard.
    // It answers once the pause menu exists (play draws before the menu is made).
    let menuClosed = (): boolean => false;
    const reach = createReach({
      win,
      layer,
      disposables,
      now: () => win.performance.now(),
      scroll: () => play?.scroll() ?? { x: 0, y: 0 },
      active: () => menuClosed(),
      click: (at, grain) => play.click(at, grain),
    });
    const targeting = createTargeting({
      win,
      root: contentRoot(doc) as Element,
      layer,
      screen,
      reading: () => props.reading(),
      classifier: props.classifier,
      t: (key) => i18n?.getMessage(key) ?? "",
      now: () => win.performance.now(),
      preview: (x, y, grain) => props.preview(x, y, grain),
      pointerInRing: () => reach.inRing(),
    });
    disposables.add(() => targeting.dispose());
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
    const links = createLinkTravel({
      win,
      root: contentRoot(doc) as Element,
      heldItem: () => props.heldItem(),
      linksTouching: (box, slack, withHeld) => props.linksTouching(box, slack, withHeld),
      heldLink: () => props.heldLink(),
      linkUsed: async (linkText, held) => {
        const reply = await ask({ v: 1, t: "game.linkUsed", linkText, held });
        return isRes(reply, isNull) && reply.ok;
      },
      notice: (key) => targeting.notice(message(key), TOAST_MS),
      navigate: (path) => win.location.assign(path),
    });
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
        if (menu.view() !== null || e.button !== 0) return;
        const [prop] = props.linksTouching({ x: e.pageX, y: e.pageY, w: 0, h: 0 }, 1, true);
        if (!prop) return;
        e.preventDefault();
        e.stopPropagation();
        win.clearTimeout(clickTimer);
        if (e.detail > 1) return;
        clickTimer = win.setTimeout(() => {
          if (win.getSelection()?.isCollapsed !== false) links.click(prop);
        }, LINK_CLICK_WAIT_MS);
      },
      { capture: true },
    );
    const play = startPlay({
      doc,
      win,
      root: contentRoot(doc) as Element,
      tuning: DEFAULT_TUNING,
      spawn,
      disposables,
      screen,
      draw: (x, y, w, h) => {
        wizard.moveTo(x, y);
        reach.moveTo(x + w / 2, y + h / 2);
      },
      aim: () => reach.aim(),
      // Frames run outside this start-up's try, so each one ends the game on a crash itself.
      guard: (work) => startOrTeardown(work, crashed),
      props,
      targeting,
      reactions,
      links,
      layerElements: () => [...layer.root.querySelectorAll("*")].filter((el) => el.localName !== "style").length,
    });

    // The pause menu (Section 2.3; ADR-021, decision 6): Esc stops the loop, frees
    // input and opens the menu; Esc again, or Resume, closes it and plays on.
    let shortcutAsked = 0;
    const menu = createPauseMenu(
      screen,
      {
        title: message("pauseTitle"),
        resume: message("pauseResume"),
        controls: message("pauseControls"),
        privacy: message("pausePrivacy"),
        dismiss: message("pauseDismiss"),
        back: message("pauseBack"),
        privacyLine: message("pausePrivacyStub"),
        bindings: controlsList(DEFAULT_BINDINGS, message),
      },
      {
        resume: () => unpause(),
        dismiss: () => end(),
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
    menuClosed = () => menu.view() === null;
    const pause = () => {
      play.pause();
      menu.open();
    };
    const unpause = () => {
      menu.close();
      play.unpause();
    };
    disposables.listen(
      win,
      "keydown",
      (event) => {
        const e = event as KeyboardEvent;
        if (!isPauseKey(e, doc.activeElement)) return;
        e.preventDefault();
        e.stopPropagation();
        if (menu.view() === null) pause();
        else unpause();
      },
      { capture: true },
    );

    // S1 playtest build only: the tuning panel and the level inspector.
    if (import.meta.env.MODE === "playtest") {
      mountPlaytestTools({ doc, win, screenRoot: screen.root, screenHost: screen.host, documentRoot: layer.root, play, disposables });
    }

    registry[GAME_INSTANCE_KEY] = {
      dismiss: end,
      status: () => ({ page, ...play.status(), menu: menu.view() }),
      level: () => play.level(),
      setDensity: (density) => play.setDensity(density),
      // End-to-end builds only: grab at a document point, as if it were in reach.
      ...(import.meta.env.MODE === "e2e"
        ? {
            grabAt: (p: { x: number; y: number; grain?: "character" | "word" | "element" }) => props.grabAt(p.x, p.y, p.grain),
            placeWizard: (p: { x: number; y: number }) => play.place(p.x, p.y),
            dropCarried: () => play.drop(),
            setHealAfter: (s: number) => play.setTuning({ ...play.tuning(), healAfter: s }),
            injectFault: () => play.fault(),
          }
        : {}),
    };
    disposables.add(() => {
      delete registry[GAME_INSTANCE_KEY];
    });
    announce(page, (item) => props.arrive(item));
    return "started" as const;
  }, crashed);
};

/**
 * Runs `start`; if it throws, tears down (a crash always removes our layers,
 * Section 1.2) and rethrows the crash. If teardown fails too, both errors are
 * thrown together, the crash first, so the real cause is never hidden.
 */
export const startOrTeardown = <T>(start: () => T, teardown: () => void): T => {
  try {
    return start();
  } catch (crash) {
    try {
      teardown();
    } catch (cleanupError) {
      throw new AggregateError([crash, cleanupError], "Game start-up crashed, and teardown failed too");
    }
    throw crash;
  }
};
