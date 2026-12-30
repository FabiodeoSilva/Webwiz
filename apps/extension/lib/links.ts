// Link travel (extension doc, Sections 5.11, 5.13 and 7.3; M1 PR H; ADR-024, decision
// 1). Interact (F) uses the link the wizard touches: its box overlaps the link's line
// boxes (Range.getClientRects, so a wrapped link counts by each line), or a link
// prop's box, never the held prop. The nearest to the wizard's hands wins. V travels
// through the held link prop; a click on a link prop does the same (ADR-023,
// decision 6).
//
// Only the allowlist decides (adapters/wikipedia/pageActions.ts): a link to a
// main-namespace article is followed; anything else shows its toast and does
// nothing. Following tells the worker first (game.linkUsed, with the item in hand)
// and navigates only after its acknowledgment, so the item is never lost.
//
// Since M2 A1, F also presses the article's show/hide toggles (Section 5.13's second
// row): the touched toggle gets click(), as the player's own press, and the page's
// script shows or hides the box; the level rescans from its observers (Section 5.5).
// Since M2 A2, F also plays an audio player in the article (the third row), or pauses
// it if it's playing: the key press is the user activation that playback needs.
//
// Touch is read from layout, so a press is handled in the task after the frame.
import { audioOf, decidePageAction, pageElementAt, toggleOf, wikiPath, type PageBox } from "@webwiz/adapters";
import { EDITION_NAMESPACES } from "@webwiz/content";
import { codePointStart, LINK_TEXT_MAX, type Item } from "@webwiz/protocol";
import type { Wizard } from "@webwiz/sim";
import { PORTAL_KICK } from "@webwiz/render";
import type { LinkProp } from "./props";

/** MediaWiki's show/hide controls (M2 A1) and audio players (M2 A2); the allowlist decides which may be pressed. */
const TOGGLES = ".mw-collapsible-toggle, audio";

/** How far around the wizard a link still counts as touched, px (a link prop carried overhead sits 2 px above). */
const TOUCH_SLACK_PX = 4;

/** A brief readable contact hold before following; not a sim lock or an extra input. */
export const PORTAL_KICK_CONTACT_MS = PORTAL_KICK.contact;
export const PORTAL_KICK_COMMIT_MS = PORTAL_KICK.commit;
export const PORTAL_KICK_TOTAL_MS = PORTAL_KICK.total;
export type PortalKickFrame = { point: { x: number; y: number }; facing: -1 | 1; progress: number };
const canKick = (w: Wizard): boolean => w.contact?.kind === "ground" && w.posture === "stand"
  && w.locomotion !== "slide" && Math.abs(w.vx) <= 80;

export type LinkTravelStatus = {
  /** The last interact: what it found and what came of it. */
  last: { touched: "page" | "prop" | null; outcome: "authorizing" | "followed" | "toggled" | "played" | "paused" | "blocked" | "refused" | "nothing"; reason: string | null; path: string | null } | null;
  travelling: boolean;
};

export type LinkTravelOptions = {
  win: Window;
  root: Element;
  /** The item in the wizard's hands, or null. */
  heldItem(): Item | null;
  linksTouching(box: PageBox, slack: number, withHeld: boolean): LinkProp[];
  /** The held prop, when it's a link. */
  heldLink(): LinkProp | null;
  /** game.linkUsed to the worker: resolves true once it has recorded it. */
  linkUsed(linkText: string, held: Item | null): Promise<boolean>;
  /** A short message on the HUD. */
  notice(key: "toastPortalOutside" | "toastPortalSealed"): void;
  /** Opt in to a presentation clock for F kicks. Omitted for reduced motion. */
  kickClock?(): number;
  /** Navigates the tab (location.assign; tests replace it). */
  navigate(path: string): void;
  /** The page's topmost element at a viewport point (pageElementAt; tests replace it). */
  hitAt?(x: number, y: number): Element | null;
};

type Touched = ({ kind: "page"; el: Element } | { kind: "prop"; prop: LinkProp }) & {
  distance: number; point: { x: number; y: number };
};
type Kick = { target: Touched; path: string; source: string; start: number; facing: -1 | 1 };

type Edges = { left: number; top: number; right: number; bottom: number };

const distanceTo = (r: Edges, x: number, y: number): number =>
  Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

