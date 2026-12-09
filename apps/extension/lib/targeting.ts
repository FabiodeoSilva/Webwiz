// Targeting (extension doc, Section 5.11; ADR-021, decisions 3, 4 and 10): affordance
// hints on up to 10 elements in reach, nearest first; one selected target, named in
// the HUD; Tab cycles; Q opens the inspect card for the selected target.
//
// Everything here reads layout (boxes, computed styles), so it runs in the task after
// the frame, never inside the frame (ADR-019). The frame only asks whether it's due.
import { targetsInReach, type Classifier, type Reading, type Target } from "@webwiz/adapters";
import {
  HINT_REACH_PX,
  INSPECT_CSS_PROPERTIES,
  INSPECT_FALLBACK_PREFIX,
  INSPECT_MESSAGE_PREFIX,
  MAX_HINTS,
  TARGET_KINDS,
} from "@webwiz/content";
import { createHints, createHud, type DocumentLayer, type InspectCard, type ScreenLayer } from "@webwiz/render";
import type { Level, Wizard } from "@webwiz/sim";

/** Targets are looked for again when the wizard has moved this far, px, or this long has passed, ms. */
const MOVE_PX = 4;
const REFRESH_MS = 250;
/** How much of a target's text names it in the HUD, characters. */
const NAME_CHARS = 40;
const VALUE_CHARS = 60;

export type TargetingStatus = {
  hints: { kind: string; tag: string }[];
  selected: { kind: string; tag: string; name: string } | null;
  card: InspectCard | null;
  announced: string;
  /** The short message on screen now (a refused grab), or null. */
  notice: string | null;
};

export type TargetingOptions = {
  win: Window;
  root: Element;
  layer: DocumentLayer;
  screen: ScreenLayer;
  reading: () => Reading;
  classifier: Classifier;
  /** A localized string (rule 14); empty when the locale has no such message. */
  t: (key: string) => string;
  now: () => number;
};

const clip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};

export const createTargeting = (o: TargetingOptions) => {
  const hints = createHints(o.layer, MAX_HINTS);
  const hud = createHud(o.screen);
  let targets: Target[] = [];
  let selected: Element | null = null;
  let card: InspectCard | null = null;
  let cardFor: Element | null = null;
  let last: { x: number; y: number; at: number } | null = null;
  let stale = true;
  let wantCycle = false;
  let wantInspect = false;

  const selectedIndex = () => (selected ? targets.findIndex((t) => t.el === selected) : -1);

  const nameOf = (t: Target): string => {
    const label = o.t(`kind_${t.profile.kind.replace(/[^A-Za-z0-9]/g, "_")}`) || t.profile.kind;
    const text = t.profile.kind === "image" ? (t.el.getAttribute("alt") ?? "") : (t.el.textContent ?? "");
    const shown = clip(text, NAME_CHARS);
    return shown ? `${label}: ${shown}` : label;
  };

  const cardOf = (t: Target): InspectCard => {
    const key = t.profile.inspectKey.replace(/[^A-Za-z0-9]/g, "_");
    const line = o.t(INSPECT_MESSAGE_PREFIX + key) || o.t(INSPECT_FALLBACK_PREFIX + t.profile.material);
    const cs = o.win.getComputedStyle(t.el);
    return {
      tag: `<${t.el.localName}>`,
      line,
      properties: INSPECT_CSS_PROPERTIES.map((p) => [p, clip(cs.getPropertyValue(p), VALUE_CHARS)] as const),
    };
  };

  const show = () => {
    const i = selectedIndex();
    hints.show(
      targets.map((t) => t.box),
      i,
    );
    const target = i >= 0 ? targets[i] : undefined;
    hud.select(target ? nameOf(target) : null);
    if (card && cardFor !== selected) {
      card = null;
      cardFor = null;
      hud.inspect(null);
    }
  };

  return {
    /** Is a search due (the frame asks; the work happens after it)? */
    due(w: Wizard): boolean {
      if (stale || wantCycle || wantInspect || !last) return true;
      return Math.abs(w.x - last.x) >= MOVE_PX || Math.abs(w.y - last.y) >= MOVE_PX || o.now() - last.at >= REFRESH_MS;
    },
    /** The layout changed (a rescan swapped in): look again. */
    invalidate() {
      stale = true;
    },
    cycle() {
      wantCycle = true;
    },
    inspect() {
      wantInspect = true;
    },
    /** The task after the frame: find what's in reach, apply Tab and Q, draw. */
    afterFrame(w: Wizard, level: Level) {
      const now = o.now();
      if (stale || !last || Math.abs(w.x - last.x) >= MOVE_PX || Math.abs(w.y - last.y) >= MOVE_PX || now - last.at >= REFRESH_MS) {
        last = { x: w.x, y: w.y, at: now };
        stale = false;
        const r = HINT_REACH_PX;
        const near = level.platformsIn(w.x - r, w.y - r, w.x + w.w + r, w.y + w.h + r);
        targets = targetsInReach({
          reading: o.reading(),
          classifier: o.classifier,
          root: o.root,
          blockIds: near.map((p) => p.blockId),
          solidsNear: level.solidsIn(w.x - r, w.y - r, w.x + w.w + r, w.y + w.h + r).length > 0,
          wizard: { x: w.x, y: w.y, w: w.w, h: w.h },
          reachPx: r,
          kinds: TARGET_KINDS,
          max: MAX_HINTS,
        });
        if (selectedIndex() < 0) selected = targets[0]?.el ?? null;
      }
      if (wantCycle) {
        wantCycle = false;
        if (targets.length > 0) selected = targets[(selectedIndex() + 1) % targets.length]?.el ?? null;
      }
      show();
      if (wantInspect) {
        wantInspect = false;
        const i = selectedIndex();
        const target = i >= 0 ? targets[i] : undefined;
        if (card || !target) {
          card = null;
          cardFor = null;
          hud.inspect(null);
        } else {
          card = cardOf(target);
          cardFor = target.el;
          hud.inspect(card);
        }
      }
    },
    status(): TargetingStatus {
      const i = selectedIndex();
      const target = i >= 0 ? targets[i] : undefined;
      return {
        hints: targets.map((t) => ({ kind: t.profile.kind, tag: t.el.localName })),
        selected: target ? { kind: target.profile.kind, tag: target.el.localName, name: nameOf(target) } : null,
        card,
        announced: hud.announced(),
        notice: hud.noticeShown(),
      };
    },
    /** A short message on the HUD (it owns the screen layer's HUD): a refused grab. */
    notice(text: string, ms: number) {
      hud.notice(text, ms);
    },
    dispose() {
      hints.destroy();
      hud.destroy();
    },
  };
};

export type Targeting = ReturnType<typeof createTargeting>;
