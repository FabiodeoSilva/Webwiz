// Targeting (extension doc, Section 5.11; ADR-021, decisions 3 and 4; ADR-024, decision
// 2): the elements in reach, nearest first; one selected target, named in the HUD; Tab
// cycles; Q opens the inspect card for the selected target. One outline marks what E
// would grab: the word (or element) of the selected target nearest the wizard's hands;
// while the pointer is in the reach ring, the character under it instead.
//
// Everything here reads layout (boxes, computed styles), so it runs in the task after
// the frame, never inside the frame (ADR-019). The frame only asks whether it's due.
import { gap, targetsInReach, type Classifier, type Reading, type Target } from "@webwiz/adapters";
import {
  INSPECT_CSS_PROPERTIES,
  INSPECT_FALLBACK_PREFIX,
  INSPECT_MESSAGE_PREFIX,
  IMAGE_PREFERENCE_PX,
  LOOSE_PREFERENCE_PX,
  MAX_TARGETS,
  TARGET_KINDS,
  TARGET_REACH_PX,
  type GrabGranularity,
} from "@webwiz/content";
import { createHud, createOutline, cueUsesInk, jayBody, type CueStyle, type DocumentLayer, type InspectCard, type OutlineBox, type PageBox, type ScreenLayer } from "@webwiz/render";
import type { Level, Wizard } from "@webwiz/sim";
import { grabPointIn, looseWins } from "./reach-aim";

/** Looking for a word to grab in the selected target: grid spacing (about a word, about a line), px, and points tried at most. */
const GRID_X_PX = 24, GRID_Y_PX = 14, GRID_TRIES = 16;
/** Targets are looked for again when the wizard has moved this far, px, or this long has passed, ms. */
const MOVE_PX = 4;
const REFRESH_MS = 250;
/** How much of a target's text names it in the HUD, characters. */
const NAME_CHARS = 40;
const VALUE_CHARS = 60;

type Point = { x: number; y: number };

export type TargetingStatus = {
  /** The elements in reach, nearest first (Tab walks them). */
  targets: { kind: string; tag: string }[];
  selected: { kind: string; tag: string; name: string } | null;
  card: InspectCard | null;
  announced: string;
  /** The short message on screen now (a refused grab), or null. */
  notice: string | null;
  /** What the one outline marks: what E grabs ("word"), or the character under the pointer; none when nothing in the selected target can be grabbed. */
  outline: { box: OutlineBox; of: "word" | "character" } | null;
  /** The grab cue's look (the playtest picker sets it). */
  cue: CueStyle;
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
  /** What a grab at a document point would take (its box), or null; reads layout. */
  preview(x: number, y: number, grain: GrabGranularity, ink?: boolean): OutlineBox | null;
  /** The pointer, when it's in the reach ring (document px), or null. */
  pointerInRing(): Point | null;
  /** The nearest loose prop a grab could take within `reachPx` of his drawn body, and how far it is; null for none. */
  looseNear?(body: PageBox, reachPx: number): { box: PageBox; gap: number } | null;
};

const clip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};

