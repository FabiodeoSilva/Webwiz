// Ghost runs (spike S12; ADR-021, decision 8): the format's rules and codecs, pure.
//
// A run's positions are ADR-001 wire updates (update-codec.ts), one every 100 ms
// from the start, back to back in one byte string; a wire update knows its own
// length from its flags, so nothing separates them. The u16 block ID indexes the
// run's own block table, as it will index a room's canonical table. The bytes are
// stored as base64, so a run stays a JSON value for chrome.storage. A run is at
// most 64 KB as UTF-8 JSON; the recorder stops at the cap rather than drop the start.
//
// Version 2 (ADR-024 amendment 1, M2 G1): an entry of the table is an article block
// or, for positions over the header, sidebars and footer, an element named by its
// exact structural path from `body` (the holes' selector form). Frames on an
// element take box anchors only: a spot across the element's box, plus the air
// offset. Version 1 runs aren't migrated: they no longer pass and are dropped.

import { decodeUpdate, encodeUpdate, type WireAnchor, type WirePos } from "./update-codec.js";
import type { BlockRef } from "./schemas/positions.js";
import type { GhostRun } from "./schemas/ghost.js";
import { HOLE_SELECTOR } from "./holes.js";

export const GHOST_VERSION = 2;

/** An element outside the article: child positions from `body`, as a hole's selector (ADR-024 amendment 1). */
export type ElementRef = { el: string };
/** An entry of a run's block table. */
export type GhostBlock = BlockRef | ElementRef;
/** A spot in a run: text on an article block, or across a block's or an element's box. */
export type GhostAnchor = { kind: "text"; block: BlockRef; offset: number } | { kind: "box"; block: GhostBlock; u: number; v: number };
/** A position in a run: an ADR-001 position whose box anchors may hang on an element. */
export type GhostPos =
  | { mode: "ground"; at: GhostAnchor; facing: 1 | -1 }
  | { mode: "air"; ref: GhostAnchor; dx: number; dy: number; vx: number; vy: number };

/** The path form an element entry takes. */
export const ELEMENT_PATH = HOLE_SELECTOR;
export const isElementRef = (b: GhostBlock): b is ElementRef => "el" in b;
/** Positions per second (ADR-021, decision 8). */
export const GHOST_HZ = 10;
export const GHOST_FRAME_MS = 1000 / GHOST_HZ;
/** A run's size as UTF-8 JSON. */
export const MAX_GHOST_BYTES = 64 * 1024;
/** Runs kept per page, newest first. */
export const GHOST_RUNS_PER_PAGE = 3;
/** Pages kept, the most recently recorded first: bounds the record at about 2 MB of local storage's 10. */
export const GHOST_PAGES_KEPT = 10;
export const MAX_GHOST_BLOCKS = 0xffff;
export const MAX_GHOST_EVENTS = 1024;
export const MAX_GHOST_WIDTH_PX = 16384;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VALUE = new Map([...ALPHABET].map((c, i) => [c, i]));

export const toBase64 = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63]! : "=";
    out += i + 2 < bytes.length ? ALPHABET[n & 63]! : "=";
  }
  return out;
};

/** Canonical padded base64 only: anything `toBase64` wouldn't write throws. */
export const fromBase64 = (text: string): Uint8Array => {
  if (text.length % 4 !== 0) throw new RangeError("base64 length must be a multiple of 4");
  const pad = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - pad);
  for (let i = 0, o = 0; i < text.length; i += 4) {
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const c = text[i + k]!;
      const last = i + 4 === text.length;
      const v = c === "=" && last && k >= 4 - pad ? 0 : VALUE.get(c);
      if (v === undefined) throw new RangeError("not base64");
      n = (n << 6) | v;
    }
    for (let k = 0; k < 3 && o < bytes.length; k++) bytes[o++] = (n >> (16 - 8 * k)) & 255;
  }
  if (toBase64(bytes) !== text) throw new RangeError("base64 must be canonical");
  return bytes;
};

