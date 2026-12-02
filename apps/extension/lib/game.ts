// The game's start-up (extension doc, Section 5.2): idempotency check,
// eligibility, page identity, the document layer with a placeholder wizard, and
// teardown on Escape, dismiss, page hide, a move to another tab, or a crash. Every
// element and listener goes through one Disposables registry, so the page is left
// exactly as it was.
//
// The game tells the service worker it started (game.ready, with its page), and
// that the player dismissed it (game.toggle); the worker then registers or
// unregisters the relay (ADR-016). Page hide tears our layers down but never ends
// the game: the relay brings it back on the next article or a back/forward restore.
import { contentRoot, createScanner, isEligibleArticle, readPageIdentity } from "@webwiz/adapters";
import { DEFAULT_TUNING } from "@webwiz/content";
import { createBridge, createDisposables, type Bridge, type RuntimeLike } from "@webwiz/platform";
import { isPush, isRes, type PageRef } from "@webwiz/protocol";
import { WIZARD_SIZE, createDocumentLayer, createPlaceholderWizard } from "@webwiz/render";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY, type GameInstance } from "./game-instance";
import { isDismissKey } from "./input";

export type StartResult = "started" | "already-running" | "ineligible" | "no-identity" | "orphaned";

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

/** Layout scanning per frame (Section 9: scanning ≤ 2 ms). */
const SCAN_BUDGET_MS = 2;

const defaultBridge = (): Bridge =>
  createBridge(() => (globalThis as unknown as { chrome?: { runtime?: RuntimeLike } }).chrome?.runtime);

const isNull = (x: unknown): x is null => x === null;

export const startGame = (win: Window = window, bridge: Bridge = defaultBridge()): StartResult => {
  const registry = globalThis as unknown as Record<string, GameInstance | boolean | undefined>;
  // Injection is idempotent: a second game.js finds the running instance and stops (Section 2.3).
  if (registry[GAME_INSTANCE_KEY]) return "already-running";

  const doc = win.document;
  // Toasts for these cases come with the screen layer (Section 5.2, step 3).
  if (!isEligibleArticle(doc)) return "ineligible";
  const page = readPageIdentity(doc, new URL(win.location.href));
  if (!page) return "no-identity";
  // No extension context (updated or removed since injection, Section 7.4): nothing to report to.
  if (!bridge.alive()) return "orphaned";

  const disposables = createDisposables();
  const teardown = () => disposables.disposeAll();
  /** Requests to the worker; an orphaned game (extension updated) tears down instead (Section 7.4). */
  const tell = (message: unknown): void => {
    if (!bridge.alive()) {
      teardown();
      return;
    }
    void bridge.send(message).then(
      (reply) => {
        if (!isRes(reply, isNull) || !reply.ok) console.warn("[web wizard] the service worker refused", message, reply);
      },
      () => teardown(),
    );
  };
  const announce = (page: PageRef) => tell({ v: 1, t: "game.ready", page });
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
  delete registry[GAME_ENDED_KEY];
  return startOrTeardown(() => {
    const layer = createDocumentLayer(doc, randomId());
    disposables.add(() => layer.destroy());
    const wizard = createPlaceholderWizard(layer);
    const spawn = spawnPoint(doc, win);
    wizard.moveTo(spawn.x, spawn.y);

    // Keep the layer the size of the page (Section 5.5's rescan triggers): window
    // size and zoom, and the body changing size when sections collapse or images load.
    disposables.listen(win, "resize", () => layer.resize());
    const observer = new ResizeObserver(() => layer.resize());
    observer.observe(doc.body);
    disposables.add(() => observer.disconnect());
    disposables.listen(win, "pagehide", teardown);
    disposables.listen(
      win,
      "keydown",
      (event) => {
        const e = event as KeyboardEvent;
        if (!isDismissKey(e, doc.activeElement)) return;
        e.preventDefault();
        e.stopPropagation();
        end();
      },
      { capture: true },
    );

    // The worker stops this game when the wizard moves to another tab.
    disposables.add(
      bridge.listen((message) => {
        if (isPush(message) && message.t === "game.stop") teardown();
      }),
    );

    // The layout scan: incremental, nearest the viewport first, within 2 ms per
    // frame (Sections 5.5 and 9). The game loop (slice 2, 2c) takes this over.
    const root = contentRoot(doc) as Element;
    const scanner = createScanner({ doc, win, root, density: DEFAULT_TUNING.density, now: () => win.performance.now() });
    let frame = 0;
    // Later frames run outside this start-up's try, so each one tears down on a crash itself.
    const scanFrame = () =>
      startOrTeardown(() => {
        frame = scanner.step(SCAN_BUDGET_MS) ? 0 : win.requestAnimationFrame(scanFrame);
      }, end);
    scanFrame();
    disposables.add(() => win.cancelAnimationFrame(frame));

    registry[GAME_INSTANCE_KEY] = {
      dismiss: end,
      status: () => ({ page, wizard: wizard.position(), scan: { density: scanner.density, ...scanner.progress } }),
      level: () => scanner.levelInput(),
      setDensity: (density) => {
        scanner.setDensity(density);
        win.cancelAnimationFrame(frame);
        scanFrame();
      },
    };
    disposables.add(() => {
      delete registry[GAME_INSTANCE_KEY];
    });
    announce(page);
    return "started" as const;
  }, end);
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
