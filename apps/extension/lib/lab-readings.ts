// The lab's readings (owner, 2026-12-27: "everything that can show will show", and the report writes
// itself): what the instruments measure while the owner runs an experiment, from what the game
// already reports. Pure: the lab passes in a sample each frame, with its own time; nothing here
// reads a clock. Everything is in document px and px/s; the lab shows it in metres.

/** One frame of what the game reports: Jay's box, the loose props, and the running counts. */
export type Sample = {
  /** Seconds, from the lab's own clock. */
  t: number;
  /** Jay: his box's top-left, its height, and what he touches (the game's contact). */
  jay: { x: number; y: number; onGround: boolean; h?: number; contact?: "ground" | "wall" | "ledge" | "air" } | null;
  /** The loose props; the lab passes what the game says of each (a hinge, its angle, asleep, a piece's script and size). */
  props: { obj: string; x: number; y: number; angle?: number; sleeping?: boolean; hinged?: boolean; piece?: boolean; script?: Script; chars?: number }[];
  /** The game's running totals: pieces freed, grabs or breaks refused. */
  freed: number;
  refused: number;
  fps: number;
};

/** The writing a loose piece came from (the lab's text section: Latin breaks into letters, Arabic and Japanese stay whole). */
export type Script = "latin" | "arabic" | "cjk" | "other";
type ScriptCount = { n: number; min: number | null };

export type Readings = {
  /** Jay's horizontal speed now, px/s, over a short window. */
  speed: number;
  /** His fastest on the ground since the reset. */
  topSpeed: number;
  /** The last jump's rise from takeoff to its top, px (null: no jump yet). */
  jump: number | null;
  jumps: number;
  /** The last time in the air: from its top to the landing, px. */
  fall: number | null;
  /** How fast he came down at that landing, px/s. */
  landing: number | null;
  /** The fastest any piece has moved, px/s. */
  pieceSpeed: number;
  freed: number;
  refused: number;
  fpsLow: number | null;
  /** His lowest height on the ground (crouched), px. */
  crouchH: number | null;
  /** His fastest slide down a wall, px/s. */
  wallSlide: number;
  /** The last kick off a wall: its rise from where he left the wall, px. */
  wallKick: number | null;
  /** His longest hang from a ledge, s. */
  hang: number | null;
  /** The widest a hinged piece swung, rad. */
  swing: number;
  /** How long the last hinged piece swung, from its first move to rest, s. */
  settle: number | null;
  /** Pieces that came off their hinge. */
  unhooked: number;
  /** The most pieces freed in the half second after a landing. */
  landingFreed: number | null;
  /** The farthest any prop moved from where it was first seen, px. */
  moved: number;
  /** Loose pieces per script, and the smallest of each, in characters. */
  scripts: Record<"latin" | "arabic" | "cjk", ScriptCount>;
};

/** The window Jay's speed is read over, s. */
const WINDOW = 0.15;
/** Faster than this between two frames is a jump in place (a reset, a piece going home), not a speed: px/s. */
const TELEPORT = 8000;
/** A rise smaller than this is a step off a ledge, not a jump: px. */
const MIN_RISE = 2;
/** What breaks this soon after a landing is the landing's, s. */
const LANDING_S = 0.5;
const noScripts = (): Readings["scripts"] => ({ latin: { n: 0, min: null }, arabic: { n: 0, min: null }, cjk: { n: 0, min: null } });

