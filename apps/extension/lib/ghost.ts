// Ghost runs in the game (spike S12; ADR-021, decision 8): positions for the
// recorder, read from the level rather than the page, and the replay, drawn as a
// labeled, translucent echo through the remote-wizard renderer.
//
// Recording reads no layout: on a line, the sim's ground anchor already names the
// block and character under the wizard (Section 5.7); in the air, or on anything
// without characters (an image, a prop, a rule), the position hangs on the nearest
// line, as an ADR-001 air position in content em. A replay goes the other way
// through the replaying page's level, so the echo stands on the same words
// whatever the width; anchors on an element's box fall back to the page's reading.
//
// Outside the article (ADR-024 amendment 1, M2 G1): a line of the header, a sidebar
// or the footer has no article text to name, so the position hangs on the element
// its block was read from (its structural path from `body`), as a box anchor across
// the box its lines cover in the level, plus the air offset. A replay finds the
// element by its path, then its block's lines in the replaying page's level. Over
// the article (inside the box its lines cover) a point in the air still hangs on the
// nearest article line, as in version 1; outside it, on the nearest line of any kind.
import { REST_BLOCK_BASE } from "@webwiz/adapters";
import {
  AIR_REANCHOR_LIMIT_EM,
  GHOST_FRAME_MS,
  MAX_BLOCK_UTF16_UNITS,
  SPEED_CAP_EM_S,
  codePointStart,
  ghostPositions,
  isElementRef,
  type Anchor,
  type BlockRef,
  type ElementRef,
  type GhostAnchor,
  type GhostEvent,
  type GhostPos,
  type GhostRun,
  type PropSnapshot,
  type Rest,
  type Throw,
} from "@webwiz/protocol";
import { createEchoProp, createInterpolationBuffer, createRemoteWizard, type DocumentLayer, type EchoProp } from "@webwiz/render";
import { anchorOn, groundOf, xOf, type Level, type PlatformInput, type Wizard } from "@webwiz/sim";

export type Point = { x: number; y: number };
/**
 * The page's blocks by platform blockId and back (the scanner's): the article's by
 * their BlockRef, the rest of the page's by their element's structural path.
 */
