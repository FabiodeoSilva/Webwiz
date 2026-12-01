// The game's start-up, slice 1 (extension doc, Section 5.2): idempotency check,
// eligibility, page identity, the document layer with a placeholder wizard, and
// teardown on Escape, dismiss, page hide or crash. Every element and listener goes
// through one Disposables registry, so the page is left exactly as it was.
import { contentRoot, isEligibleArticle, readPageIdentity } from "@webwiz/adapters";
import { createDisposables } from "@webwiz/platform";
import { WIZARD_SIZE, createDocumentLayer, createPlaceholderWizard } from "@webwiz/render";
import { GAME_INSTANCE_KEY, type GameInstance } from "./game-instance";
import { isDismissKey } from "./input";

export type StartResult = "started" | "already-running" | "ineligible" | "no-identity";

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

export const startGame = (win: Window = window): StartResult => {
  const registry = globalThis as unknown as Record<string, GameInstance | undefined>;
  // Injection is idempotent: a second game.js finds the running instance and stops (Section 2.3).
  if (registry[GAME_INSTANCE_KEY]) return "already-running";

  const doc = win.document;
  // Toasts for these cases come with the screen layer (Section 5.2, step 3).
  if (!isEligibleArticle(doc)) return "ineligible";
  const page = readPageIdentity(doc, new URL(win.location.href));
  if (!page) return "no-identity";

  const disposables = createDisposables();
  const teardown = () => disposables.disposeAll();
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
        teardown();
      },
      { capture: true },
    );

    registry[GAME_INSTANCE_KEY] = { dismiss: teardown, status: () => ({ page, wizard: wizard.position() }) };
    disposables.add(() => {
      delete registry[GAME_INSTANCE_KEY];
    });
    return "started" as const;
  }, teardown);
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