export const createReadings = () => {
  let history: { t: number; x: number; y: number }[] = [];
  let air: { takeoff: number; top: number } | null = null;
  let last: Sample | null = null;
  let base: { freed: number; refused: number } | null = null;
  /** What an earlier run of this section measured (carried in the URL across a reset): kept until beaten. */
  let carried = { freed: 0, refused: 0 };
  const pieces = new Map<string, { t: number; x: number; y: number }>();
  const firstSeen = new Map<string, { x: number; y: number }>();
  const swinging = new Map<string, number>(); // a hinged piece's first move, s
  const wasHinged = new Set<string>();
  const counted = new Set<string>(); // pieces counted by script
  let kick: { takeoff: number; top: number } | null = null;
  let hangFrom: number | null = null;
  let landed: { t: number; freed: number } | null = null;
  let v: Readings;
  const blank = (): Readings => ({ speed: 0, topSpeed: 0, jump: null, jumps: 0, fall: null, landing: null, pieceSpeed: 0, freed: 0, refused: 0, fpsLow: null,
    crouchH: null, wallSlide: 0, wallKick: null, hang: null, swing: 0, settle: null, unhooked: 0, landingFreed: null, moved: 0, scripts: noScripts() });
  v = blank();

  const push = (s: Sample) => {
    base ??= { freed: s.freed, refused: s.refused };
    v.freed = Math.max(carried.freed, s.freed - base.freed);
    v.refused = Math.max(carried.refused, s.refused - base.refused);
    if (s.fps > 0) v.fpsLow = v.fpsLow === null ? s.fps : Math.min(v.fpsLow, s.fps);
    const j = s.jay;
    if (j) {
      const prev = history[history.length - 1];
      const dt = prev ? s.t - prev.t : 0;
      // A jump in place starts the window again.
      if (prev && dt > 0 && Math.hypot(j.x - prev.x, j.y - prev.y) / dt > TELEPORT) history = [];
      history.push({ t: s.t, x: j.x, y: j.y });
      while (history.length > 2 && s.t - history[1]!.t >= WINDOW) history.shift();
      const first = history[0]!;
      v.speed = s.t > first.t ? Math.abs(j.x - first.x) / (s.t - first.t) : 0;
      if (j.onGround) v.topSpeed = Math.max(v.topSpeed, v.speed);
      const wasGround = last?.jay?.onGround ?? true;
      if (wasGround && !j.onGround) air = { takeoff: last?.jay?.y ?? j.y, top: Math.min(last?.jay?.y ?? j.y, j.y) };
      else if (air && !j.onGround) air.top = Math.min(air.top, j.y);
      else if (air && j.onGround) {
        const rise = air.takeoff - air.top;
        if (rise >= MIN_RISE) { v.jump = rise; v.jumps++; }
        v.fall = j.y - air.top;
        const before = last?.jay;
        v.landing = before && last && s.t > last.t ? Math.max(0, (j.y - before.y) / (s.t - last.t)) : null;
        air = null;
      }
    }
    if (j) {
      const prev = last?.jay ?? null, dt = last ? s.t - last.t : 0;
      const contact = j.contact ?? (j.onGround ? "ground" : "air");
      const before = prev ? prev.contact ?? (prev.onGround ? "ground" : "air") : null;
      if (j.onGround && j.h !== undefined) v.crouchH = v.crouchH === null ? j.h : Math.min(v.crouchH, j.h);
      if (contact === "wall" && before === "wall" && prev && dt > 0) {
        const down = (j.y - prev.y) / dt;
        if (down < TELEPORT) v.wallSlide = Math.max(v.wallSlide, down);
      }
      // A kick off a wall: from where he left it to the top, until he touches something again.
      if (before === "wall" && contact === "air" && prev) kick = { takeoff: prev.y, top: Math.min(prev.y, j.y) };
      else if (kick && contact === "air") kick.top = Math.min(kick.top, j.y);
      else if (kick) { const rise = kick.takeoff - kick.top; if (rise >= MIN_RISE) v.wallKick = rise; kick = null; }
      // A hang: from the first step on the ledge to the last.
      if (contact === "ledge") { hangFrom ??= s.t; v.hang = Math.max(v.hang ?? 0, s.t - hangFrom); }
      else hangFrom = null;
      // A landing: what breaks in the next half second is its own.
      if (before !== null && before !== "ground" && contact === "ground") { landed = { t: s.t, freed: s.freed }; v.landingFreed ??= 0; }
      if (landed && s.t - landed.t <= LANDING_S) v.landingFreed = Math.max(v.landingFreed ?? 0, s.freed - landed.freed);
    }
    for (const p of s.props) {
      const first = firstSeen.get(p.obj);
      if (!first) firstSeen.set(p.obj, { x: p.x, y: p.y });
      else { const d = Math.hypot(p.x - first.x, p.y - first.y); if (d < TELEPORT / 60) v.moved = Math.max(v.moved, d); }
      if (p.hinged) {
        wasHinged.add(p.obj);
        if (p.angle !== undefined) v.swing = Math.max(v.swing, Math.abs(p.angle));
        if (p.sleeping === false && !swinging.has(p.obj)) swinging.set(p.obj, s.t);
        if (p.sleeping === true && swinging.has(p.obj)) { v.settle = s.t - swinging.get(p.obj)!; swinging.delete(p.obj); }
      } else if (p.hinged === false && wasHinged.has(p.obj)) { wasHinged.delete(p.obj); swinging.delete(p.obj); v.unhooked++; }
      if (p.piece && p.script && p.script !== "other" && !counted.has(p.obj)) {
        counted.add(p.obj);
        const c = v.scripts[p.script];
        c.n++;
        if (p.chars !== undefined) c.min = c.min === null ? p.chars : Math.min(c.min, p.chars);
      }
      const was = pieces.get(p.obj);
      if (was && s.t > was.t) {
        const speed = Math.hypot(p.x - was.x, p.y - was.y) / (s.t - was.t);
        if (speed < TELEPORT) v.pieceSpeed = Math.max(v.pieceSpeed, speed);
      }
      pieces.set(p.obj, { t: s.t, x: p.x, y: p.y });
    }
    last = s;
  };

  return {
    push,
    value: (): Readings => ({ ...v, scripts: { latin: { ...v.scripts.latin }, arabic: { ...v.scripts.arabic }, cjk: { ...v.scripts.cjk } } }),
    /** Goes on from what an earlier run measured (the URL, after a reset): the best and the last stay until beaten or replaced. */
    seed: (r: Partial<Readings>) => {
      const sc = r.scripts ?? noScripts();
      v = { ...blank(), ...r, speed: 0, scripts: { latin: { ...sc.latin }, arabic: { ...sc.arabic }, cjk: { ...sc.cjk } } };
      carried = { freed: v.freed, refused: v.refused };
      base = null;
    },
    /** Starts again: a new section, or Try again. */
    reset: () => {
      v = blank();
      carried = { freed: 0, refused: 0 };
      base = null;
      history = [];
      air = null;
      pieces.clear();
      firstSeen.clear(); swinging.clear(); wasHinged.clear(); counted.clear();
      kick = null; hangFrom = null; landed = null;
    },
  };
};