export const createTargeting = (o: TargetingOptions) => {
  const outline = createOutline(o.layer);
  const hud = createHud(o.screen);
  let outlined: TargetingStatus["outline"] = null;
  /** Where E grabs: the point of the outlined word in the selected target, or null. */
  let grabPoint: Point | null = null;
  let pointerSeen: Point | null = null;
  let targets: Target[] = [];
  let selected: Element | null = null;
  let card: InspectCard | null = null;
  let cardFor: Element | null = null;
  let last: { x: number; y: number; at: number } | null = null;
  let stale = true;
  let wantCycle = false;
  /** The player picked the selection with T: it stays while in reach. Otherwise the nearest target is selected. */
  let chosen = false;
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


  /** The word E would grab in the selected target, nearest the hands; the pointer's character wins while it's in the ring. */
  const aimOutline = (w: Wizard, target: Target | undefined) => {
    grabPoint = null;
    const pointer = o.pointerInRing();
    pointerSeen = pointer;
    if (pointer) {
      const box = o.preview(pointer.x, pointer.y, "character", cueUsesInk(outline.style));
      if (box) {
        outlined = { box, of: "character" };
        return;
      }
    }
    // Reach is from where his drawn body is (owner's playtest, 12-30): see reach-aim.
    const body = jayBody(w);
    const him = { ...w, airborne: w.contact.kind === "air" };
    const at = target ? grabPointIn(him, body, TARGET_REACH_PX, target.box) : null;
    const box = at ? o.preview(at.x, at.y, "word", cueUsesInk(outline.style)) : null;
    // A loose word near him (on a prop beside him, on top of a big heading) against the page's word:
    // the nearer to his body is outlined, and E takes it.
    const loose = o.looseNear?.(body, TARGET_REACH_PX) ?? null;
    const page = box ? gap(box, body) : target ? target.distance : null;
    if (loose && looseWins(loose, page, LOOSE_PREFERENCE_PX)) {
      grabPoint = grabPointIn({ ...him, airborne: true }, body, TARGET_REACH_PX, loose.box);
      outlined = { box: loose.box, of: "word" };
      return;
    }
    if (!target || !at) {
      outlined = null;
      return;
    }
    if (box) {
      grabPoint = at;
      outlined = { box, of: "word" };
      return;
    }
    // No word at his hands' point that can still be grabbed (between words, in its padding, or on a word
    // already taken): the nearest of a grid of points over the target, a few tried at most. Nothing left in
    // it to grab (a hole, an empty strip, an image not loaded): no outline, rather than circling an empty box
    // (owner, 2026-12-30: "it sometimes circles around empty space, the place where words were").
    for (const p of gridIn(target.box, at)) {
      const found = o.preview(p.x, p.y, "word", cueUsesInk(outline.style));
      if (found) {
        grabPoint = p;
        outlined = { box: found, of: "word" };
        return;
      }
    }
    outlined = null;
  };
  /** Points over a box, a line and about a word apart, nearest `p` first: the few nearest only (each is a hit test). */
  const gridIn = (b: PageBox, p: Point): Point[] => {
    const pts: Point[] = [];
    const nx = Math.max(1, Math.min(40, Math.round(b.w / GRID_X_PX))), ny = Math.max(1, Math.min(40, Math.round(b.h / GRID_Y_PX)));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) pts.push({ x: b.x + b.w * (i + 0.5) / nx, y: b.y + b.h * (j + 0.5) / ny });
    const d = (a: Point) => Math.hypot(a.x - p.x, a.y - p.y);
    return pts.filter((a) => d(a) <= TARGET_REACH_PX + GRID_X_PX).sort((a, c) => d(a) - d(c)).slice(0, GRID_TRIES); // in reach only
  };


  return {
    /** Is a search due (the frame asks; the work happens after it)? */
    due(w: Wizard): boolean {
      if (stale || wantCycle || wantInspect || !last) return true;
      const p = o.pointerInRing();
      if (p?.x !== pointerSeen?.x || p?.y !== pointerSeen?.y) return true;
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
    /** Where E grabs now (the outlined word's point), or null: read inside the frame, so no layout. */
    grabPoint: (): Point | null => grabPoint,
    /** Where the wizard looks: the outlined thing's centre (document px), or null. */
    /** Cached selection only; a link hint is not permission to navigate. */
    selectedIsLink: (): boolean => targets[selectedIndex()]?.profile.kind === "link",
    lookAt: (): Point | null => (outlined ? { x: outlined.box.x + outlined.box.w / 2, y: outlined.box.y + outlined.box.h / 2 } : null),
    /** The task after the frame: find what's in reach, apply Tab and Q, draw. */
    prepareFrame(w: Wizard, level: Level) {
      const now = o.now();
      const pointer = o.pointerInRing();
      let aim = pointer?.x !== pointerSeen?.x || pointer?.y !== pointerSeen?.y;
      if (stale || !last || Math.abs(w.x - last.x) >= MOVE_PX || Math.abs(w.y - last.y) >= MOVE_PX || now - last.at >= REFRESH_MS) {
        last = { x: w.x, y: w.y, at: now };
        stale = false;
        const r = TARGET_REACH_PX;
        // In reach of his drawn body (220 px), not only the box at his feet.
        const b = jayBody(w);
        const near = level.platformsIn(b.x - r, b.y - r, b.x + b.w + r, b.y + b.h + r);
        targets = targetsInReach({
          reading: o.reading(),
          classifier: o.classifier,
          root: o.root,
          blockIds: near.map((p) => p.blockId),
          solidSources: level.solidsIn(b.x - r, b.y - r, b.x + b.w + r, b.y + b.h + r).flatMap((s) => (s.source === undefined ? [] : [s.source])),
          wizard: b,
          reachPx: r,
          kinds: TARGET_KINDS,
          prefer: { kinds: ["image"], px: IMAGE_PREFERENCE_PX },
          max: MAX_TARGETS,
        });
        if (selectedIndex() < 0) chosen = false;
        if (!chosen) selected = targets[0]?.el ?? null; // follows the nearest (ADR-024, decision 6: an image he walks up to)
        aim = true;
      }
      if (wantCycle) {
        wantCycle = false;
        aim = true;
        if (targets.length > 0) {
          selected = targets[(selectedIndex() + 1) % targets.length]?.el ?? null;
          chosen = true;
        }
      }
      if (aim) aimOutline(w, targets[selectedIndex()]); // hit tests only when something changed
      const previousCard = card;
      const i = selectedIndex();
      const target = i >= 0 ? targets[i] : undefined;
      if (card && cardFor !== selected) {
        card = null;
        cardFor = null;
      }
      if (wantInspect) {
        wantInspect = false;
        if (card || !target) {
          card = null;
          cardFor = null;
        } else {
          card = cardOf(target);
          cardFor = target.el;
        }
      }
      const name = target ? nameOf(target) : null;
      const box = outlined?.box ?? null;
      const nextCard = card;
      // No computed style or range reads after rendering the HUD/outline.
      return () => {
        outline.show(box);
        hud.select(name);
        if (previousCard !== nextCard) hud.inspect(nextCard);
      };
    },
    afterFrame(w: Wizard, level: Level) {
      this.prepareFrame(w, level)();
    },
    status(): TargetingStatus {
      const i = selectedIndex();
      const target = i >= 0 ? targets[i] : undefined;
      return {
        targets: targets.map((t) => ({ kind: t.profile.kind, tag: t.el.localName })),
        selected: target ? { kind: target.profile.kind, tag: target.el.localName, name: nameOf(target) } : null,
        card,
        announced: hud.announced(),
        notice: hud.noticeShown(),
        outline: outlined,
        cue: outline.style,
      };
    },
    /** A short message on the HUD (it owns the screen layer's HUD): a refused grab. */
    notice(text: string, ms: number) {
      hud.notice(text, ms);
    },
    /** Said in the HUD's live region only (the bag's open, take and stow, M2 S2). */
    announce(text: string) {
      hud.announce(text);
    },
    /** The grab cue's look (the playtest picker). */
    setCueStyle(style: CueStyle) {
      outline.setStyle(style);
    },
    /** The game's time rate and one step, for the cue (playtest builds: the lab). */
    setCueRate: (rate: number) => outline.setRate(rate),
    stepCue: (ms: number) => outline.step(ms),
    dispose() {
      outline.destroy();
      hud.destroy();
    },
  };
};

export type Targeting = ReturnType<typeof createTargeting>;
