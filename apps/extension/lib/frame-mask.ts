// Nine-slice frame mask. A 3x3 RGBA raster has one sample per border-image
// region. Corners belong to the horizontal strokes; middle is never painted.
// PNG is a tiny locally synthesized bitmap, not page content, remote code or
// an external resource. No canvas, DOM writes, layout reads or canvas taint.
import type { PaintLayer } from "./source";
import { notePreview } from "./preview";

export const FRAME_SIDES = ["top", "right", "bottom", "left"] as const;
/** A removed side, or one segment of it (P3 B3: `index` along the side, as `sideSegments` cuts it). */
export type MaskCut = PaintLayer | { layer: PaintLayer; index: number };
/** The grid (P3 B3): segments across the horizontal sides and down the vertical ones; 1 × 1 is the 3 × 3 mask. */
export type MaskGrid = { across: number; down: number };
const ONE: MaskGrid = { across: 1, down: 1 };
/**
 * (across + 2) × (down + 2) pixels, one per segment. A horizontal side owns its row, its corners
 * in its end segments; a vertical side owns its column between them; the middle is never painted.
 */
export const frameMaskPixels = (color: string, removed: readonly MaskCut[], grid: MaskGrid = ONE): Uint8Array => {
  const match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(color);
  const rgb = match?.slice(1).map(Number);
  if (!rgb || rgb.some((v) => v > 255)) throw new Error("invalid frame color");
  if (![grid.across, grid.down].every((n) => Number.isInteger(n) && n >= 1 && n <= 16)) throw new Error("invalid frame grid");
  const gone = (layer: PaintLayer, index: number) => removed.some((r) => typeof r === "string" ? r === layer : r.layer === layer && r.index === index);
  const w = grid.across + 2, h = grid.down + 2;
  const out: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const along = Math.min(grid.across - 1, Math.max(0, x - 1));
    const owner: [PaintLayer, number] | null = y === 0 ? ["top", along] : y === h - 1 ? ["bottom", along]
      : x === 0 ? ["left", y - 1] : x === w - 1 ? ["right", y - 1] : null;
    out.push(...(owner === null || gone(owner[0], owner[1]) ? [0, 0, 0, 0] : [...rgb, 255]));
  }
  return Uint8Array.from(out);
};

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const crc32 = (bytes: readonly number[]) => {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
const chunk = (name: string, bytes: readonly number[]) => {
  const body = [...name].map((c) => c.charCodeAt(0)).concat(bytes);
  return [...u32(bytes.length), ...body, ...u32(crc32(body))];
};

/** Tiny PNG with a single uncompressed zlib block: one pixel per segment (P3 B3), at most 18 × 18. */
export const frameMaskUrl = (color: string, removed: readonly MaskCut[], grid: MaskGrid = ONE): string => {
  notePreview("ww-preview-frames");
  const rgba = frameMaskPixels(color, removed, grid);
  const w = grid.across + 2, h = grid.down + 2;
  const raw = Array.from({ length: h }, (_, i) => [0, ...rgba.slice(i * w * 4, (i + 1) * w * 4)]).flat();
  let a = 1, b = 0;
  for (const n of raw) { a = (a + n) % 65521; b = (b + a) % 65521; }
  const len = raw.length;
  const zlib = [0x78, 0x01, 0x01, len & 255, len >>> 8, (~len) & 255, ((~len) >>> 8) & 255, ...raw, ...u32((b << 16) | a)];
  const png = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk("IDAT", zlib), ...chunk("IEND", [])];
  return `data:image/png;base64,${btoa(String.fromCharCode(...png))}`;
};

/** A restrictive page CSP can deny inline image data. Don't admit a frame
 * unless the same document can decode the exact kind of mask. */
export const probeFrameMask = async (win: Window): Promise<boolean> => {
  try {
    const image = win.document.createElement("img");
    image.src = frameMaskUrl("rgb(0, 0, 0)", []);
    await image.decode();
    return image.naturalWidth === 3 && image.naturalHeight === 3;
  } catch { return false; }
};
