// The mouse near the wizard (ADR-024, decision 1). The reach ring is ours: inside
// it a click grabs the character under the pointer, a double click its word, and a
// click while holding throws toward the pointer. Outside it the layer stays
// click-through, so the page keeps its own mouse (links, selection), and nothing of
// the page's is ever prevented.
//
// The pointer is followed with a passive listener only; its document position is its
// last viewport position plus the scroll play last read after a frame, so nothing here
// reads layout (ADR-019).
import { AIM_RECENT_MS, DEFAULT_TUNING, REACH_RING_PX } from "@webwiz/content";
import type { Disposables } from "@webwiz/platform";
import { createReachRing, JAY_HEIGHT_PX, type DocumentLayer } from "@webwiz/render";

/** The ring around his drawn body: REACH_RING_PX's margin past his box, kept for a 220 px body (M3). */
export const RING_PX = REACH_RING_PX + (JAY_HEIGHT_PX - DEFAULT_TUNING.wizardHeight) / 2;

type Point = { x: number; y: number };

/** How long a click waits for a second one (a double click grabs the word), ms. */
export const RING_CLICK_WAIT_MS = 350;

export type ReachOptions = {
  win: Window;
  layer: DocumentLayer;
  disposables: Disposables;
  now: () => number;
  /** The page's scroll as last read after a frame (never read here: the frame mustn't force layout). */
  scroll(): Point;
  /** Clicks count only while playing (not while the pause menu is open). */
  active(): boolean;
  /** A held prop throws immediately; double-click disambiguation is only for grabbing. */
  holding?(): boolean;
  /** A click in the ring, at a document point: a character, or (double click) its word. */
  click(at: Point, grain: "character" | "word"): void;
};

export const createReach = (o: ReachOptions) => {
  const { win } = o;
  const ring = createReachRing(o.layer, RING_PX);
  o.disposables.add(() => ring.destroy());
  /** The pointer in the viewport, and when it last moved; null once it leaves the window. */
  let client: (Point & { at: number }) | null = null;
  let centre: Point | null = null;

  const pointer = (): Point | null => {
    if (!client) return null;
    const s = o.scroll();
    return { x: client.x + s.x, y: client.y + s.y };
  };
  const inRing = (): Point | null => {
    const p = pointer();
    if (!p || !centre) return null;
    return Math.hypot(p.x - centre.x, p.y - centre.y) <= RING_PX ? p : null;
  };
  const update = () => ring.setShown(o.active() && inRing() !== null);

  o.disposables.listen(
    win,
    "pointermove",
    (event) => {
      const e = event as PointerEvent;
      client = { x: e.clientX, y: e.clientY, at: o.now() };
      update();
    },
    { passive: true, capture: true },
  );
  o.disposables.listen(
    win.document.documentElement,
    "pointerleave",
    () => {
      client = null;
      update();
    },
    { passive: true },
  );

  // Clicks on anything of ours inside the ring (the ring, or a hole's catcher in it);
  // a single click waits out the double-click time.
  let timer = 0;
  let threwAt = -Infinity;
  o.disposables.add(() => win.clearTimeout(timer));
  o.disposables.listen(o.layer.root, "click", (event) => {
    const e = event as MouseEvent;
    const at = { x: e.pageX, y: e.pageY };
    if (!centre || Math.hypot(at.x - centre.x, at.y - centre.y) > RING_PX) return; // a catcher's own, outside
    if (!e.isTrusted) return;
    e.stopPropagation(); // ours: the page's listeners don't hear a click it never got
    if (!o.active() || e.button !== 0) return;
    const hadFirst = timer !== 0;
    win.clearTimeout(timer);
    timer = 0;
    // A second click without a pending first (e.g. pause, blur, late double
    // click) cannot become a new gesture or throw the just-acquired item.
    if (e.detail >= 2 && !hadFirst && o.now() - threwAt > RING_CLICK_WAIT_MS) return;
    if (o.holding?.()) {
      if (e.detail >= 2 && (hadFirst || o.now() - threwAt <= RING_CLICK_WAIT_MS)) return;
      threwAt = o.now();
      o.click(at, "character");
      return;
    }
    if (e.detail >= 2 && o.now() - threwAt <= RING_CLICK_WAIT_MS) return;
    if (e.detail >= 2) {
      o.click(at, "word");
      return;
    }
    timer = win.setTimeout(() => {
      timer = 0;
      // The player may have moved, paused or acquired an item during the wait.
      if (o.active() && !o.holding?.() && centre && Math.hypot(at.x - centre.x, at.y - centre.y) <= RING_PX) o.click(at, "character");
    }, RING_CLICK_WAIT_MS);
  });

  return {
    /** Never reinterpret a click from before a focus or modal transition. */
    cancelGesture() { win.clearTimeout(timer); timer = 0; threwAt = -Infinity; client = null; ring.setShown(false); },
    /** Centres the ring on the wizard's drawn centre (inside the frame: writes only). */
    moveTo(cx: number, cy: number) {
      centre = { x: cx, y: cy };
      ring.moveTo(cx, cy);
      update();
    },
    /** The pointer, when it's in the ring (document px). */
    inRing,
    /** Where E throws: the pointer, if the mouse moved in the last 2 s (ADR-024, decision 1). */
    aim: (): Point | null => (client && o.now() - client.at <= AIM_RECENT_MS ? pointer() : null),
  };
};

export type Reach = ReturnType<typeof createReach>;