/** A laid-out box (not an empty one) meeting the wizard's. */
const overlaps = (r: DOMRect, b: Edges): boolean =>
  r.width > 0 && r.left <= b.right && r.right >= b.left && r.top <= b.bottom && r.bottom >= b.top;

const linkText = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.slice(0, codePointStart(flat, Math.min(flat.length, LINK_TEXT_MAX)));
};

export const createLinkTravel = (o: LinkTravelOptions) => {
  let pending: { wizard: Wizard; animate: boolean } | null = null;
  let strike: Kick | null = null;
  let recovery: Kick | null = null;
  let generation = 0;
  let disposed = false;
  let travelling = false;
  let last: LinkTravelStatus["last"] = null;
  const page = () => new URL(o.win.location.href);
  const hitAt = o.hitAt ?? ((x: number, y: number) => pageElementAt(o.win.document, x, y));

  /**
   * Whether the player can see the link they kicked (R5, rule 8): rendered and visible,
   * and on top at the middle of one of its line boxes on screen, so a link under a
   * cover, an invisible one or one off screen is never followed.
   */
  const exposed = (a: Element): boolean => {
    if (!a.isConnected) return false;
    const check = (a as { checkVisibility?: (o?: object) => boolean }).checkVisibility;
    if (typeof check === "function" && !check.call(a, { checkOpacity: true, checkVisibilityCSS: true })) return false;
    const range = o.win.document.createRange();
    range.selectNodeContents(a);
    return [...range.getClientRects()].some((r) => {
      if (r.width <= 0 || r.height <= 0) return false;
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      if (x < 0 || y < 0 || x >= o.win.innerWidth || y >= o.win.innerHeight) return false;
      const hit = hitAt(x, y);
      return hit !== null && a.contains(hit);
    });
  };
  /** What the browser would follow: the anchor's own resolution, <base> and all. */
  const resolvedHref = (a: Element): string => (a as { href?: unknown }).href as string ?? "";

  /** Page links whose line boxes meet the wizard's box, and touched link props; nearest to the hands first. */
  const touched = (w: Wizard): Touched[] => {
    const sx = o.win.scrollX;
    const sy = o.win.scrollY;
    const s = TOUCH_SLACK_PX;
    const box: Edges = { left: w.x - sx - s, top: w.y - sy - s, right: w.x + w.w - sx + s, bottom: w.y + w.h - sy + s };
    const hands = { x: w.x + w.w / 2 - sx, y: w.y + w.h * 0.4 - sy };
    const out: Touched[] = [];
    // Pick an actual point on the touched line/prop, near the striking foot.
    const pointOf = (r: Edges) => ({
      x: Math.max(r.left, Math.min(r.right, hands.x + w.facing * 12)) + sx,
      y: Math.max(r.top, Math.min(r.bottom, w.y + w.h - sy - 10)) + sy,
    });
    const range = o.win.document.createRange();
    for (const toggle of o.root.querySelectorAll(TOGGLES)) {
      const r = toggle.getBoundingClientRect();
      if (overlaps(r, box)) out.push({ kind: "page", el: toggle, distance: distanceTo(r, hands.x, hands.y), point: pointOf(r) });
    }
    for (const a of o.root.querySelectorAll("a[href]")) {
      if (a.getAttribute("href")?.startsWith("#")) continue; // a place on this page (a footnote): not travel
      const bounds = a.getBoundingClientRect();
      if (!overlaps(bounds, box)) continue;
      range.selectNodeContents(a);
      const lines = [...range.getClientRects()].filter((r) => overlaps(r, box));
      if (lines.length === 0) continue;
      const best = lines.reduce((a, b) => distanceTo(a, hands.x, hands.y) <= distanceTo(b, hands.x, hands.y) ? a : b);
      out.push({ kind: "page", el: a, distance: distanceTo(best, hands.x, hands.y), point: pointOf(best) });
    }
    for (const prop of o.linksTouching({ x: w.x, y: w.y, w: w.w, h: w.h }, s, false)) {
      const r = { left: prop.box.x - sx, top: prop.box.y - sy, right: prop.box.x + prop.box.w - sx, bottom: prop.box.y + prop.box.h - sy };
      out.push({ kind: "prop", prop, distance: distanceTo(r, hands.x, hands.y), point: pointOf(r) });
    }
    return out.sort((a, b) => a.distance - b.distance);
  };

  /**
   * Tell the worker, then go: only after its acknowledgment (Section 7.3). A page link is
   * frozen here (R5): its element, resolved address, visibility and connection; all are
   * checked again after the reply, just before navigating, and any change aborts.
   */
  const follow = (path: string, text: string, touchedKind: "page" | "prop", anchor: Element | null = null) => {
    if (travelling || disposed) return;
    travelling = true;
    pending = null;
    const token = ++generation;
    const source = page().href;
    const frozen = anchor ? resolvedHref(anchor) : null;
    const unchanged = () => anchor === null || (
      resolvedHref(anchor) === frozen && exposed(anchor)
      && decidePageAction(anchor, page(), EDITION_NAMESPACES).allowed && wikiPath(anchor, page(), EDITION_NAMESPACES) === path
    );
    last = { touched: touchedKind, outcome: "authorizing", reason: null, path };
    void o.linkUsed(linkText(text), o.heldItem()).then(
      (ok) => {
        if (disposed || token !== generation) return;
        if (ok && page().href === source && unchanged()) {
          last = { touched: touchedKind, outcome: "followed", reason: null, path };
          o.navigate(path);
          return;
        }
        travelling = false;
        last = { touched: touchedKind, outcome: "refused", reason: null, path };
      },
      () => {
        if (disposed || token !== generation) return;
        travelling = false;
        last = { touched: touchedKind, outcome: "refused", reason: null, path };
      },
    );
  };

  /** A link prop: its href was checked against the allowlist's rules when it was lifted (wikiPath). */
  const useProp = (prop: LinkProp) => {
    if (prop.href === null) {
      last = { touched: "prop", outcome: "blocked", reason: "not-allowlisted", path: null };
      o.notice("toastPortalSealed");
      return;
    }
    follow(prop.href, prop.text, "prop");
  };

  const usePage = (el: Element) => {
    const decision = decidePageAction(el, page(), EDITION_NAMESPACES);
    if (decision.allowed && decision.kind === "local-toggle") {
      // The player's key press: the page's own script shows or hides the box.
      (toggleOf(el, page(), EDITION_NAMESPACES) as HTMLElement | null)?.click();
      last = { touched: "page", outcome: "toggled", reason: null, path: null };
      return;
    }
    if (decision.allowed && decision.kind === "audio") {
      const audio = audioOf(el, page(), EDITION_NAMESPACES) as HTMLMediaElement | null;
      if (!audio) return;
      const play = audio.paused;
      if (play) void audio.play().catch(() => undefined); // a file that won't load: the page's player says so
      else audio.pause();
      last = { touched: "page", outcome: play ? "played" : "paused", reason: null, path: null };
      return;
    }
    const path = decision.allowed && decision.kind === "wiki-link" ? wikiPath(el, page(), EDITION_NAMESPACES) : null;
    if (path === null) {
      const reason = decision.allowed ? "not-allowlisted" : decision.reason;
      last = { touched: "page", outcome: "blocked", reason, path: null };
      o.notice(reason === "leaves-wiki" ? "toastPortalOutside" : "toastPortalSealed");
      return;
    }
    const anchor = el.closest("a[href]");
    if (!anchor || !exposed(anchor)) {
      // Hidden or covered: the player can't see what they'd follow (R5).
      last = { touched: "page", outcome: "blocked", reason: "hidden", path: null };
      o.notice("toastPortalSealed");
      return;
    }
    follow(path, el.textContent ?? "", "page", anchor);
  };

  const eligiblePath = (t: Touched): string | null => {
    if (t.kind === "prop") return t.prop.href;
    const d = decidePageAction(t.el, page(), EDITION_NAMESPACES);
    return d.allowed && d.kind === "wiki-link" ? wikiPath(t.el, page(), EDITION_NAMESPACES) : null;
  };
  const sameTarget = (a: Touched, b: Touched): boolean =>
    a.kind === "page" ? b.kind === "page" && a.el === b.el : b.kind === "prop" && a.prop.obj === b.prop.obj;
  const use = (t: Touched) => t.kind === "page" ? usePage(t.el) : useProp(t.prop);
  const cancelKick = () => {
    if (strike) last = { touched: strike.target.kind, outcome: "nothing", reason: null, path: null };
    strike = recovery = null;
    pending = null;
  };

  return {
    /** Back from the back/forward cache (M2 N1). Ignore acknowledgments from the old visit. */
    resumed() {
      generation++;
      travelling = false;
      cancelKick();
    },
    /** Teardown cannot be followed by a late navigation from an old acknowledgment. */
    dispose() {
      disposed = true;
      generation++;
      cancelKick();
    },
    cancelKick,
    /** The interact key (inside the frame): handled after it. */
    press(wizard: Wizard, animate = true) {
      if (!travelling && !strike && !disposed) pending = { wizard: { ...wizard }, animate };
    },
    kickBusy: () => pending !== null || strike !== null || recovery !== null || travelling,
    hasPending: () => pending !== null || (strike !== null && o.kickClock !== undefined && o.kickClock() - strike.start >= PORTAL_KICK_COMMIT_MS),
    /** Presentation read only, no layout; cancel if movement interrupts the kick. */
    kickFrame(wizard: Wizard): PortalKickFrame | null {
      const k = strike ?? recovery;
      if (!k || !o.kickClock) return null;
      if (!canKick(wizard)) {
        cancelKick();
        return null;
      }
      const elapsed = Math.max(0, o.kickClock() - k.start);
      if (elapsed >= PORTAL_KICK_TOTAL_MS && !strike) {
        recovery = null;
        return null;
      }
      // Windup is held at contact if a frame was dropped before the task can commit.
      const progress = Math.min(strike ? PORTAL_KICK_COMMIT_MS : PORTAL_KICK_TOTAL_MS, elapsed) / PORTAL_KICK_TOTAL_MS;
      return { point: k.target.point, facing: k.facing, progress };
    },
    /** The task after the frame: select once; then revalidate the same target at impact. */
    afterFrame(wizard?: Wizard) {
      if (travelling || disposed) return;
      if (strike && o.kickClock && o.kickClock() - strike.start >= PORTAL_KICK_COMMIT_MS) {
        const k = strike;
        strike = null;
        // Never retarget to another link. A changed href, removed prop or moved page cancels.
        const found = wizard && canKick(wizard) && page().href === k.source
          ? touched(wizard).find((t) => sameTarget(t, k.target) && eligiblePath(t) === k.path)
          : undefined;
        if (!found || Math.hypot(found.point.x - k.target.point.x, found.point.y - k.target.point.y) > 12) {
          recovery = null;
          last = { touched: k.target.kind, outcome: "nothing", reason: null, path: null };
          return;
        }
        recovery = k;
        use(found);
        return;
      }
      const request = pending;
      pending = null;
      if (!request || strike) return;
      const first = touched(request.wizard)[0];
      if (!first) {
        last = { touched: null, outcome: "nothing", reason: null, path: null };
        return;
      }
      const path = eligiblePath(first);
      if (request.animate && o.kickClock && path !== null && canKick(request.wizard)) {
        const w = request.wizard;
        const dx = first.point.x - (w.x + w.w / 2);
        strike = { target: first, path, source: page().href, start: o.kickClock(), facing: Math.abs(dx) < 2 ? w.facing : dx > 0 ? 1 : -1 };
        recovery = null;
        return;
      }
      // Audio/toggles, airborne or fast-moving F, and reduced motion keep the original immediate path.
      use(first);
    },
    /** End-to-end builds: the path F would follow now (its first touch), or null; reads layout, changes nothing. */
    aimedPath: (wizard: Wizard): string | null => {
      const first = touched(wizard)[0];
      if (!first) return null;
      if (first.kind === "page") {
        const anchor = first.el.closest("a[href]");
        if (anchor && !exposed(anchor)) return null; // F would be blocked: not seen (R5)
      }
      return eligiblePath(first);
    },
    /** V: travel through the held link prop; with no link in hand, nothing. */
    travelHeld() {
      if (travelling || strike || disposed) return;
      const prop = o.heldLink();
      if (prop) useProp(prop);
      else last = { touched: null, outcome: "nothing", reason: null, path: null };
    },
    /** A click on a link prop (ADR-023, decision 6). */
    click(prop: LinkProp) {
      if (!travelling && !strike && !disposed) useProp(prop);
    },
    status: (): LinkTravelStatus => ({ last, travelling }),
  };
};

export type LinkTravel = ReturnType<typeof createLinkTravel>;
