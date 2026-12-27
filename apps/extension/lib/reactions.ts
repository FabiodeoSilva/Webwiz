// Hit reactions (ADR-021, decisions 1 and 2; plan E). The sim reports where a thrown
// prop met a platform or a solid; here each hit becomes a short effect over the
// element it landed on. Finding that element reads layout, so hits wait for the task
// after the frame (ADR-019), at most MAX_HIT_CLASSIFICATIONS of them per frame; the
// rest wait a frame. The element's classification picks the effect by material.
import { elementHit, ruleBox, type Classifier, type Reading } from "@webwiz/adapters";
import { MAX_HIT_CLASSIFICATIONS, MAX_PENDING_HITS, MAX_REACTIONS, REACTION_EFFECT } from "@webwiz/content";
import { createReactions, type DocumentLayer, type ReactionBox } from "@webwiz/render";
import type { Hit, Level } from "@webwiz/sim";

/** Reactions remembered for status, newest last. */
const PLAYED_KEPT = 24;

type PendingHit = { x: number; y: number; on: { platform: number } | { solid: ReactionBox; owner: Element | null } };

export type ReactionRecord = { kind: string; material: string; tag: string; id: string; box: ReactionBox; at: { x: number; y: number }; on: "platform" | "solid" };

export type ReactionsStatus = {
  played: ReactionRecord[];
  /** Every reaction so far, and hits that found no element. */
  total: number;
  missed: number;
  pending: number;
  active: number;
  /** The most hits classified in one after-frame task. */
  maxPerFrame: number;
};

export type ReactionsOptions = {
  win: Window;
  root: Element;
  layer: DocumentLayer;
  reading: () => Reading;
  classifier: Classifier;
  reducedMotion: boolean;
  /** The element the scan made a solid from (by its box). */
  solidOwner: (box: ReactionBox) => Element | null;
};

export const createHitReactions = (o: ReactionsOptions) => {
  const view = createReactions(o.layer, MAX_REACTIONS, o.reducedMotion);
  const pending: PendingHit[] = [];
  const played: ReactionRecord[] = [];
  let total = 0;
  let missed = 0;
  let maxPerFrame = 0;

  /** The element's box, document px; for an inline element, its line box nearest the hit. */
  const boxOf = (el: Element, inline: boolean, x: number, y: number): ReactionBox | null => {
    const sx = o.win.scrollX;
    const sy = o.win.scrollY;
    const rects = inline ? [...el.getClientRects()] : [el.getBoundingClientRect()];
    let best: { box: ReactionBox; d: number } | null = null;
    for (const r of rects) {
      if (!(r.width > 0 && r.height > 0)) continue;
      const box = { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
      const d = Math.hypot(Math.max(0, box.x - x, x - (box.x + box.w)), Math.max(0, box.y - y, y - (box.y + box.h)));
      if (!best || d < best.d) best = { box, d };
    }
    return best?.box ?? null;
  };

  return {
    /** Hits from this frame's steps (pure data: no layout read here). */
    queue(hits: readonly Hit[], level: Level) {
      for (const h of hits) {
        const s = h.on === "solid" ? level.solids[h.id] : undefined;
        const rule = h.on === "platform" && level.platforms[h.id]?.kind === "rule" ? level.platforms[h.id] : undefined;
        // A rule (ADR-023, decision 4) reacts as the element that draws it, like a solid.
        const box = s ? { x: s.x, y: s.y, w: s.w, h: s.h } : rule ? ruleBox(rule) : null;
        pending.push({ x: h.x, y: h.y, on: box ? { solid: box, owner: o.solidOwner(box) } : { platform: h.blockId } });
      }
      if (pending.length > MAX_PENDING_HITS) pending.splice(0, pending.length - MAX_PENDING_HITS);
    },
    due: () => pending.length > 0,
    /** The task after the frame: up to MAX_HIT_CLASSIFICATIONS hits become reactions. */
    prepareFrame() {
      const batch = pending.splice(0, MAX_HIT_CLASSIFICATIONS);
      maxPerFrame = Math.max(maxPerFrame, batch.length);
      if (batch.length === 0) return () => {};
      const reading = o.reading();
      const measured: { box: ReactionBox; effect: (typeof REACTION_EFFECT)[keyof typeof REACTION_EFFECT] }[] = [];
      for (const h of batch) {
        const el = elementHit({ reading, classifier: o.classifier, root: o.root, x: h.x, y: h.y, on: h.on });
        const profile = el ? o.classifier.profileOf(el) : null;
        const box = el && profile ? boxOf(el, profile.geometry === "inline", h.x, h.y) : null;
        if (!el || !profile || !box) {
          missed++;
          continue;
        }
        measured.push({ box, effect: REACTION_EFFECT[profile.material] });
        total++;
        played.push({ kind: profile.kind, material: profile.material, tag: el.localName, id: el.id, box, at: { x: h.x, y: h.y }, on: "solid" in h.on ? "solid" : "platform" });
        if (played.length > PLAYED_KEPT) played.shift();
      }
      return () => {
        for (const { box, effect } of measured) view.play(box, effect);
      };
    },
    afterFrame() {
      this.prepareFrame()();
    },
    /** Effect elements in the document layer (for the element budget). */
    count: () => view.count(),
    setRate: (r: number) => view.setRate(r),
    step: (ms: number) => view.step(ms),
    status: (): ReactionsStatus => ({ played: played.map((p) => ({ ...p })), total, missed, pending: pending.length, active: view.active(), maxPerFrame }),
    dispose() {
      view.destroy();
    },
  };
};

export type HitReactions = ReturnType<typeof createHitReactions>;