// In the lab's URL (`reads=`), beside `results=` and `flags=`: what each section measured, so a
// reset (a fresh document) and the report keep it. `id:top_jump_jumps_fall_landing_piece_freed_refused_fps`,
// sections joined by `;`, an empty field for nothing measured. Nothing is saved anywhere else.
const FIELDS = ["topSpeed", "jump", "jumps", "fall", "landing", "pieceSpeed", "freed", "refused", "fpsLow",
  "crouchH", "wallSlide", "wallKick", "hang", "swing", "settle", "unhooked", "landingFreed", "moved",
  "latinN", "latinMin", "arabicN", "arabicMin", "cjkN", "cjkMin"] as const;
const NULLABLE = new Set<string>(["jump", "fall", "landing", "fpsLow", "crouchH", "wallKick", "hang", "settle", "landingFreed", "latinMin", "arabicMin", "cjkMin"]);
type Flat = Record<(typeof FIELDS)[number], number | null>;
const flat = (r: Readings): Flat => {
  const out: Record<string, number | null> = {};
  for (const f of FIELDS) {
    const m = /^(latin|arabic|cjk)(N|Min)$/.exec(f);
    out[f] = m ? (m[2] === "N" ? r.scripts[m[1] as "latin"].n : r.scripts[m[1] as "latin"].min) : (r[f as keyof Readings] as number | null);
  }
  return out as Flat;
};
const unflat = (x: Flat): Readings => {
  const r: Record<string, unknown> = { speed: 0, scripts: noScripts() };
  for (const f of FIELDS) {
    const m = /^(latin|arabic|cjk)(N|Min)$/.exec(f);
    if (!m) r[f] = x[f];
    else if (m[2] === "N") (r.scripts as Readings["scripts"])[m[1] as "latin"].n = x[f] ?? 0;
    else (r.scripts as Readings["scripts"])[m[1] as "latin"].min = x[f];
  }
  return r as unknown as Readings;
};
const measured = (r: Readings) => Object.entries(flat(r)).some(([f, n]) => n !== null && (NULLABLE.has(f) || n > 0));

