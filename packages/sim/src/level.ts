// The Level: the single source of geometry (extension doc, Section 5.5). The
// adapter's layout scan produces it; the controller (and, in slice 3, Planck's
// static bodies) read it. World units are CSS pixels in document coordinates.

export type PlatformKind = "line" | "block-top";

/** A one-way platform: a horizontal edge the wizard can land on from above. */
export type PlatformInput = {
  x0: number;
  x1: number;
  y: number;
  /** Which block and which of its characters the platform covers (all presets keep this). */
  blockId: number;
  charStart: number;
  charEnd: number;
  /** A line of text (presets A and C) or a block's top edge (preset B). */
  kind: PlatformKind;
};
export type Platform = PlatformInput & { readonly id: number };

/** A solid box: images, figures, the infobox, tables, code blocks. */
export type SolidInput = { x: number; y: number; w: number; h: number; blockId: number };
export type Solid = SolidInput & { readonly id: number };

export type LevelInput = {
  platforms: readonly PlatformInput[];
  solids: readonly SolidInput[];
  /** The document's scroll size: the page's left/right edges and bottom. */
  width: number;
  height: number;
  /** The article's body font size in px, to convert the em-based speed cap. */
  contentEmPx: number;
};

export type Level = {
  readonly platforms: readonly Platform[];
  readonly solids: readonly Solid[];
  readonly width: number;
  readonly height: number;
  readonly contentEmPx: number;
  /** Platforms touching the rectangle (edges inclusive), in id order. */
  platformsIn(x0: number, y0: number, x1: number, y1: number): Platform[];
  /** Solids touching the rectangle (edges inclusive), in id order. */
  solidsIn(x0: number, y0: number, x1: number, y1: number): Solid[];
  /**
   * Adds platforms as the scan measures them, with the next ids (ruling 3 on the
   * week 2 report: play starts before the whole page is scanned). Existing ids
   * never change, so the wizard's ground stays valid.
   */
  addPlatforms(inputs: readonly PlatformInput[]): void;
};

/** Uniform grid cells of about 256 px (Section 5.5). */
export const CELL_PX = 256;

const cell = (v: number) => Math.floor(v / CELL_PX);
const key = (cx: number, cy: number) => `${cx},${cy}`;

const makeGrid = () => {
  const cells = new Map<string, number[]>();
  const add = (id: number, x0: number, y0: number, x1: number, y1: number) => {
    for (let cy = cell(y0); cy <= cell(y1); cy++) {
      for (let cx = cell(x0); cx <= cell(x1); cx++) {
        const k = key(cx, cy);
        const list = cells.get(k);
        if (list) list.push(id);
        else cells.set(k, [id]);
      }
    }
  };
  const candidates = (x0: number, y0: number, x1: number, y1: number): number[] => {
    const seen = new Set<number>();
    for (let cy = cell(y0); cy <= cell(y1); cy++) {
      for (let cx = cell(x0); cx <= cell(x1); cx++) for (const id of cells.get(key(cx, cy)) ?? []) seen.add(id);
    }
    return [...seen].sort((a, b) => a - b);
  };
  return { add, candidates };
};

export const buildLevel = (input: LevelInput): Level => {
  const platforms: Platform[] = input.platforms.map((p, id) => ({ ...p, id }));
  const solids: Solid[] = input.solids.map((s, id) => ({ ...s, id }));
  const platformGrid = makeGrid();
  const solidGrid = makeGrid();
  const addPlatform = (input: PlatformInput) => {
    const p: Platform = { ...input, id: platforms.length };
    platforms.push(p);
    platformGrid.add(p.id, p.x0, p.y, p.x1, p.y);
  };
  for (const p of platforms) platformGrid.add(p.id, p.x0, p.y, p.x1, p.y);
  for (const s of solids) solidGrid.add(s.id, s.x, s.y, s.x + s.w, s.y + s.h);
  return {
    platforms,
    solids,
    width: input.width,
    height: input.height,
    contentEmPx: input.contentEmPx,
    platformsIn: (x0, y0, x1, y1) =>
      platformGrid
        .candidates(x0, y0, x1, y1)
        .map((id) => platforms[id] as Platform)
        .filter((p) => p.x1 >= x0 && p.x0 <= x1 && p.y >= y0 && p.y <= y1),
    solidsIn: (x0, y0, x1, y1) =>
      solidGrid
        .candidates(x0, y0, x1, y1)
        .map((id) => solids[id] as Solid)
        .filter((s) => s.x + s.w >= x0 && s.x <= x1 && s.y + s.h >= y0 && s.y <= y1),
    addPlatforms: (inputs) => inputs.forEach(addPlatform),
  };
};
