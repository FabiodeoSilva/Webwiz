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
  const pieces = new Map<string, { t: number; x: number; y: number }>();
  let v: Readings;
  const blank = (): Readings => ({ speed: 0, topSpeed: 0, jump: null, jumps: 0, fall: null, landing: null, pieceSpeed: 0, freed: 0, refused: 0, fpsLow: null });
  v = blank();

  const push = (s: Sample) => {
    base ??= { freed: s.freed, refused: s.refused };
    v.freed = s.freed - base.freed;
    v.refused = s.refused - base.refused;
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
    /** Starts again: a new section, or Try again. */
    reset: () => {
      v = blank();
      base = null;
      history = [];
      air = null;
      pieces.clear();
    },
  };
};
