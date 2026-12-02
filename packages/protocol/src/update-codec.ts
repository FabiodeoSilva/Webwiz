// The live position update (ADR-001, "On the network"): a position on the wire,
// with the block named by its 16-bit ID in the server's canonical block table.
//
// Layout, all integers big-endian:
//   u16 block ID
//   u16 character offset (text anchor) or u × 65535 (box anchor)
//   u8  flags: bit 0 air, bit 1 facing left (ground only), bit 2 box anchor; bits 3-7 must be 0
//   u16 v × 65535                         (box anchors only)
//   i16 dx, dy in 1/256 em; i16 vx, vy in 1/64 em/s   (air only)
// The rules are tighter than the fields (ADR-001 ruling): |dx|, |dy| stay below
// 64 em (re-anchor first) and |vx|, |vy| at most 511 em/s (the speed cap). Both
// directions refuse anything outside them.
// Sizes: ground 5 bytes (7 with a box anchor), air 13 bytes (15 with a box anchor).

import { AIR_REANCHOR_LIMIT_EM, MAX_BLOCKS_PER_ARTICLE, MAX_BLOCK_UTF16_UNITS, SPEED_CAP_EM_S } from "./limits.js";

export const AIR_OFFSET_STEPS_PER_EM = 256; // ±128 em
export const AIR_VELOCITY_STEPS_PER_EM_S = 64; // ±512 em/s

const FLAG_AIR = 1;
const FLAG_FACING_LEFT = 2;
const FLAG_BOX = 4;
const FLAG_RESERVED = ~(FLAG_AIR | FLAG_FACING_LEFT | FLAG_BOX) & 0xff;
const FRACTION_STEPS = 0xffff;

export type WireAnchor = { kind: "text"; offset: number } | { kind: "box"; u: number; v: number };

export type WirePos =
  | { mode: "ground"; block: number; at: WireAnchor; facing: 1 | -1 }
  | { mode: "air"; block: number; ref: WireAnchor; dx: number; dy: number; vx: number; vy: number };

const u16 = (name: string, value: number, max: number): number => {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new RangeError(`${name} must be an integer from 0 to ${max}`);
  return value;
};

const fraction = (name: string, value: number): number => {
  if (!(value >= 0 && value <= 1)) throw new RangeError(`${name} must be from 0 to 1`);
  return Math.round(value * FRACTION_STEPS);
};

const i16 = (name: string, value: number, steps: number): number => {
  const q = Math.round(value * steps);
  if (!Number.isFinite(q) || q < -0x8000 || q > 0x7fff) {
    throw new RangeError(`${name} must be finite and within ±${0x8000 / steps}`);
  }
  return q;
};

const withinRules = (dx: number, dy: number, vx: number, vy: number): string | null => {
  if (!(Math.abs(dx) < AIR_REANCHOR_LIMIT_EM && Math.abs(dy) < AIR_REANCHOR_LIMIT_EM)) {
    return `air offsets must stay below ${AIR_REANCHOR_LIMIT_EM} em: re-anchor to a nearer block`;
  }
  if (!(Math.abs(vx) <= SPEED_CAP_EM_S && Math.abs(vy) <= SPEED_CAP_EM_S)) return `air speed is capped at ${SPEED_CAP_EM_S} em/s`;
  return null;
};

export const encodeUpdate = (pos: WirePos): Uint8Array => {
  if (pos.mode === "air") {
    const broken = withinRules(pos.dx, pos.dy, pos.vx, pos.vy);
    if (broken) throw new RangeError(broken);
  }
  const anchor = pos.mode === "ground" ? pos.at : pos.ref;
  const box = anchor.kind === "box";
  const air = pos.mode === "air";
  const bytes = new Uint8Array(5 + (box ? 2 : 0) + (air ? 8 : 0));
  const view = new DataView(bytes.buffer);

  view.setUint16(0, u16("block", pos.block, MAX_BLOCKS_PER_ARTICLE));
  view.setUint16(2, box ? fraction("u", anchor.u) : u16("offset", anchor.offset, MAX_BLOCK_UTF16_UNITS));
  let flags = 0;
  if (air) flags |= FLAG_AIR;
  if (pos.mode === "ground" && pos.facing === -1) flags |= FLAG_FACING_LEFT;
  if (box) flags |= FLAG_BOX;
  view.setUint8(4, flags);

  let at = 5;
  if (box) {
    view.setUint16(at, fraction("v", anchor.v));
    at += 2;
  }
  if (air) {
    const dx = i16("dx", pos.dx, AIR_OFFSET_STEPS_PER_EM);
    const dy = i16("dy", pos.dy, AIR_OFFSET_STEPS_PER_EM);
    const vx = i16("vx", pos.vx, AIR_VELOCITY_STEPS_PER_EM_S);
    const vy = i16("vy", pos.vy, AIR_VELOCITY_STEPS_PER_EM_S);
    // Rounding can carry a value just inside the rules onto the limit (63.999 em → 64 em),
    // which decodeUpdate refuses: check the quantized values too, so every encoded update decodes.
    const broken = withinRules(dx / AIR_OFFSET_STEPS_PER_EM, dy / AIR_OFFSET_STEPS_PER_EM, vx / AIR_VELOCITY_STEPS_PER_EM_S, vy / AIR_VELOCITY_STEPS_PER_EM_S);
    if (broken) throw new RangeError(broken);
    view.setInt16(at, dx);
    view.setInt16(at + 2, dy);
    view.setInt16(at + 4, vx);
    view.setInt16(at + 6, vy);
  }
  return bytes;
};

/** Decodes one update. Throws RangeError on anything malformed; positions come back quantized. */
export const decodeUpdate = (bytes: Uint8Array): WirePos => {
  if (bytes.length < 5) throw new RangeError("update is shorter than 5 bytes");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = view.getUint8(4);
  if (flags & FLAG_RESERVED) throw new RangeError("reserved flag bits are set");
  const air = (flags & FLAG_AIR) !== 0;
  const box = (flags & FLAG_BOX) !== 0;
  if (air && flags & FLAG_FACING_LEFT) throw new RangeError("facing is only sent on the ground");
  const expected = 5 + (box ? 2 : 0) + (air ? 8 : 0);
  if (bytes.length !== expected) throw new RangeError(`expected ${expected} bytes, got ${bytes.length}`);

  const block = view.getUint16(0);
  const first = view.getUint16(2);
  let at = 5;
  let anchor: WireAnchor;
  if (box) {
    anchor = { kind: "box", u: first / FRACTION_STEPS, v: view.getUint16(at) / FRACTION_STEPS };
    at += 2;
  } else {
    anchor = { kind: "text", offset: first };
  }
  if (!air) return { mode: "ground", block, at: anchor, facing: flags & FLAG_FACING_LEFT ? -1 : 1 };

  // `+ 0` turns -0 into 0, so a decoded position compares equal to its source.
  const dx = view.getInt16(at) / AIR_OFFSET_STEPS_PER_EM + 0;
  const dy = view.getInt16(at + 2) / AIR_OFFSET_STEPS_PER_EM + 0;
  const vx = view.getInt16(at + 4) / AIR_VELOCITY_STEPS_PER_EM_S + 0;
  const vy = view.getInt16(at + 6) / AIR_VELOCITY_STEPS_PER_EM_S + 0;
  const broken = withinRules(dx, dy, vx, vy);
  if (broken) throw new RangeError(broken);
  return { mode: "air", block, ref: anchor, dx, dy, vx, vy };
};
