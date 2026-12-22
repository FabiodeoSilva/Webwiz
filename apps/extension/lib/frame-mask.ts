// Nine-slice frame mask. A 3x3 RGBA raster has one sample per border-image
// region. Corners belong to the horizontal strokes; middle is never painted.
// PNG is a tiny locally synthesized bitmap, not page content, remote code or
// an external resource. No canvas, DOM writes, layout reads or canvas taint.
import type { PaintLayer } from "./source";
import { notePreview } from "./preview";

export const FRAME_SIDES = ["top", "right", "bottom", "left"] as const;
export const frameMaskPixels = (color: string, removed: readonly PaintLayer[]): Uint8Array => {
  const match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(color);
  const rgb = match?.slice(1).map(Number);
  if (!rgb || rgb.some((v) => v > 255)) throw new Error("invalid frame color");
  const owners = ["top", "top", "top", "left", null, "right", "bottom", "bottom", "bottom"] as const;
  return Uint8Array.from(owners.flatMap((side) => side === null || removed.includes(side) ? [0, 0, 0, 0] : [...rgb, 255]));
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

/** Tiny PNG with a single uncompressed zlib block (exactly 39 raw bytes). */
export const frameMaskUrl = (color: string, removed: readonly PaintLayer[]): string => {
  notePreview("ww-preview-frames");
  const rgba = frameMaskPixels(color, removed);
  const raw = Array.from({ length: 3 }, (_, i) => [0, ...rgba.slice(i * 12, i * 12 + 12)]).flat();
  let a = 1, b = 0;
  for (const n of raw) { a = (a + n) % 65521; b = (b + a) % 65521; }
  const len = raw.length;
  const zlib = [0x78, 0x01, 0x01, len & 255, len >>> 8, (~len) & 255, ((~len) >>> 8) & 255, ...raw, ...u32((b << 16) | a)];
  const png = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", [...u32(3), ...u32(3), 8, 6, 0, 0, 0]), ...chunk("IDAT", zlib), ...chunk("IEND", [])];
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