/** Wire updates back to back. */
export const packFrames = (frames: readonly WirePos[]): Uint8Array => {
  const parts = frames.map(encodeUpdate);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

/** The wire updates in `bytes`; throws on a broken one or trailing bytes. */
export const unpackFrames = (bytes: Uint8Array): WirePos[] => {
  const frames: WirePos[] = [];
  for (let i = 0; i < bytes.length; ) {
    if (i + 5 > bytes.length) throw new RangeError("truncated frame");
    const flags = bytes[i + 4]!;
    const length = 5 + (flags & 4 ? 2 : 0) + (flags & 1 ? 8 : 0);
    if (i + length > bytes.length) throw new RangeError("truncated frame");
    frames.push(decodeUpdate(bytes.subarray(i, i + length)));
    i += length;
  }
  return frames;
};

/** UTF-8 bytes of a JS string (lone surrogates count as U+FFFD, 3 bytes, as JSON.stringify escapes them anyway). */
export const utf8Length = (text: string): number => {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
};

/** A run's size: its UTF-8 JSON. */
export const ghostBytes = (run: GhostRun): number => utf8Length(JSON.stringify(run));

/** What's wrong with a run whose fields each have the right shape, or null: size, frames, block IDs. */
export const checkGhostRun = (run: GhostRun): string | null => {
  if (ghostBytes(run) > MAX_GHOST_BYTES) return `a run is at most ${MAX_GHOST_BYTES} bytes`;
  let frames: WirePos[];
  try {
    frames = unpackFrames(fromBase64(run.frames));
  } catch (e) {
    return `frames: ${(e as Error).message}`;
  }
  if (frames.some((f) => f.block >= run.blocks.length)) return "a frame names a block outside the table";
  for (const f of frames) {
    const anchor = f.mode === "ground" ? f.at : f.ref;
    if (anchor.kind === "text" && isElementRef(run.blocks[f.block]!)) return "a frame on an element takes a box anchor";
  }
  return null;
};

const blockKey = (b: GhostBlock): string => (isElementRef(b) ? `el:${b.el}` : `${b.fp}:${b.occ}`);

/** A run's block table while recording: each block gets the next ID the first time a frame names it. */
export const createBlockTable = () => {
  const ids = new Map<string, number>();
  const blocks: GhostBlock[] = [];
  return {
    blocks,
    /** The block's ID if the table has it. */
    find: (block: GhostBlock): number | undefined => ids.get(blockKey(block)),
    /** The block's ID, and whether it was new (null: the table is full). */
    idOf(block: GhostBlock): { id: number; added: boolean } | null {
      const known = ids.get(blockKey(block));
      if (known !== undefined) return { id: known, added: false };
      if (blocks.length >= MAX_GHOST_BLOCKS) return null;
      ids.set(blockKey(block), blocks.length);
      blocks.push(block);
      return { id: blocks.length - 1, added: true };
    },
  };
};

const wireAnchor = (a: GhostAnchor): WireAnchor => (a.kind === "text" ? { kind: "text", offset: a.offset } : { kind: "box", u: a.u, v: a.v });
const anchorOf = (block: GhostBlock, a: WireAnchor): GhostAnchor => {
  if (a.kind === "box") return { kind: "box", block, u: a.u, v: a.v };
  if (isElementRef(block)) throw new RangeError("a frame on an element takes a box anchor");
  return { kind: "text", block, offset: a.offset };
};

/** A position on the wire, its block named by `id`. */
export const toWire = (pos: GhostPos, id: number): WirePos =>
  pos.mode === "ground"
    ? { mode: "ground", block: id, at: wireAnchor(pos.at), facing: pos.facing }
    : { mode: "air", block: id, ref: wireAnchor(pos.ref), dx: pos.dx, dy: pos.dy, vx: pos.vx, vy: pos.vy };

/** The block a position hangs on. */
export const blockOfPos = (pos: GhostPos): GhostBlock => (pos.mode === "ground" ? pos.at.block : pos.ref.block);

/** A wire position back as a position, its block from the run's table. */
export const fromWire = (w: WirePos, blocks: readonly GhostBlock[]): GhostPos => {
  const block = blocks[w.block];
  if (!block) throw new RangeError("block outside the table");
  return w.mode === "ground"
    ? { mode: "ground", at: anchorOf(block, w.at), facing: w.facing }
    : { mode: "air", ref: anchorOf(block, w.ref), dx: w.dx, dy: w.dy, vx: w.vx, vy: w.vy };
};

/** A checked run's positions, one per GHOST_FRAME_MS from its start. */
export const ghostPositions = (run: GhostRun): GhostPos[] => unpackFrames(fromBase64(run.frames)).map((w) => fromWire(w, run.blocks));

/** How long a run lasts, ms. */
export const ghostDurationMs = (run: GhostRun): number => ghostPositions(run).length * GHOST_FRAME_MS;
