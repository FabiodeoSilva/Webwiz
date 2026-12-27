// The lab's readings (owner, 2026-12-27: "everything that can show will show", and the report writes
// itself): what the instruments measure while the owner runs an experiment, from what the game
// already reports. Pure: the lab passes in a sample each frame, with its own time; nothing here
// reads a clock. Everything is in document px and px/s; the lab shows it in metres.

/** One frame of what the game reports: Jay's box, the loose props, and the running counts. */
export type Sample = {
  /** Seconds, from the lab's own clock. */
  t: number;
  jay: { x: number; y: number; onGround: boolean } | null;
  props: { obj: string; x: number; y: number }[];
  /** The game's running totals: pieces freed, grabs or breaks refused. */
  freed: number;
  refused: number;
  fps: number;
};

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
};

/** The window Jay's speed is read over, s. */
const WINDOW = 0.15;
/** Faster than this between two frames is a jump in place (a reset, a piece going home), not a speed: px/s. */
const TELEPORT = 8000;
/** A rise smaller than this is a step off a ledge, not a jump: px. */
const MIN_RISE = 2;

export const createReadings = () => {
  let history: { t: number; x: number; y: number }[] = [];
  let air: { takeoff: number; top: number } | null = null;
  let last: Sample | null = null;
  let base: { freed: number; refused: number } | null = null;
  /** What an earlier run of this section measured (carried in the URL across a reset): kept until beaten. */
  let carried = { freed: 0, refused: 0 };
  const pieces = new Map<string, { t: number; x: number; y: number }>();
  let v: Readings;
  const blank = (): Readings => ({ speed: 0, topSpeed: 0, jump: null, jumps: 0, fall: null, landing: null, pieceSpeed: 0, freed: 0, refused: 0, fpsLow: null });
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
    for (const p of s.props) {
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
    value: (): Readings => ({ ...v }),
    /** Goes on from what an earlier run measured (the URL, after a reset): the best and the last stay until beaten or replaced. */
    seed: (r: Readings) => {
      v = { ...r, speed: 0 };
      carried = { freed: r.freed, refused: r.refused };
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
    },
  };
};

// In the lab's URL (`reads=`), beside `results=` and `flags=`: what each section measured, so a
// reset (a fresh document) and the report keep it. `id:top_jump_jumps_fall_landing_piece_freed_refused_fps`,
// sections joined by `;`, an empty field for nothing measured. Nothing is saved anywhere else.
const FIELDS = ["topSpeed", "jump", "jumps", "fall", "landing", "pieceSpeed", "freed", "refused", "fpsLow"] as const;
const NULLABLE = new Set<string>(["jump", "fall", "landing", "fpsLow"]);
const measured = (r: Readings) => r.topSpeed > 0 || r.jump !== null || r.fall !== null || r.landing !== null || r.pieceSpeed > 0 || r.freed > 0 || r.refused > 0 || r.fpsLow !== null;

export const encodeReadings = (all: ReadonlyMap<string, Readings>): string =>
  [...all].filter(([, r]) => measured(r)).map(([id, r]) => `${id}:${FIELDS.map((f) => {
    const n = r[f];
    return n === null ? "" : String(Math.round(n * 10) / 10);
  }).join("_")}`).join(";");

const SECTION_ID = /^[a-z][a-z0-9-]*$/;
export const decodeReadings = (text: string): Map<string, Readings> => {
  const out = new Map<string, Readings>();
  for (const part of text.split(";")) {
    const [id, body] = part.split(":");
    if (!id || !SECTION_ID.test(id) || body === undefined) continue;
    const xs = body.split("_");
    if (xs.length !== FIELDS.length) continue;
    const r: Record<string, number | null> = { speed: 0 };
    let ok = true;
    for (const [i, f] of FIELDS.entries()) {
      const x = xs[i]!;
      if (x === "") { if (NULLABLE.has(f)) { r[f] = null; continue; } ok = false; break; }
      const n = Number(x);
      if (!Number.isFinite(n) || n < 0) { ok = false; break; }
      r[f] = n;
    }
    if (ok) out.set(id, r as unknown as Readings);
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