export type BlockLookup = {
  refOf(blockId: number): BlockRef | null;
  idOf(ref: BlockRef): number | null;
  /** The element entry of a block outside the article, or null. */
  elementOf(blockId: number): ElementRef | null;
  /** The blockId of the block read from an element entry's element on this page, or null. */
  idOfElement(ref: ElementRef): number | null;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isTextLine = (p: PlatformInput) => p.kind === "line" && p.blockId >= 0 && p.charEnd > p.charStart;
const isArticleLine = (p: PlatformInput) => isTextLine(p) && p.blockId < REST_BLOCK_BASE;

/**
 * The line nearest a document point (the article's, unless `lines` says otherwise); at a
 * tie, the first in the level. From the level's grid (P2 A3), in squares that double: a
 * line within r of the point meets the square of half-side r, and one outside it is
 * farther than r, so the nearest in a square is the nearest anywhere once it's within r.
 */
const nearestLine = (level: Level, x: number, y: number, lines: (p: PlatformInput) => boolean = isArticleLine) => {
  const reach = Math.max(level.width, level.height) + Math.abs(x) + Math.abs(y);
  for (let r = 256; ; r *= 2) {
    let best: { p: PlatformInput; d: number } | null = null;
    for (const p of level.platformsIn(x - r, y - r, x + r, y + r)) { // in level order
      if (!lines(p)) continue;
      const dx = clamp(x, p.x0, p.x1) - x;
      const dy = p.y - y;
      const d = dx * dx + dy * dy;
      if (!best || d < best.d) best = { p, d };
    }
    if ((best && best.d <= r * r) || r >= reach) return best?.p ?? null;
  }
};

const textAt = (p: PlatformInput, x: number, blocks: BlockLookup) => {
  const block = blocks.refOf(p.blockId);
  if (!block) return null;
  const { charOffset } = anchorOn({ ...p, id: -1 }, x);
  return { block, offset: Math.min(charOffset, MAX_BLOCK_UTF16_UNITS) };
};

/** A text anchor near a document point, from the level: for a bounce's keyframe. */
export const anchorNear = (level: Level, blocks: BlockLookup, x: number, y: number): Anchor | null => {
  const p = nearestLine(level, x, y);
  const at = p && textAt(p, x, blocks);
  return at ? { kind: "text", block: at.block, offset: at.offset } : null;
};

/** Each level's text lines by block, built once per level. */
const linesByBlock = new WeakMap<Level, Map<number, PlatformInput[]>>();
const linesOf = (level: Level): Map<number, PlatformInput[]> => {
  let index = linesByBlock.get(level);
  if (!index) {
    index = new Map();
    for (const p of level.platforms) {
      if (!isTextLine(p)) continue;
      const list = index.get(p.blockId);
      if (list) list.push(p);
      else index.set(p.blockId, [p]);
    }
    linesByBlock.set(level, index);
  }
  return index;
};

/** The box the article's lines cover in a level, built once per level. */
const articleBoxes = new WeakMap<Level, { x0: number; x1: number; y0: number; y1: number } | null>();
const articleBoxOf = (level: Level) => {
  if (!articleBoxes.has(level)) {
    let box: { x0: number; x1: number; y0: number; y1: number } | null = null;
    for (const p of level.platforms) {
      if (!isArticleLine(p)) continue;
      box = box ? { x0: Math.min(box.x0, p.x0), x1: Math.max(box.x1, p.x1), y0: Math.min(box.y0, p.y), y1: Math.max(box.y1, p.y) } : { x0: p.x0, x1: p.x1, y0: p.y, y1: p.y };
    }
    articleBoxes.set(level, box);
  }
  return articleBoxes.get(level)!;
};
const overArticle = (level: Level, x: number, y: number) => {
  const box = articleBoxOf(level);
  return box !== null && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
};

type Frame = { x: number; y: number; w: number; h: number };
/** The box a block's lines cover in the level (left of the leftmost to right of the rightmost, top line to bottom line). */
const frameOf = (level: Level, blockId: number): Frame | null => {
  const lines = linesOf(level).get(blockId);
  if (!lines?.length) return null;
  const x = Math.min(...lines.map((p) => p.x0));
  const y = Math.min(...lines.map((p) => p.y));
  return { x, y, w: Math.max(...lines.map((p) => p.x1)) - x, h: Math.max(...lines.map((p) => p.y)) - y };
};
const across = (v: number, start: number, size: number) => (size > 0 ? clamp((v - start) / size, 0, 1) : 0);

/** The wizard's position for a run (ADR-001), or null when no line is within the re-anchor limit. */
export const ghostPosOf = (w: Wizard, level: Level, blocks: BlockLookup): GhostPos | null => {
  const cx = w.x + w.w / 2;
  const feet = w.y + w.h;
  const em = level.contentEmPx;
  if (w.anchor && groundOf(w)?.kind === "platform") {
    const block = blocks.refOf(w.anchor.blockId);
    if (block) return { mode: "ground", at: { kind: "text", block, offset: Math.min(w.anchor.charOffset, MAX_BLOCK_UTF16_UNITS) }, facing: w.facing };
    const element = blocks.elementOf(w.anchor.blockId);
    const frame = element && frameOf(level, w.anchor.blockId);
    if (element && frame) return { mode: "ground", at: { kind: "box", block: element, u: across(cx, frame.x, frame.w), v: across(feet, frame.y, frame.h) }, facing: w.facing };
  }
  const near = nearestLine(level, cx, feet, overArticle(level, cx, feet) ? isArticleLine : isTextLine);
  if (!near) return null;
  let ref: GhostAnchor;
  let at: Point;
  const text = near.blockId < REST_BLOCK_BASE ? textAt(near, cx, blocks) : null;
  if (text) {
    ref = { kind: "text", block: text.block, offset: text.offset };
    at = { x: xOf(near, text.offset), y: near.y };
  } else {
    const element = blocks.elementOf(near.blockId);
    const frame = element && frameOf(level, near.blockId);
    if (!element || !frame) return null;
    const u = across(cx, frame.x, frame.w);
    const v = across(feet, frame.y, frame.h);
    ref = { kind: "box", block: element, u, v };
    at = { x: frame.x + u * frame.w, y: frame.y + v * frame.h };
  }
  const dx = (cx - at.x) / em;
  const dy = (feet - at.y) / em;
  if (!(Math.abs(dx) < AIR_REANCHOR_LIMIT_EM && Math.abs(dy) < AIR_REANCHOR_LIMIT_EM)) return null;
  const speed = (v: number) => clamp(v / em, -SPEED_CAP_EM_S, SPEED_CAP_EM_S);
  return { mode: "air", ref, dx, dy, vx: speed(w.vx), vy: speed(w.vy) };
};

/** Where a text anchor sits on this page's level: on the line holding its character, at the line's top. */
export const pointOfAnchor = (level: Level, blocks: BlockLookup, a: Anchor): Point | null => {
  if (a.kind !== "text") return null;
  const id = blocks.idOf(a.block);
  if (id === null) return null;
  const lines = (linesOf(level).get(id) ?? []).filter((p) => p.charStart <= a.offset && a.offset <= p.charEnd);
  const line = lines.find((p) => a.offset < p.charEnd) ?? lines[lines.length - 1]; // a character at a break starts the next line
  return line ? { x: xOf(line, a.offset), y: line.y } : null;
};

/** Where a run's anchor sits on this page: an element entry across its block's lines here, anything else as above. */
const pointOfGhostAnchor = (level: Level, blocks: BlockLookup, a: GhostAnchor, fallback: (a: Anchor) => Point | null): Point | null => {
  if (a.kind === "box" && isElementRef(a.block)) {
    const id = blocks.idOfElement(a.block);
    const frame = id === null ? null : frameOf(level, id);
    return frame ? { x: frame.x + a.u * frame.w, y: frame.y + a.v * frame.h } : null;
  }
  const anchor = a as Anchor; // an article block's anchor
  return pointOfAnchor(level, blocks, anchor) ?? fallback(anchor);
};

/** Where a position puts the wizard's feet (the middle of his bottom edge) on this page. */
export const feetOf = (pos: GhostPos, level: Level, blocks: BlockLookup, fallback: (a: Anchor) => Point | null): Point | null => {
  if (pos.mode === "ground") return pointOfGhostAnchor(level, blocks, pos.at, fallback);
  const ref = pointOfGhostAnchor(level, blocks, pos.ref, fallback);
  return ref ? { x: ref.x + pos.dx * level.contentEmPx, y: ref.y + pos.dy * level.contentEmPx } : null;
};

/** The words an echo's prop shows: its snapshot's text, file name or label, cut at 23 UTF-16 units, never inside a character. */
export const labelOf = (s: PropSnapshot): string => {
  const text = s.text ?? s.imageFile ?? s.label ?? s.kind;
  return text.length > 24 ? `${text.slice(0, codePointStart(text, 23))}…` : text;
};

type Flight = { start: number; points: Point[]; times: number[] };
type EchoPropState = { view: EchoProp; obj: string; mode: "carried" | "flying" | "resting"; flight: Flight | null; at: Point | null };

/** How high above a word an echo's prop is drawn (its centre), px. */
const PROP_LIFT_PX = 9;

/** Along a throw's keyframes with the owner's timing: straight across, a gravity arc down (ADR-002). */
export const flightAt = (f: Flight, t: number, gravityPx: number): Point => {
  const tau = t - f.start;
  const last = f.points.length - 1;
  if (tau >= f.times[last]!) return f.points[last]!;
  let i = 0;
  while (i < last - 1 && tau >= f.times[i + 1]!) i++;
  const a = f.points[i]!;
  const b = f.points[i + 1]!;
  const span = Math.max(1, f.times[i + 1]! - f.times[i]!);
  const s = clamp((tau - f.times[i]!) / span, 0, 1);
  const ts = (tau - f.times[i]!) / 1000;
  const T = span / 1000;
  return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s + 0.5 * gravityPx * ts * (ts - T) };
};

