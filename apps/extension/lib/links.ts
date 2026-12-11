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
import { audioOf, decidePageAction, toggleOf, wikiPath, type PageBox } from "@webwiz/adapters";
import { EDITION_NAMESPACES } from "@webwiz/content";
import { codePointStart, LINK_TEXT_MAX, type Item } from "@webwiz/protocol";
import type { Wizard } from "@webwiz/sim";
import type { LinkProp } from "./props";

/** MediaWiki's show/hide controls (M2 A1) and audio players (M2 A2); the allowlist decides which may be pressed. */
const TOGGLES = ".mw-collapsible-toggle, audio";

/** How far around the wizard a link still counts as touched, px (a link prop carried overhead sits 2 px above). */
const TOUCH_SLACK_PX = 4;

export type LinkTravelStatus = {
  /** The last interact: what it found and what came of it. */
  last: { touched: "page" | "prop" | null; outcome: "followed" | "toggled" | "played" | "paused" | "blocked" | "refused" | "nothing"; reason: string | null; path: string | null } | null;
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
  /** Navigates the tab (location.assign; tests replace it). */
  navigate(path: string): void;
};

type Touched = { kind: "page"; el: Element; distance: number } | { kind: "prop"; prop: LinkProp; distance: number };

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
  let pending: Wizard | null = null;
  let travelling = false;
  let last: LinkTravelStatus["last"] = null;
  const page = () => new URL(o.win.location.href);

  /** Page links whose line boxes meet the wizard's box, and touched link props; nearest to the hands first. */
  const touched = (w: Wizard): Touched[] => {
    const sx = o.win.scrollX;
    const sy = o.win.scrollY;
    const s = TOUCH_SLACK_PX;
    const box: Edges = { left: w.x - sx - s, top: w.y - sy - s, right: w.x + w.w - sx + s, bottom: w.y + w.h - sy + s };
    const hands = { x: w.x + w.w / 2 - sx, y: w.y + w.h * 0.4 - sy };
    const out: Touched[] = [];
    const range = o.win.document.createRange();
    for (const toggle of o.root.querySelectorAll(TOGGLES)) {
      const r = toggle.getBoundingClientRect();
      if (overlaps(r, box)) out.push({ kind: "page", el: toggle, distance: distanceTo(r, hands.x, hands.y) });
    }
    for (const a of o.root.querySelectorAll("a[href]")) {
      if (a.getAttribute("href")?.startsWith("#")) continue; // a place on this page (a footnote): not travel
      const bounds = a.getBoundingClientRect();
      if (!overlaps(bounds, box)) continue;
      range.selectNodeContents(a);
      const lines = [...range.getClientRects()].filter((r) => overlaps(r, box));
      if (lines.length === 0) continue;
      out.push({ kind: "page", el: a, distance: Math.min(...lines.map((r) => distanceTo(r, hands.x, hands.y))) });
    }
    for (const prop of o.linksTouching({ x: w.x, y: w.y, w: w.w, h: w.h }, s, false)) {
      const r = { left: prop.box.x - sx, top: prop.box.y - sy, right: prop.box.x + prop.box.w - sx, bottom: prop.box.y + prop.box.h - sy };
      out.push({ kind: "prop", prop, distance: distanceTo(r, hands.x, hands.y) });
    }
    return out.sort((a, b) => a.distance - b.distance);
  };

  /** Tell the worker, then go: only after its acknowledgment (Section 7.3). */
  const follow = (path: string, text: string, touchedKind: "page" | "prop") => {
    if (travelling) return;
    travelling = true;
    last = { touched: touchedKind, outcome: "followed", reason: null, path };
    void o.linkUsed(linkText(text), o.heldItem()).then(
      (ok) => {
        if (ok) {
          o.navigate(path);
          return;
        }
        travelling = false;
        last = { touched: touchedKind, outcome: "refused", reason: null, path };
      },
      () => {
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
    follow(path, el.textContent ?? "", "page");
  };

  return {
    /** Back from the back/forward cache (M2 N1): the link followed was left behind, so links can be followed again. */
    resumed() {
      travelling = false;
      pending = null;
    },
    /** The interact key (inside the frame): handled after it. */
    press(wizard: Wizard) {
      if (!travelling) pending = { ...wizard };
    },
    hasPending: () => pending !== null,
    /** The task after the frame: what does the wizard touch? */
    afterFrame() {
      const w = pending;
      pending = null;
      if (!w || travelling) return;
      const first = touched(w)[0];
      if (!first) {
        last = { touched: null, outcome: "nothing", reason: null, path: null };
        return;
      }
      if (first.kind === "page") usePage(first.el);
      else useProp(first.prop);
    },
    /** V: travel through the held link prop; with no link in hand, nothing. */
    travelHeld() {
      if (travelling) return;
      const prop = o.heldLink();
      if (prop) useProp(prop);
      else last = { touched: null, outcome: "nothing", reason: null, path: null };
    },
    /** A click on a link prop (ADR-023, decision 6). */
    click(prop: LinkProp) {
      if (!travelling) useProp(prop);
    },
    status: (): LinkTravelStatus => ({ last, travelling }),
  };
};

export type LinkTravel = ReturnType<typeof createLinkTravel>;
