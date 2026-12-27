// The glove's eye (owner, 2026-12-27: "I can stop time and flag"): what is under it on the page,
// whether a body clips into another body or the page's solids, and the flags, carried in the URL
// (the lab saves nothing). Pure: it reads only what the game already reports (its status and its
// level), so nothing of it ships in the game.
import { decodeScene, encodeScene, type Scene } from "./lab-scene";

/** A body as the game's status reports it: centre and angle (document px, radians), size, velocity (px/s). */
export type Inspectable = {
  obj: string;
  kind: string;
  phase: string;
  plane: string | null;
  at: { x: number; y: number } | null;
  angle: number | null;
  size: { w: number; h: number };
  v: { x: number; y: number } | null;
  sleeping: boolean;
};
/** A wall or block of the page (the level's solids), document px. */
export type SolidBox = { x: number; y: number; w: number; h: number };
/** A turned box: centre, size and angle. */
export type TurnedBox = { x: number; y: number; w: number; h: number; angle: number };

/** Overlap the solver lets stand while bodies rest on each other, px: deeper is a clip. */
export const CLIP_SLOP_PX = 2;

const cornersOf = (b: TurnedBox): [number, number][] => {
  const c = Math.cos(b.angle), s = Math.sin(b.angle), hw = b.w / 2, hh = b.h / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [b.x + u! * c - v! * s, b.y + u! * s + v! * c]);
};

/** Whether a point is inside a turned box. */
const inside = (b: TurnedBox, x: number, y: number): boolean => {
  const c = Math.cos(-b.angle), s = Math.sin(-b.angle), dx = x - b.x, dy = y - b.y;
  return Math.abs(dx * c - dy * s) <= b.w / 2 && Math.abs(dx * s + dy * c) <= b.h / 2;
};

/** How deep two turned boxes overlap: the least push along either box's axes that parts them, px (0 when apart). */
export const overlapDepth = (a: TurnedBox, b: TurnedBox): number => {
  const ca = cornersOf(a), cb = cornersOf(b);
  let least = Infinity;
  for (const angle of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const ax = Math.cos(angle), ay = Math.sin(angle);
    const span = (cs: [number, number][]) => {
      let lo = Infinity, hi = -Infinity;
      for (const [x, y] of cs) { const d = x * ax + y * ay; lo = Math.min(lo, d); hi = Math.max(hi, d); }
      return [lo, hi] as const;
    };
    const [a0, a1] = span(ca), [b0, b1] = span(cb);
    const o = Math.min(a1, b1) - Math.max(a0, b0);
    if (o <= 0) return 0;
    least = Math.min(least, o);
  }
  return least;
};

const boxOf = (p: Inspectable): TurnedBox | null =>
  p.at ? { x: p.at.x, y: p.at.y, w: p.size.w, h: p.size.h, angle: p.angle ?? 0 } : null;

export type Clip = { with: "prop" | "solid"; id: string; depth: number };
export type PropHit = Inspectable & { speed: number; clips: Clip[] };

/**
 * The bodies under a point (document px), smallest first (the one you most likely meant), each with
 * its speed and what it clips into: bodies in its own plane (ADR-031: planes never touch), and the
 * page's solids, the ground of every plane but Back (decision 7).
 */
export const propsAt = (pt: { x: number; y: number }, props: readonly Inspectable[], solids: readonly SolidBox[]): PropHit[] => {
  const hits: PropHit[] = [];
  for (const p of props) {
    const b = boxOf(p);
    if (!b || !inside(b, pt.x, pt.y)) continue;
    const clips: Clip[] = [];
    for (const q of props) {
      const qb = q === p || q.plane !== p.plane ? null : boxOf(q);
      const d = qb ? overlapDepth(b, qb) : 0;
      if (d > CLIP_SLOP_PX) clips.push({ with: "prop", id: q.obj, depth: d });
    }
    if (p.plane !== "back") {
      for (const [i, s] of solids.entries()) {
        const d = overlapDepth(b, { x: s.x + s.w / 2, y: s.y + s.h / 2, w: s.w, h: s.h, angle: 0 });
        if (d > CLIP_SLOP_PX) clips.push({ with: "solid", id: String(i), depth: d });
      }
    }
    clips.sort((m, n) => n.depth - m.depth);
    hits.push({ ...p, speed: p.v ? Math.hypot(p.v.x, p.v.y) : 0, clips });
  }
  return hits.sort((m, n) => m.size.w * m.size.h - n.size.w * n.size.h);
};

