// The Level: the single source of geometry (extension doc, Section 5.5). The
// adapter's layout scan produces it; the controller (and, in slice 3, Planck's
// static bodies) read it. World units are CSS pixels in document coordinates.

export type PlatformKind = "line" | "block-top" | "rule";

/** A one-way platform: a horizontal edge the wizard can land on from above. */
export type PlatformInput = {
  x0: number;
  x1: number;
  y: number;
  /** Which block and which of its characters the platform covers (all presets keep this). */
  blockId: number;
  charStart: number;
  charEnd: number;
  /** A line of text (presets A and C), a block's top edge (preset B), or a thin drawn rule (ADR-023, decision 4: blockId −1, no characters). */
  kind: PlatformKind;
  /** Source element, stable across rescans (B2-05: a ledge's identity and scoped text holes); absent when unknown. */
  source?: number;
};
export type Platform = PlatformInput & { readonly id: number };

/** A solid box: images, figures, the infobox, tables, code blocks. */
export type SolidInput = {
  x: number;
  y: number;
  w: number;
  h: number;
  blockId: number;
  /** Its source element, stable across rescans (B2-05: a ledge's identity); absent when unknown. */
  source?: number;
};
export type Solid = SolidInput & { readonly id: number };

/**
 * A hole's rectangle (ADR-023, decision 2): where a grabbed element was, in document
 * px. It cuts the platforms it crosses at their height and takes out a solid it covers.
 */
export type HoleRect = { x: number; y: number; w: number; h: number };

/** Optional scope for a detached paint layer: never cut overlapping text or another owner. */
/**
 * `solid-span` (P3 B3): part of a solid, across its whole cross-section, along its long axis: a
 * frame side's segments that came off. The rest of the solid stays, in pieces with its id.
 */
export type HoleScope = { source: number; surface: "solid" | "rule" | "rule-span" | "solid-span" | "text" };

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
  /** A solid as its holes leave it (P3 B3): pieces with its id, none when covered. */
  solidPiecesOf(s: Solid): Solid[];
  /**
   * Adds platforms as the scan measures them, with the next ids (ruling 3 on the
   * week 2 report: play starts before the whole page is scanned). Existing ids
   * never change, so the wizard's ground stays valid.
   */
  addPlatforms(inputs: readonly PlatformInput[]): void;
  /** Adds solids found later (the rest of the page, scanned after playable; ADR-024, decision 6). */
  addSolids(inputs: readonly SolidInput[]): void;
  /** Cuts a grabbed element's rectangles out of the level (ADR-023); a hole with the same id is replaced. */
  addHole(id: number, rects: readonly HoleRect[], scope?: HoleScope): void;
  /** Heals a hole: its surfaces come back. */
  removeHole(id: number): void;
  /** The spans of a platform not under a hole, left to right (the whole platform when none). */
  piecesOf(p: Platform): [number, number][];
  /** Whether a platform has a hole in it. */
  holed(p: Platform): boolean;
  /** Changes with every hole added or removed (physics rebuilds its platform bodies). */
  holesVersion(): number;
};

