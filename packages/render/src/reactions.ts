// Hit reactions (ADR-021, decisions 1 and 10; plan E): a short effect over the box of
// the element a prop hit, in the document layer, so it scrolls with the page. The
// element itself is never touched or projected. A pool of at most `max` effects, made
// as needed and reused; when all are playing, the oldest ends early. The material
// picks the effect: paper wobbles, rope sways, stone shakes off dust, glass glitches,
// a crate thuds. With reduced motion, every effect is a still outline that fades.
import type { DocumentLayer } from "./document-layer.js";

export type ReactionBox = { x: number; y: number; w: number; h: number };
export type ReactionEffect = "paper" | "rope" | "stone" | "glass" | "crate";

/** How long an effect plays, ms. */
export const REACTION_MS = 420;

const CSS = `
.reaction {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  border-radius: 3px; pointer-events: none; will-change: transform, opacity;
}
.reaction[hidden] { display: none; }
.reaction.paper { border: 2px solid rgba(245, 236, 210, .95); box-shadow: 0 0 0 1px rgba(90, 70, 40, .5); }
.reaction.rope { border: 2px dashed rgba(196, 150, 84, .95); }
.reaction.stone {
  border: 2px solid rgba(150, 150, 150, .9);
  background: radial-gradient(ellipse at 50% 100%, rgba(170, 160, 140, .55), transparent 60%);
}
.reaction.glass { border: 1px solid rgba(160, 230, 255, .95); box-shadow: 2px 0 rgba(255, 0, 140, .55), -2px 0 rgba(0, 220, 255, .55); }
.reaction.crate { border: 3px solid rgba(140, 95, 45, .9); }
`;

type Frame = { dx?: number; dy?: number; rot?: number; skew?: number; scale?: number; opacity: number; offset?: number };

/** Keyframes per effect, relative to the box's spot. */
const MOTION: Record<ReactionEffect, Frame[]> = {
  paper: [
    { skew: 0, opacity: 1 },
    { skew: 3, opacity: 1, offset: 0.2 },
    { skew: -2, opacity: 0.9, offset: 0.45 },
    { skew: 1, opacity: 0.6, offset: 0.7 },
    { skew: 0, opacity: 0 },
  ],
  rope: [
    { rot: 0, opacity: 1 },
    { rot: 2, dx: 2, opacity: 1, offset: 0.25 },
    { rot: -1.5, dx: -2, opacity: 0.8, offset: 0.55 },
    { rot: 0, opacity: 0 },
  ],
  stone: [
    { dx: 0, opacity: 1 },
    { dx: 3, opacity: 1, offset: 0.15 },
    { dx: -3, opacity: 0.9, offset: 0.3 },
    { dx: 2, opacity: 0.7, offset: 0.45 },
    { dx: 0, dy: -2, opacity: 0 },
  ],
  glass: [
    { dx: 0, opacity: 1 },
    { dx: 3, opacity: 0.2, offset: 0.12 },
    { dx: -2, opacity: 1, offset: 0.24 },
    { dx: 0, opacity: 0.3, offset: 0.4 },
    { dx: 1, opacity: 0.9, offset: 0.55 },
    { dx: 0, opacity: 0 },
  ],
  crate: [
    { scale: 1, opacity: 1 },
    { scale: 1.04, opacity: 1, offset: 0.15 },
    { scale: 0.99, opacity: 0.8, offset: 0.4 },
    { scale: 1, opacity: 0 },
  ],
};
const STILL: Frame[] = [{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }];

const transformOf = (b: ReactionBox, f: Frame) =>
  `translate(${b.x - 2 + (f.dx ?? 0)}px, ${b.y - 2 + (f.dy ?? 0)}px) rotate(${f.rot ?? 0}deg) skewX(${f.skew ?? 0}deg) scale(${f.scale ?? 1})`;

export type Reactions = {
  /** Plays the effect over the box; when all `max` are playing, the oldest ends early. */
  play(box: ReactionBox, effect: ReactionEffect): void;
  /** Effects playing now. */
  active(): number;
  /** Effect elements in the layer now (playing or hidden). */
  count(): number;
  /** The game's time rate (playtest builds: the lab's slow motion; 0 holds every effect where it is). */
  setRate(rate: number): void;
  /** Moves held effects on by `ms` (the lab's one step). */
  step(ms: number): void;
  destroy(): void;
};

export const createReactions = (layer: DocumentLayer, max: number, reducedMotion: boolean): Reactions => {
  const doc = layer.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  layer.root.appendChild(style);
  type Slot = { el: HTMLElement; anim: Animation | null; startedAt: number };
  const pool: Slot[] = [];
  let plays = 0; // orders the slots by when they started
  let rate = 1;

  const end = (slot: Slot) => {
    slot.anim?.cancel();
    slot.anim = null;
    slot.el.hidden = true;
  };

  return {
    play(box, effect) {
      let slot = pool.find((s) => s.el.hidden);
      if (!slot && pool.length < max) {
        const el = doc.createElement("div");
        el.hidden = true;
        layer.root.appendChild(el);
        slot = { el, anim: null, startedAt: 0 };
        pool.push(slot);
      }
      if (!slot) {
        slot = pool.reduce((a, b) => (b.startedAt < a.startedAt ? b : a));
        end(slot);
      }
      const s = slot;
      s.startedAt = ++plays;
      s.el.className = `reaction ${effect}`;
      s.el.style.width = `${box.w + 4}px`;
      s.el.style.height = `${box.h + 4}px`;
      s.el.style.transformOrigin = "50% 100%";
      s.el.hidden = false;
      const frames = (reducedMotion ? STILL : MOTION[effect]).map((f) => ({
        transform: transformOf(box, reducedMotion ? {} as Frame : f),
        opacity: f.opacity,
        ...(f.offset === undefined ? {} : { offset: f.offset }),
      }));
      s.el.style.transform = frames[0]!.transform;
      if (typeof s.el.animate !== "function") {
        // No Web Animations (unit tests): nothing to play.
        s.el.hidden = true;
        return;
      }
      const anim = s.el.animate(frames, { duration: REACTION_MS, easing: "ease-out", fill: "forwards" });
      anim.playbackRate = rate;
      s.anim = anim;
      anim.onfinish = () => {
        if (s.anim === anim) end(s);
      };
    },
    active: () => pool.filter((s) => !s.el.hidden).length,
    count: () => pool.length,
    setRate(r) {
      rate = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 1;
      for (const s of pool) if (s.anim) s.anim.playbackRate = rate;
    },
    step(ms) {
      for (const s of pool) if (s.anim && typeof s.anim.currentTime === "number") s.anim.currentTime += ms;
    },
    destroy: () => {
      for (const s of pool) {
        s.anim?.cancel();
        s.el.remove();
      }
      style.remove();
    },
  };
};