export const encodeReadings = (all: ReadonlyMap<string, Readings>): string =>
  [...all].filter(([, r]) => measured(r)).map(([id, r]) => `${id}:${FIELDS.map((f) => {
    const n = flat(r)[f];
    return n === null ? "" : String(Math.round(n * 1000) / 1000);
  }).join("_")}`).join(";");

const SECTION_ID = /^[a-z][a-z0-9-]*$/;
export const decodeReadings = (text: string): Map<string, Readings> => {
  const out = new Map<string, Readings>();
  for (const part of text.split(";")) {
    const [id, body] = part.split(":");
    if (!id || !SECTION_ID.test(id) || body === undefined) continue;
    const xs = body.split("_");
    if (xs.length !== FIELDS.length) continue;
    const r: Record<string, number | null> = {};
    let ok = true;
    for (const [i, f] of FIELDS.entries()) {
      const x = xs[i]!;
      if (x === "") { if (NULLABLE.has(f)) { r[f] = null; continue; } ok = false; break; }
      const n = Number(x);
      if (!Number.isFinite(n) || n < 0) { ok = false; break; }
      r[f] = n;
    }
    if (ok) out.set(id, unflat(r as Flat));
  }
  return out;
};

/**
 * What a section measured under other settings (owner, 2026-12-27): when a setting that moves Jay or
 * the world changes, what was measured so far becomes its own set, labelled with the settings it
 * was measured with (those not as shipped), and the readings start again. At most three a section.
 */
export type Earlier = { section: string; with: [string, string][]; r: Readings };
const EARLIER_MAX = 3;
export const archive = (earlier: readonly Earlier[], section: string, wth: readonly [string, string][], r: Readings): Earlier[] => {
  if (!measured(r)) return [...earlier];
  const out = [...earlier, { section, with: wth.map(([k, v]) => [k, v] as [string, string]), r: { ...r, speed: 0 } }];
  const mine = out.filter((e) => e.section === section);
  return mine.length > EARLIER_MAX ? out.filter((e) => e !== mine[0]) : out;
};
// `earlier=section|id~value!id~value|fields;…`, the fields as in `reads=`.
const SETTING = /^[A-Za-z0-9.-]+$/;
export const encodeEarlier = (earlier: readonly Earlier[]): string =>
  earlier.map((e) => `${e.section}|${e.with.map(([k, v]) => `${k}~${v}`).join("!")}|${encodeReadings(new Map([["x", e.r]])).slice(2)}`).join(";");
export const decodeEarlier = (text: string): Earlier[] => {
  const out: Earlier[] = [];
  for (const part of text.split(";")) {
    const [section, wth, fields, ...rest] = part.split("|");
    if (rest.length || section === undefined || wth === undefined || !fields || !SECTION_ID.test(section)) continue;
    const pairs = wth === "" ? [] : wth.split("!").map((p) => p.split("~"));
    if (pairs.some((p) => p.length !== 2 || !SETTING.test(p[0]!) || !SETTING.test(p[1]!))) continue;
    const r = decodeReadings(`x:${fields}`).get("x");
    if (r) out.push({ section, with: pairs as [string, string][], r });
  }
  return out;
};