/** What a flag points at: a part of Jay (deepest first) in a motion, a body, a specimen, or a point. */
export type FlagWhat =
  | { k: "jay"; parts: string[]; motion: string; phase: number }
  | { k: "prop"; kind: string; phase: string; plane: string; speed: number; clip: { with: "prop" | "solid"; depth: number } | null }
  | { k: "el"; specimen: string }
  | { k: "pt" };
/** A flag: where and when (the game's step, and the time scale it was placed at), what, and a note. */
/** A flag: where and when, what was under the glove, the note, and the scene around Jay (lab-scene.ts). */
export type Flag = { section: string; frame: number; scale: number; x: number; y: number; what: FlagWhat; note: string; scene: Scene | null; level: FlagLevel };
/** Red: a bug, a priority. Yellow: not happy with it (owner, 2026-12-27). */
export type FlagLevel = "bug" | "meh";

// Fields are joined by ~ and flags by commas; every field is escaped, so a note can say anything.
const esc = (s: string) => encodeURIComponent(s).replace(/~/g, "%7E");
const num = (s: string | undefined): number | null => {
  if (s === undefined || s === "" || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
};

const whatText = (w: FlagWhat): string => {
  switch (w.k) {
    case "jay": return ["jay", w.parts.join("."), w.motion, String(Math.round(w.phase * 100) / 100)].map(esc).join(":");
    case "prop": return ["prop", w.kind, w.phase, w.plane, String(Math.round(w.speed)), w.clip ? `${w.clip.with}.${Math.round(w.clip.depth)}` : ""].map(esc).join(":");
    case "el": return ["el", w.specimen].map(esc).join(":");
    case "pt": return "pt";
  }
};

const whatOf = (text: string): FlagWhat | null => {
  const f = text.split(":").map(decodeURIComponent);
  switch (f[0]) {
    case "jay": {
      const phase = num(f[3]);
      return f[1] && f[2] && phase !== null ? { k: "jay", parts: f[1].split("."), motion: f[2], phase } : null;
    }
    case "prop": {
      const speed = num(f[4]);
      if (!f[1] || !f[2] || !f[3] || speed === null) return null;
      const [w, d] = (f[5] ?? "").split(".");
      const depth = num(d);
      const clip = (w === "prop" || w === "solid") && depth !== null ? { with: w as "prop" | "solid", depth } : null;
      return { k: "prop", kind: f[1], phase: f[2], plane: f[3], speed, clip };
    }
    case "el": return f[1] ? { k: "el", specimen: f[1] } : null;
    case "pt": return f.length === 1 ? { k: "pt" } : null;
    default: return null;
  }
};

/** The flags as one URL value. */
export const encodeFlags = (flags: readonly Flag[]): string =>
  flags.map((f) => [esc(f.section), String(f.frame), String(f.scale), String(Math.round(f.x)), String(Math.round(f.y)), whatText(f.what), esc(f.note), f.scene ? esc(encodeScene(f.scene)) : "", f.level === "meh" ? "y" : "r"].join("~")).join(",");

/** The flags read back from the URL; one that can't be read is left out. */
export const decodeFlags = (text: string): Flag[] => {
  const out: Flag[] = [];
  for (const part of text ? text.split(",") : []) {
    const f = part.split("~");
    if (f.length < 7 || f.length > 9) continue; // 7: a flag from before scenes; 8: before red and yellow
    try {
      const frame = num(f[1]), scale = num(f[2]), x = num(f[3]), y = num(f[4]);
      const what = whatOf(f[5]!);
      const section = decodeURIComponent(f[0]!);
      if (!section || frame === null || scale === null || x === null || y === null || !what) continue;
      out.push({ section, frame, scale, x, y, what, note: decodeURIComponent(f[6]!), scene: f[7] ? decodeScene(decodeURIComponent(f[7])) : null, level: f[8] === "y" ? "meh" : "bug" });
    } catch {
      continue; // a malformed escape: not one of ours
    }
  }
  return out;
};