/** How far above a platform a hole's rectangle may start and still cut it, px. */
const HOLE_TOLERANCE_PX = 2;
/** How far a hole's rectangle may fall short of a solid's box and still take it out, px. */
const HOLE_COVER_SLACK_PX = 1;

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
  // Holes, in the order they were made (Map order), so the result never depends on timing.
  const holes = new Map<number, { rects: readonly HoleRect[]; scope?: HoleScope }>();
  let version = 0;
  const cutting = (p: Platform): [number, number][] => {
    const spans: [number, number][] = [];
    for (const { rects, scope } of holes.values()) {
      if (scope && (scope.surface === "solid" || scope.surface === "solid-span" || p.source !== scope.source || (scope.surface === "text" ? p.kind === "rule" : p.kind !== "rule"))) continue;
      for (const r of rects) {
        if (scope && scope.surface !== "text" && (Math.abs(p.y - r.y) > 0.25 ||
          (scope.surface === "rule-span"
            ? r.x < p.x0 - 0.25 || r.x + r.w > p.x1 + 0.25
            : Math.abs(p.x0 - r.x) > 0.25 || Math.abs(p.x1 - r.x - r.w) > 0.25))) continue;
        if (r.x < p.x1 && r.x + r.w > p.x0 && r.y - HOLE_TOLERANCE_PX <= p.y && p.y <= r.y + r.h) spans.push([Math.max(p.x0, r.x), Math.min(p.x1, r.x + r.w)]);
      }
    }
    return spans.sort((a, b) => a[0] - b[0]);
  };
  const covered = (s: Solid) => {
    for (const { rects, scope } of holes.values()) {
      if (scope && (scope.surface !== "solid" || s.source !== scope.source)) continue;
      for (const r of rects) {
        if (scope && [r.x - s.x, r.y - s.y, r.w - s.w, r.h - s.h].some((d) => Math.abs(d) > 0.25)) continue;
        const k = HOLE_COVER_SLACK_PX;
        if (r.x <= s.x + k && r.y <= s.y + k && r.x + r.w >= s.x + s.w - k && r.y + r.h >= s.y + s.h - k) return true;
      }
    }
    return false;
  };
  /** What's left of a solid after its span holes (P3 B3), along its long axis; itself when none cut it. */
  const solidPieces = (s: Solid): Solid[] => {
    const alongY = s.h >= s.w;
    const cuts: [number, number][] = [];
    for (const { rects, scope } of holes.values()) {
      if (scope?.surface !== "solid-span" || scope.source !== s.source) continue;
      for (const r of rects) {
        const across = alongY ? Math.abs(r.x - s.x) <= 0.25 && Math.abs(r.w - s.w) <= 0.25 : Math.abs(r.y - s.y) <= 0.25 && Math.abs(r.h - s.h) <= 0.25;
        const a = alongY ? r.y : r.x, b = alongY ? r.y + r.h : r.x + r.w;
        const lo = alongY ? s.y : s.x, hi = alongY ? s.y + s.h : s.x + s.w;
        if (across && a < hi && b > lo) cuts.push([Math.max(lo, a), Math.min(hi, b)]);
      }
    }
    if (!cuts.length) return [s];
    cuts.sort((a, b) => a[0] - b[0]);
    const pieces: Solid[] = [];
    let at = alongY ? s.y : s.x;
    const end = alongY ? s.y + s.h : s.x + s.w;
    const piece = (a: number, b: number): Solid => alongY ? { ...s, y: a, h: b - a } : { ...s, x: a, w: b - a };
    for (const [a, b] of cuts) {
      if (a - at > 0.25) pieces.push(piece(at, a));
      at = Math.max(at, b);
    }
    if (end - at > 0.25) pieces.push(piece(at, end));
    return pieces;
  };
  for (const s of solids) solidGrid.add(s.id, s.x, s.y, s.x + s.w, s.y + s.h);
  const addSolid = (input: SolidInput) => {
    const s: Solid = { ...input, id: solids.length };
    solids.push(s);
    solidGrid.add(s.id, s.x, s.y, s.x + s.w, s.y + s.h);
  };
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
        .filter((s) => holes.size === 0 || !covered(s))
        .flatMap((s) => holes.size === 0 ? [s] : solidPieces(s))
        .filter((s) => s.x + s.w >= x0 && s.x <= x1 && s.y + s.h >= y0 && s.y <= y1),
    solidPiecesOf: (s) => holes.size === 0 ? [s] : covered(s) ? [] : solidPieces(s),
    addPlatforms: (inputs) => inputs.forEach(addPlatform),
    addSolids: (inputs) => inputs.forEach(addSolid),
    addHole: (id, rects, scope) => {
      holes.delete(id);
      holes.set(id, { rects: rects.map((r) => ({ ...r })), ...(scope ? { scope: { ...scope } } : {}) });
      version++;
    },
    removeHole: (id) => {
      if (holes.delete(id)) version++;
    },
    piecesOf: (p) => {
      if (holes.size === 0) return [[p.x0, p.x1]];
      const pieces: [number, number][] = [];
      let at = p.x0;
      for (const [a, b] of cutting(p)) {
        if (a > at) pieces.push([at, a]);
        at = Math.max(at, b);
      }
      if (at < p.x1) pieces.push([at, p.x1]);
      return pieces;
    },
    holed: (p) => holes.size > 0 && cutting(p).length > 0,
    holesVersion: () => version,
  };
};
