// Targeting (extension doc, Section 5.11; ADR-021, decisions 3 and 4; ADR-024, decision
// 2): the elements in reach, nearest first; one selected target, named in the HUD; Tab
// cycles; Q opens the inspect card for the selected target. One outline marks what E
// would grab: the word (or element) of the selected target nearest the wizard's hands;
// while the pointer is in the reach ring, the character under it instead.
//
// Everything here reads layout (boxes, computed styles), so it runs in the task after
// the frame, never inside the frame (ADR-019). The frame only asks whether it's due.
import { targetsInReach, type Classifier, type Reading, type Target } from "@webwiz/adapters";
import {
  INSPECT_CSS_PROPERTIES,
  INSPECT_FALLBACK_PREFIX,
  INSPECT_MESSAGE_PREFIX,
  IMAGE_PREFERENCE_PX,
  MAX_TARGETS,
  CUE_SWITCH_RATIO,
  REACH_RING_PX,
  TARGET_KINDS,
  TARGET_REACH_PX,
  type GrabGranularity,
} from "@webwiz/content";
import { createHud, createOutline, jayBody, type CueStyle, type DocumentLayer, type InspectCard, type PageBox, type ScreenLayer } from "@webwiz/render";
import type { Level, Wizard } from "@webwiz/sim";
import type { Pick } from "./props";
import { ahead, choose, cueCost, type Candidate, type Held, type Reach } from "./cue-score";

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
  /** What the one outline marks: what E grabs ("word"), the character under the pointer, or the selected element when nothing in it can be grabbed. */
  outline: { box: PageBox; of: "word" | "character" | "element" } | null;
  /** The grab cue's look (the playtest picker sets it). */
  cue: CueStyle;
  /** What the cue marks: the pick's identity (its element and characters, or a loose prop), its kind and text; null without one. */
  pick: { key: string; kind: string; text: string | null } | null;
  /** The HUD's name: what E takes. */
  name: string | null;
  /** The cue's own cost so far: script ms in its draws, and the draws (the lab's cue instrument). */
  cueSpent: { ms: number; draws: number };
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
  preview(x: number, y: number, grain: GrabGranularity): Pick | null;
  /** The pointer, when it's in the reach ring (document px), or null. */
  pointerInRing(): Point | null;
};

const clip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};

export const createTargeting = (o: TargetingOptions) => {
  const outline = createOutline(o.layer);
  const hud = createHud(o.screen);
  let outlined: TargetingStatus["outline"] = null;
  let picked: Pick | null = null;
  /** The cue's target while it holds one (cue step 1: stickiness), with the point E grabs at. */
  let held: Held | null = null;
  // The cue's target when it marks a whole element (no word found): the element, by a number.
  const elementIds = new WeakMap<Element, number>();
  let nextElementId = 1;
  const elementId = (el: Element) => { let n = elementIds.get(el); if (n === undefined) { n = nextElementId++; elementIds.set(el, n); } return n; };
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

  const nameOfPick = (p: Pick): string => {
    const label = o.t(`kind_${p.kind.replace(/[^A-Za-z0-9]/g, "_")}`) || p.kind;
    return `${label}: ${clip(p.text ?? "", NAME_CHARS)}`;
  };
  let hudName: string | null = null;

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

  /** The point in a box nearest to `p`, nudged inside so the hit test lands in it. */
  const nearestIn = (b: PageBox, p: Point): Point => ({
    x: Math.min(Math.max(p.x, b.x + 1), b.x + b.w - 1),
    y: Math.min(Math.max(p.y, b.y + 1), b.y + b.h - 1),
  });

  /** The word E would grab in the selected target, nearest the hands; the pointer's character wins while it's in the ring. */
  const aimOutline = (w: Wizard, target: Target | undefined, now: number) => {
    grabPoint = null;
    picked = null;
    const pointer = o.pointerInRing();
    pointerSeen = pointer;
    if (pointer) {
      const box = o.preview(pointer.x, pointer.y, "character");
      if (box) {
        // The pointer in the ring overrides at once; after it, the cue chooses afresh.
        outlined = { box, of: "character" };
        picked = box;
        held = null;
        return;
      }
    }
    if (!target) {
      outlined = null;
      held = null;
      return;
    }
    const hands = { x: w.x + w.w / 2 + w.facing * (w.w / 2), y: w.y + w.h * 0.4 };
    const reach: Reach = { hands, facing: w.facing, vx: w.vx, vy: w.vy };
    const soon = ahead(reach);
    // The candidates: the word at his coming hands in the selected element and, unless the player
    // chose it with T, in the next element only when its box could compete (a hit test each).
    const asCandidate = (t: Target): Candidate => ({ ...t.box, key: "", kind: t.profile.kind, text: null });
    const ranked = chosen ? [target] : [...targets].sort((a, b) => cueCost(asCandidate(a), reach) - cueCost(asCandidate(b), reach));
    const top = ranked[0]!, rival = ranked[1];
    const elements = rival && cueCost(asCandidate(rival), reach) * CUE_SWITCH_RATIO <= cueCost(asCandidate(top), reach) ? [top, rival] : [top];
    let best: { pick: Pick; at: Point } | null = null;
    for (const el of elements) {
      const at = nearestIn(el.box, soon);
      const pick = o.preview(at.x, at.y, "word");
      if (pick && (!best || cueCost(pick, reach) < cueCost(best.pick, reach))) best = { pick, at };
    }
    // The one it holds: still there (the same pick at its point) and in his reach ring.
    const current = held ? { ...held, valid: false } : null;
    if (current) {
      const b = current.pick, dx = Math.max(b.x - hands.x, 0, hands.x - (b.x + b.w)), dy = Math.max(b.y - hands.y, 0, hands.y - (b.y + b.h));
      current.valid = Math.hypot(dx, dy) <= REACH_RING_PX
        && (best?.pick.key === b.key || o.preview(current.at.x, current.at.y, "word")?.key === b.key);
    }
    held = choose(current, best, reach, now);
    const box = held ? (held.pick as Pick) : null;
    if (box && held) {
      grabPoint = held.at;
      outlined = { box, of: "word" };
      picked = box;
    } else {
      outlined = { box: target.box, of: "element" };
      picked = { ...target.box, key: `element:${elementId(target.el)}`, kind: target.profile.kind, text: null };
    }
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
        held = null;
        if (targets.length > 0) {
          selected = targets[(selectedIndex() + 1) % targets.length]?.el ?? null;
          chosen = true;
        }
      }
      if (aim) aimOutline(w, targets[selectedIndex()], now); // hit tests only when something changed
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
      // The name is what E takes: the cue's word, not its element (cue step 1).
      const name = picked?.text ? nameOfPick(picked) : target ? nameOf(target) : null;
      hudName = name;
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
        pick: picked ? { key: picked.key, kind: picked.kind, text: picked.text } : null,
        name: hudName,
        cueSpent: outline.spent(),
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