export type GhostReplayOptions = {
  run: GhostRun;
  layer: DocumentLayer;
  label: string;
  blocks: BlockLookup;
  size: { w: number; h: number };
  gravityPx: number;
  /** When the replay starts, on the frames' clock. */
  start: number;
  /** An anchor the level can't place (an element's box): from the page's reading, or null. */
  fallback(a: Anchor): Point | null;
};

/**
 * Replays a run as an echo: each position arrives when its time comes, as a live
 * wizard's would, and is drawn two update intervals behind; props follow the same
 * delayed clock, carried over the echo's head, along their keyframes, at rest.
 */
export const createGhostReplay = (o: GhostReplayOptions) => {
  const positions = ghostPositions(o.run);
  const events = o.run.events;
  const echo = createRemoteWizard(o.layer, { kind: "echo", label: o.label, w: o.size.w, h: o.size.h });
  const buffer = createInterpolationBuffer(GHOST_FRAME_MS);
  const props = new Map<string, EchoPropState>();
  let arrived = 0;
  let applied = 0;
  let facing: 1 | -1 = 1;
  let unplaced = 0;
  let finished = false;
  const durationMs = positions.length * GHOST_FRAME_MS;

  const restPoint = (rest: Rest, level: Level): Point | null => ("on" in rest ? (pointOfAnchor(level, o.blocks, rest.on) ?? o.fallback(rest.on)) : null);
  const lifted = (p: Point | null): Point | null => (p ? { x: p.x, y: p.y - PROP_LIFT_PX } : null);

  const flightOf = (msg: Throw, t: number, level: Level, from: Point | null): Flight | null => {
    const points: Point[] = [];
    const times: number[] = [];
    const start = from ?? lifted(feetOf(msg.from, level, o.blocks, o.fallback));
    if (start) {
      points.push(start);
      times.push(0);
    }
    for (const k of msg.keyframes) {
      const at = lifted(pointOfAnchor(level, o.blocks, k.at) ?? o.fallback(k.at));
      if (!at) continue;
      points.push(at);
      times.push(k.t);
    }
    const end = lifted(restPoint(msg.rest, level));
    if (end) {
      points.push(end);
      times.push(Math.max(msg.flightMs, (times[times.length - 1] ?? 0) + 1));
    }
    return points.length > 0 ? { start: t, points, times } : null;
  };

  const apply = (e: GhostEvent, t: number, level: Level, carriedAt: Point | null) => {
    if (e.kind === "grab") {
      props.get(e.grab.obj)?.view.destroy();
      props.set(e.grab.obj, { view: createEchoProp(o.layer, labelOf(e.snapshot)), obj: e.grab.obj, mode: "carried", flight: null, at: null });
      return;
    }
    const obj = e.kind === "throw" ? e.throw.obj : e.kind === "settle" ? e.settle.obj : e.heal.obj;
    const p = props.get(obj);
    if (!p) return; // grabbed before the run began
    if (e.kind === "throw") {
      p.mode = "flying";
      p.flight = flightOf(e.throw, t, level, carriedAt);
    } else if (e.kind === "settle") {
      p.mode = "resting";
      p.flight = null;
      p.at = lifted(restPoint(e.settle.rest, level)) ?? p.at;
    } else {
      p.view.destroy();
      props.delete(obj);
    }
  };

  return {
    /** One frame at `t` (the frames' clock), on this page's level now. */
    frame(t: number, level: Level): void {
      if (finished) return;
      const elapsed = t - o.start;
      for (; arrived < positions.length && arrived * GHOST_FRAME_MS <= elapsed; arrived++) {
        const pos = positions[arrived]!;
        const feet = feetOf(pos, level, o.blocks, o.fallback);
        if (pos.mode === "ground") facing = pos.facing;
        else if (Math.abs(pos.vx) > 0.5) facing = pos.vx < 0 ? -1 : 1;
        if (!feet) {
          unplaced++;
          continue; // its words aren't on this page: the echo holds where it was
        }
        buffer.push({ t: o.start + arrived * GHOST_FRAME_MS, x: feet.x - o.size.w / 2, y: feet.y - o.size.h, facing });
      }
      const drawn = buffer.at(t);
      echo.moveTo(drawn);
      const head = drawn ? { x: drawn.x + o.size.w / 2, y: drawn.y - 14 } : null;
      for (; applied < events.length && events[applied]!.t + buffer.delayMs <= elapsed; applied++) {
        const e = events[applied]!;
        apply(e, t, level, e.kind === "throw" ? (props.get(e.throw.obj)?.at ?? head) : null);
      }
      for (const p of props.values()) {
        if (p.mode === "carried") p.at = head;
        else if (p.mode === "flying" && p.flight) p.at = flightAt(p.flight, t, o.gravityPx);
        p.view.moveTo(p.at);
      }
      if (arrived >= positions.length && applied >= events.length && elapsed > durationMs + buffer.delayMs + 1500) {
        finished = true;
        echo.moveTo(null);
        for (const p of props.values()) p.view.destroy();
        props.clear();
      }
    },
    status: () => ({
      frames: arrived,
      of: positions.length,
      unplaced,
      echo: echo.position(),
      props: [...props.values()].map((p) => ({ obj: p.obj, mode: p.mode, at: p.at })),
      finished,
    }),
    get finished() {
      return finished;
    },
    destroy(): void {
      echo.destroy();
      for (const p of props.values()) p.view.destroy();
      props.clear();
    },
  };
};

export type GhostReplay = ReturnType<typeof createGhostReplay>;
