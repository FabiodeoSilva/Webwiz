// Ghost runs in the game (spike S12; ADR-021, decision 8): positions for the
// recorder, read from the level rather than the page, and the replay, drawn as a
// labeled, translucent echo through the remote-wizard renderer.
//
// Recording reads no layout: on a line, the sim's ground anchor already names the
// block and character under the wizard (Section 5.7); in the air, or on anything
// without characters (an image, a prop, a rule), the position hangs on the nearest
// article line, as an ADR-001 air position in content em. A replay goes the other
// way through the replaying page's level, so the echo stands on the same words
// whatever the width; anchors on an element's box fall back to the page's reading.
import { REST_BLOCK_BASE } from "@webwiz/adapters";
import {
  AIR_REANCHOR_LIMIT_EM,
  GHOST_FRAME_MS,
  MAX_BLOCK_UTF16_UNITS,
  SPEED_CAP_EM_S,
  ghostPositions,
  type Anchor,
  type BlockRef,
  type GhostEvent,
  type GhostRun,
  type Pos,
  type PropSnapshot,
  type Rest,
  type Throw,
} from "@webwiz/protocol";
import { createEchoProp, createInterpolationBuffer, createRemoteWizard, type DocumentLayer, type EchoProp } from "@webwiz/render";
import { anchorOn, xOf, type Level, type PlatformInput, type Wizard } from "@webwiz/sim";

export type Point = { x: number; y: number };
/** The article's blocks by platform blockId and back (the scanner's). */
export type BlockLookup = { refOf(blockId: number): BlockRef | null; idOf(ref: BlockRef): number | null };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isArticleLine = (p: PlatformInput) => p.kind === "line" && p.blockId >= 0 && p.blockId < REST_BLOCK_BASE && p.charEnd > p.charStart;

/** The article line nearest a document point, and the character on it nearest the point. */
const nearestLine = (level: Level, x: number, y: number, blocks: BlockLookup) => {
  let best: { p: PlatformInput; d: number } | null = null;
  for (const p of level.platforms) {
    if (!isArticleLine(p)) continue;
    const dx = clamp(x, p.x0, p.x1) - x;
    const dy = p.y - y;
    const d = dx * dx + dy * dy;
    if (!best || d < best.d) best = { p, d };
  }
  if (!best) return null;
  const block = blocks.refOf(best.p.blockId);
  if (!block) return null;
  const { charOffset } = anchorOn({ ...best.p, id: -1 }, x);
  return { p: best.p, block, offset: Math.min(charOffset, MAX_BLOCK_UTF16_UNITS) };
};

/** A text anchor near a document point, from the level: for a bounce's keyframe. */
export const anchorNear = (level: Level, blocks: BlockLookup, x: number, y: number): Anchor | null => {
  const near = nearestLine(level, x, y, blocks);
  return near ? { kind: "text", block: near.block, offset: near.offset } : null;
};

/** The wizard's position for a run (ADR-001), or null when no article line is within the re-anchor limit. */
export const ghostPosOf = (w: Wizard, level: Level, blocks: BlockLookup): Pos | null => {
  const cx = w.x + w.w / 2;
  const feet = w.y + w.h;
  if (w.onGround && w.anchor && w.ground?.kind === "platform") {
    const block = blocks.refOf(w.anchor.blockId);
    if (block) return { mode: "ground", at: { kind: "text", block, offset: Math.min(w.anchor.charOffset, MAX_BLOCK_UTF16_UNITS) }, facing: w.facing };
  }
  const near = nearestLine(level, cx, feet, blocks);
  if (!near) return null;
  const em = level.contentEmPx;
  const dx = (cx - xOf(near.p, near.offset)) / em;
  const dy = (feet - near.p.y) / em;
  if (!(Math.abs(dx) < AIR_REANCHOR_LIMIT_EM && Math.abs(dy) < AIR_REANCHOR_LIMIT_EM)) return null;
  const speed = (v: number) => clamp(v / em, -SPEED_CAP_EM_S, SPEED_CAP_EM_S);
  return { mode: "air", ref: { kind: "text", block: near.block, offset: near.offset }, dx, dy, vx: speed(w.vx), vy: speed(w.vy) };
};

/** Each level's article lines by block, built once per level. */
const linesByBlock = new WeakMap<Level, Map<number, PlatformInput[]>>();
const linesOf = (level: Level): Map<number, PlatformInput[]> => {
  let index = linesByBlock.get(level);
  if (!index) {
    index = new Map();
    for (const p of level.platforms) {
      if (!isArticleLine(p)) continue;
      const list = index.get(p.blockId);
      if (list) list.push(p);
      else index.set(p.blockId, [p]);
    }
    linesByBlock.set(level, index);
  }
  return index;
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

/** Where a position puts the wizard's feet (the middle of his bottom edge) on this page. */
export const feetOf = (pos: Pos, level: Level, blocks: BlockLookup, fallback: (a: Anchor) => Point | null): Point | null => {
  if (pos.mode === "ground") return pointOfAnchor(level, blocks, pos.at) ?? fallback(pos.at);
  const ref = pointOfAnchor(level, blocks, pos.ref) ?? fallback(pos.ref);
  return ref ? { x: ref.x + pos.dx * level.contentEmPx, y: ref.y + pos.dy * level.contentEmPx } : null;
};

/** The words an echo's prop shows: its snapshot's text, file name or label. */
const labelOf = (s: PropSnapshot): string => {
  const text = s.text ?? s.imageFile ?? s.label ?? s.kind;
  return text.length > 24 ? `${text.slice(0, 23)}…` : text;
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
