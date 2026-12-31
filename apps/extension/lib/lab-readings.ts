// The lab's readings (owner, 2026-12-27: "everything that can show will show", and the report writes
// itself): what the instruments measure while the owner runs an experiment, from what the game
// already reports. Pure: the lab passes in a sample each frame, with its own time; nothing here
// reads a clock. Everything is in document px and px/s; the lab shows it in metres.

/** One frame of what the game reports: Jay's box, the loose props, and the running counts. */
export type Sample = {
  /** Seconds, from the lab's own clock. */
  t: number;
  /** Jay: his box's top-left, its size, and what he touches (the game's contact). */
  jay: { x: number; y: number; onGround: boolean; w?: number; h?: number; contact?: "ground" | "wall" | "ledge" | "air";
    /** His speed, px/s, and whether he pushes something this step (the game's own step). */
    vx?: number; pushing?: boolean } | null;
  /** The loose props; the lab passes what the game says of each (a hinge, its angle, asleep, a piece's script and size). */
  props: SampleProp[];
  /** The game's running totals: pieces freed, grabs or breaks refused. */
  freed: number;
  refused: number;
  fps: number;
  /** Something strains under his pull now (a lift too heavy for him). */
  straining?: boolean;
  /** Live (attached) words now, against the game's cap. */
  live?: number;
  /** The game's own cost of this frame, ms. */
  frameMs?: number;
  /** The game's bodies now (dormant matter has none). */
  bodies?: number;
  /** The solver now (physics preview): bodies awake and asleep, contacts, touching contacts and joints. */
  census?: Census | null;
};
/** The solver at one frame, and the time per frame around it, ms: in the solver's steps, in all the game's work (solver included), in the lab's own instruments, and from one frame to the next. */
export type Census = { awake: number; asleep: number; contacts: number; touching: number; joints: number; solver?: number; game?: number; lab?: number; interval?: number;
  /** The loose bodies in the frame (the props ride on its last step only). */
  bodies?: number };
/** The lab's profile of a frame: ms per frame in the solver, the game, the lab, and in all. */
export type FrameProfile = { solver: number; game: number; lab: number; interval: number };
/**
 * A frame's census, carried on each of its steps ("readings part 4", architect 12-30): the solver's
 * counts with the frame's profile and its loose bodies. A frame before the solver exists reads as
 * no step (zero counts), not as missing; the profile is absent only before the lab's first window.
 */
export const frameCensus = (solver: { awake: number; asleep: number; contacts: number; touching: number; joints: number; solverMs?: number } | null, profile: FrameProfile | null, bodies: number): Census => {
  const { awake, asleep, contacts, touching, joints } = solver ?? { awake: 0, asleep: 0, contacts: 0, touching: 0, joints: 0 };
  return { awake, asleep, contacts, touching, joints, bodies, ...(profile ?? {}) };
};
/**
 * One loose prop: where it is, and what the game says of it. `from`: the specimen it came from
 * (the lab works it out from where it was first seen, or passes it); `swing`: how far it has turned
 * on its hinge from where it first hung, rad; `mass`, kg; `struck`, the blow of the strike that freed
 * it, kg·px/s (physics preview).
 */
export type SampleProp = { obj: string; x: number; y: number; angle?: number; sleeping?: boolean; dormant?: boolean; hinged?: boolean; swing?: number | null;
  /** Its hinge's pivot, document px (physics preview: the lab's hinge instrument). */
  pivot?: { x: number; y: number } | null;
  piece?: boolean; script?: Script; chars?: number; carried?: boolean; from?: string; mass?: number | null; struck?: number | null;
  /** Where the lab first saw it, in any room, document px (its own room is the one that holds this). */
  ox?: number;
  /** Its body's speed, px/s, as the game reports it (absent: the lab reads it from where it moved). */
  speed?: number;
  /** Leaving his hand thrown (the game's `throwing` phase): a throw, not a put-down (Heavy E). */
  thrown?: boolean };
/** A specimen's place, document px: what a prop first seen inside it came from. */
export type Box = { x: number; y: number; w: number; h: number };
/** What a section is built of (the lab passes it): its specimens' boxes by name, and its words per script before anything breaks. */
export type Section = { boxes?: Readonly<Record<string, Box>>; words?: { arabic: number; cjk: number };
  /** Its stretch of the walk, document px (owner, 2026-12-29: every reading resets per room): a prop
   *  the lab first saw outside it, such as a letter still flying from the room before, reads nothing here. */
  span?: { left: number; right: number } };
/** What one specimen did (owner, 2026-12-29: "each check must read its own target, not room-wide totals"). */
export type Target = {
  /** The farthest anything of it moved from where it was first seen, px; its fastest, px/s; how many bodies came off it. */
  moved: number; speed: number; pieces: number;
  /** He touched it. */
  touched: boolean;
  /** Where its first loose piece was, and his boot then, as shares of its width from its left edge (0–1). */
  split: { at: number; boot: number } | null;
  /** The most page pieces freed within THROW_S of a throw of it (Heavy E); null: never thrown. */
  hitFreed: number | null;
};

/** The writing a loose piece came from (the lab's text section: Latin breaks into letters, Arabic and Japanese stay whole). */
export type Script = "latin" | "arabic" | "cjk" | "other";
type ScriptCount = { n: number; min: number | null };

export type Readings = {
  /** Jay's horizontal speed now, px/s, over a short window. */
  speed: number;
  /** His fastest on the ground since the reset. */
  topSpeed: number;
  /**
   * The last push that lasted past its settling (PUSH_SETTLE_S): his mean speed through it, px/s,
   * and the largest change in his speed from one step to the next, px/s (ADR-029 decision 6,
   * amended: a steady push changes by nothing; the stutter changed by about 110). Null: none yet.
   */
  pushSpeed: number | null;
  pushJitter: number | null;
  /** The last single jump's rise from takeoff to its top, px (null: none yet). An air jump is its own reading. */
  jump: number | null;
  jumps: number;
  /** The last air jump fired at the top of the arc: its rise in all, from the takeoff, px. */
  airJump: number | null;
  /** Air jumps fired away from the top (not read: the settings' rise assumes the top). */
  airEarly: number;
  /** The last time in the air: from its top to the landing, px. */
  fall: number | null;
  /** How fast he came down at that landing, px/s. */
  landing: number | null;
  /** The fastest any piece has moved, px/s; that piece's mass, kg, and the blow that freed it, kg·px/s (physics preview). */
  pieceSpeed: number;
  pieceMass: number | null;
  pieceStruck: number | null;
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
  /** The widest a hinged piece turned from where it first hung, rad. */
  swing: number;
  /** How long the last hinged piece swung, from its first move to rest, s. */
  settle: number | null;
  /** Pieces that came off their hinge. */
  unhooked: number;
  /** ADR-030 (amended 2026-12-29): the game's bodies just before and just after the last hanging word went dormant. */
  hangBodiesBefore: number | null;
  hangBodiesAfter: number | null;
  /** When it woke, still hanging: how far its pivot moved, px, and how far it turned, rad, from where it went dormant. */
  hangPivot: number | null;
  hangAngle: number | null;
  /** The most pieces freed in the half second after a landing. */
  landingFreed: number | null;
  /** The farthest any prop moved from where it was first seen, px. */
  moved: number;
  /** Times something strained under his pull. */
  strained: number;
  /** The most pieces freed by a dropped prop's landing (from the step before it landed to half a second after); null: no drop landed yet. */
  dropFreed: number | null;
  /** Pieces that went dormant, and how long after coming loose, s (mean, longest). */
  dormantN: number;
  dormantMean: number | null;
  dormantMax: number | null;
  /** The most loose bodies at once, the most of them asleep or dormant, the most live words, the worst frame (ms). */
  peakBodies: number;
  peakAsleep: number;
  peakLive: number;
  frameMs: number;
  /** The solver at the lowest frame rate (physics preview). */
  worst: (Census & { bodies: number }) | null;
  /** Each specimen's own reading, by name. */
  targets: Record<string, Target>;
  /** Its words per script before anything broke (from the section). */
  words: { arabic: number; cjk: number } | null;
  /** Loose pieces per script, and the smallest of each, in characters. */
  scripts: Record<"latin" | "arabic" | "cjk", ScriptCount>;
  /** The last five of each event (owner, 2026-12-27): one lucky jump doesn't hide four short ones. */
  tries: Tries;
  /** The last jump, every 0.1 s: his height above where he left the ground, px (a small trace of it). */
  jumpTrace: number[];
  /** Heavy E (ADR-029 point 10): his top ground speed while carrying (a whole speed window of it), px/s;
   *  the rise of his last jump taken carrying, px; the most mass he carried, kg (null: nothing weighed). */
  carrySpeed: number;
  carryJump: number | null;
  carryKg: number | null;
};
export const TRY_KINDS = ["jump", "airJump", "wallKick", "hang", "fall", "drop"] as const;
export type Tries = Record<(typeof TRY_KINDS)[number], number[]>;
const TRIES_KEPT = 5;
const noTries = (): Tries => ({ jump: [], airJump: [], wallKick: [], hang: [], fall: [], drop: [] });
const cloneTries = (t: Partial<Tries>): Tries => ({ ...noTries(), ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, [...(v ?? [])]])) });
const cloneTargets = (t: Readonly<Record<string, Target>>): Record<string, Target> =>
  Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { ...v, split: v.split ? { ...v.split } : null }]));
const noTarget = (): Target => ({ moved: 0, speed: 0, pieces: 0, touched: false, split: null, hitFreed: null });

/** The window Jay's speed is read over, s. */
const WINDOW = 0.15;
/** Faster than this between two frames is a jump in place (a reset, a piece going home), not a speed: px/s. */
const TELEPORT = 8000;
/** A rise smaller than this is a step off a ledge, not a jump: px. */
const MIN_RISE = 2;
/** What breaks this soon after a landing is the landing's, s. */
const LANDING_S = 0.5;
/** An upward kick in his speed this large in one step, px/s, is a jump in the air (gravity only ever slows his rise). */
const AIR_JUMP_DV = 100;
/** The takeoff's first steps in the air are the jump itself, never an air jump. */
const TAKEOFF_STEPS = 3;
/** An air jump fired while he still rises or falls faster than this, px/s, isn't at the top of the arc (~3 steps of gravity either side). */
export const TOP_VY = 120;
/** A drop that hasn't landed this long after it left his hand is forgotten, s. */
const DROP_S = 3;
/** Pieces freed this long after a throw are the throw's (Heavy E), s. */
const THROW_S = 2;
/** Falling faster than this is falling; slower than LANDED, after that, is landed: px/s. */
const FALLING = 30, LANDED = 5;
/** He touches a specimen within this many px of its box. */
const TOUCH_PX = 2;
/** The jump trace: a point every 0.1 s, at most 40 of them (4 s in the air). */
const TRACE_S = 0.1, TRACE_MAX = 40;
const noScripts = (): Readings["scripts"] => ({ latin: { n: 0, min: null }, arabic: { n: 0, min: null }, cjk: { n: 0, min: null } });

export const createReadings = (section: Section = {}) => {
  const boxes = Object.entries(section.boxes ?? {});
  let history: { t: number; x: number; y: number }[] = [];
  type Fired = { at: number; vy: number };
  let air: { takeoff: number; top: number; trace: number[]; traced: number; y: number; vy: number; steps: number; fired: Fired | null; carried: boolean } | null = null;
  let last: Sample | null = null;
  let base: { freed: number; refused: number } | null = null;
  /** What an earlier run of this section measured (carried in the URL across a reset): kept until beaten. */
  let carried = { freed: 0, refused: 0 };
  const pieces = new Map<string, { t: number; x: number; y: number }>();
  const firstSeen = new Map<string, { x: number; y: number }>();
  const fromOf = new Map<string, string | null>(); // the specimen each prop came from
  const wentHome = new Set<string>(); // jumped in place: no longer a distance
  const foreign = new Set<string>(); // came from another room: not this room's reading
  const swinging = new Map<string, number>(); // a hinged piece's first move, s
  const wasHinged = new Set<string>();
  /** A hanging word gone dormant: where its pivot was and its angle then. */
  const hungDormant = new Map<string, { pivot: { x: number; y: number } | null; angle: number | null }>();
  let lastBodies: number | null = null;
  const counted = new Set<string>(); // pieces counted by script
  const looseSince = new Map<string, number>(); // a loose piece's first sighting, s (until it goes dormant)
  const held = new Set<string>(); // carried in the last sample
  /** Throws in the air: when each left his hand, and the pieces freed by then (Heavy E). */
  const throws = new Map<string, { t: number; before: number }>();
  /** Since when he has carried something (null: his hands are empty). */
  let carrySince: number | null = null;
  let drop: { obj: string; t: number; y: number; yt: number; falling: boolean; before: number; landed: { t: number; freed: number } | null } | null = null;
  let dormantSum = 0;
  let wasStraining = false;
  let seenCensus: (Census & { bodies: number }) | null = null;
  let kick: { takeoff: number; top: number } | null = null;
  let hangFrom: number | null = null, hangLast = 0;
  let landed: { t: number; freed: number } | null = null;
  let shove: { since: number; sum: number; n: number; jitter: number; vx: number | null } | null = null;
  let v: Readings;
  const blank = (): Readings => ({ speed: 0, topSpeed: 0, pushSpeed: null, pushJitter: null, jump: null, jumps: 0, airJump: null, airEarly: 0, fall: null, landing: null, pieceSpeed: 0, pieceMass: null, pieceStruck: null,
    freed: 0, refused: 0, fpsLow: null, crouchH: null, wallSlide: 0, wallKick: null, hang: null, swing: 0, settle: null, unhooked: 0, hangBodiesBefore: null, hangBodiesAfter: null, hangPivot: null, hangAngle: null, landingFreed: null, moved: 0,
    strained: 0, dropFreed: null, dormantN: 0, dormantMean: null, dormantMax: null, peakBodies: 0, peakAsleep: 0, peakLive: 0, frameMs: 0, worst: null,
    targets: {}, words: section.words ? { ...section.words } : null, scripts: noScripts(), tries: noTries(), jumpTrace: [],
    carrySpeed: 0, carryJump: null, carryKg: null });
  const tried = (kind: keyof Tries, n: number) => { const list = v.tries[kind]; list.push(n); if (list.length > TRIES_KEPT) list.shift(); };
  const target = (name: string): Target => (v.targets[name] ??= noTarget());
  /** The specimen a point is in: the smallest box that holds it. */
  const specimenAt = (x: number, y: number): string | null => {
    let best: [string, number] | null = null;
    for (const [name, b] of boxes) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && (!best || b.w * b.h < best[1])) best = [name, b.w * b.h];
    return best?.[0] ?? null;
  };
  v = blank();

  const endDrop = () => {
    if (drop?.landed) { const n = Math.max(0, (last?.freed ?? drop.landed.freed) - drop.landed.freed); v.dropFreed = Math.max(v.dropFreed ?? 0, n); tried("drop", n); }
    drop = null;
  };

  const push = (s: Sample) => {
    base ??= { freed: s.freed, refused: s.refused };
    v.freed = Math.max(carried.freed, s.freed - base.freed);
    v.refused = Math.max(carried.refused, s.refused - base.refused);
    // The solver comes with the frame's last step only: the lowest frame rate takes the latest seen.
    if (s.census) seenCensus = { ...s.census, bodies: s.census.bodies ?? s.props.length };
    if (s.fps > 0 && (v.fpsLow === null || s.fps < v.fpsLow)) {
      v.fpsLow = s.fps;
      v.worst = seenCensus ? { ...seenCensus } : null;
    } else if (v.worst === null && v.fpsLow !== null && s.census) {
      // The lowest frame rate came before the solver had reported (a room's first frames, as it
      // loads): the solver's first report stands for it, rather than none.
      v.worst = { ...seenCensus! };
    }
    if (s.live !== undefined) v.peakLive = Math.max(v.peakLive, s.live);
    if (s.frameMs !== undefined) v.frameMs = Math.max(v.frameMs, s.frameMs);
    if (s.straining && !wasStraining) v.strained++;
    wasStraining = s.straining === true;
    const j = s.jay;
    const dtJ = last ? s.t - last.t : 0;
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
      // A push: from PUSH_SETTLE_S after it starts (the first touch's one-step lag) to its end.
      if (j.pushing && j.vx !== undefined) {
        shove ??= { since: s.t, sum: 0, n: 0, jitter: 0, vx: null };
        if (s.t - shove.since >= PUSH_SETTLE_S) {
          if (shove.vx !== null) shove.jitter = Math.max(shove.jitter, Math.abs(j.vx - shove.vx));
          shove.sum += Math.abs(j.vx); shove.n++; shove.vx = j.vx;
          if (shove.n >= PUSH_MIN_STEPS) { v.pushSpeed = shove.sum / shove.n; v.pushJitter = shove.jitter; }
        }
      } else shove = null;
      carrySince = held.size > 0 ? (carrySince ?? s.t) : null;
      if (j.onGround && carrySince !== null && s.t - carrySince >= WINDOW) v.carrySpeed = Math.max(v.carrySpeed, v.speed);
      const wasGround = last?.jay?.onGround ?? true;
      if (wasGround && !j.onGround) {
        const from = last?.jay?.y ?? j.y;
        const vy = dtJ > 0 ? (from - j.y) / dtJ : 0;
        air = { takeoff: from, top: Math.min(from, j.y), trace: [0, from - j.y], traced: s.t, y: j.y, vy, steps: 0, fired: null, carried: held.size > 0 };
      } else if (air && !j.onGround) {
        // His upward speed this step; a sudden kick up in it is a jump in the air (owner, 2026-12-29:
        // each jump read on its own). Not in the takeoff's first steps: that is the jump itself.
        const vy = dtJ > 0 ? (air.y - j.y) / dtJ : air.vy;
        if (dtJ > 0 && !air.fired && air.steps >= TAKEOFF_STEPS && vy - air.vy > AIR_JUMP_DV) air.fired = { at: air.y, vy: air.vy };
        air.steps++;
        air.top = Math.min(air.top, j.y);
        air.y = j.y; air.vy = vy;
        if (s.t - air.traced >= TRACE_S - 1e-9 && air.trace.length < TRACE_MAX) { air.trace.push(air.takeoff - j.y); air.traced = s.t; }
      }
      else if (air && j.onGround) {
        const rise = air.takeoff - air.top;
        if (rise >= MIN_RISE) {
          v.jumps++;
          v.jumpTrace = [...air.trace, air.takeoff - j.y];
          if (!air.fired && air.carried) v.carryJump = rise; // carrying: its own reading (Heavy E)
          else if (!air.fired) { v.jump = rise; tried("jump", rise); }
          // The settings' rise in all assumes the air jump fires at the top: only those are read.
          else if (Math.abs(air.fired.vy) <= TOP_VY) { v.airJump = rise; tried("airJump", rise); }
          else v.airEarly++;
        }
        v.fall = j.y - air.top;
        tried("fall", v.fall);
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
      else if (kick) { const rise = kick.takeoff - kick.top; if (rise >= MIN_RISE) { v.wallKick = rise; tried("wallKick", rise); } kick = null; }
      // A hang: from the first step on the ledge to the last.
      if (contact === "ledge") { hangFrom ??= s.t; hangLast = s.t; v.hang = Math.max(v.hang ?? 0, s.t - hangFrom); }
      else if (hangFrom !== null) { tried("hang", hangLast - hangFrom); hangFrom = null; }
      // A landing: what breaks in the next half second is its own.
      if (before !== null && before !== "ground" && contact === "ground") { landed = { t: s.t, freed: s.freed }; v.landingFreed ??= 0; }
      if (landed && s.t - landed.t <= LANDING_S) v.landingFreed = Math.max(v.landingFreed ?? 0, s.freed - landed.freed);
      // What he touches, by specimen.
      const w = j.w ?? 0, h = j.h ?? 0;
      for (const [name, b] of boxes) if (j.x + w >= b.x - TOUCH_PX && j.x <= b.x + b.w + TOUCH_PX && j.y + h >= b.y - TOUCH_PX && j.y <= b.y + b.h + TOUCH_PX) target(name).touched = true;
    }
    // A dropped prop's landing (06, owner 2026-12-29: "only pieces freed by the landing"): from the
    // step before it stopped falling to half a second after.
    if (drop) {
      if (drop.landed && s.t - drop.landed.t > LANDING_S) endDrop();
      else if (!drop.landed && s.t - drop.t > DROP_S) drop = null;
    }
    if (s.props.length) {
      let asleep = 0;
      for (const p of s.props) if (p.sleeping || p.dormant) asleep++;
      v.peakBodies = Math.max(v.peakBodies, s.props.length);
      v.peakAsleep = Math.max(v.peakAsleep, asleep);
    }
    for (const p of s.props) {
      if (foreign.has(p.obj)) continue;
      if (!fromOf.has(p.obj)) {
        const ox = p.ox ?? p.x, span = section.span;
        // In his hand, it is his wherever it came from (a drop reads where he lets go).
        if (span && !p.carried && (ox < span.left || ox >= span.right)) { foreign.add(p.obj); continue; }
        fromOf.set(p.obj, p.from ?? specimenAt(p.x, p.y));
      }
      const from = fromOf.get(p.obj) ?? null;
      const first = firstSeen.get(p.obj);
      const was = pieces.get(p.obj);
      const stepSpeed = was && s.t > was.t ? Math.hypot(p.x - was.x, p.y - was.y) / (s.t - was.t) : 0;
      if (stepSpeed >= TELEPORT) wentHome.add(p.obj);
      if (!first) {
        firstSeen.set(p.obj, { x: p.x, y: p.y });
        if (from) {
          const tg = target(from);
          tg.pieces++;
          const b = section.boxes?.[from];
          if (p.piece && !tg.split && b && b.w > 0 && j) tg.split = { at: (p.x - b.x) / b.w, boot: (j.x + (j.w ?? 0) / 2 - b.x) / b.w };
        }
        if (p.piece && !p.hinged && !p.dormant) looseSince.set(p.obj, s.t);
      } else if (!wentHome.has(p.obj)) {
        const d = Math.hypot(p.x - first.x, p.y - first.y);
        v.moved = Math.max(v.moved, d);
        if (from) target(from).moved = Math.max(target(from).moved, d);
      }
      if (p.hinged) {
        wasHinged.add(p.obj);
        const turned = p.swing ?? p.angle;
        if (turned !== undefined && turned !== null) v.swing = Math.max(v.swing, Math.abs(turned));
        if (p.sleeping === false && !swinging.has(p.obj)) swinging.set(p.obj, s.t);
        if (p.sleeping === true && swinging.has(p.obj)) { v.settle = s.t - swinging.get(p.obj)!; swinging.delete(p.obj); }
      } else if (p.hinged === false && wasHinged.has(p.obj)) { wasHinged.delete(p.obj); swinging.delete(p.obj); v.unhooked++; }
      // Left alone, a hanging word goes dormant (its body goes), and wakes still hanging where it was.
      if (p.hinged && p.dormant && !hungDormant.has(p.obj)) {
        hungDormant.set(p.obj, { pivot: p.pivot ? { ...p.pivot } : null, angle: p.angle ?? null });
        v.hangBodiesBefore = lastBodies;
        v.hangBodiesAfter = s.bodies ?? null;
      } else if (p.hinged && p.dormant === false && hungDormant.has(p.obj)) {
        const was = hungDormant.get(p.obj)!;
        hungDormant.delete(p.obj);
        v.hangPivot = was.pivot && p.pivot ? Math.hypot(p.pivot.x - was.pivot.x, p.pivot.y - was.pivot.y) : null;
        v.hangAngle = was.angle !== null && p.angle !== undefined ? Math.abs(p.angle - was.angle) : null;
      } else if (p.hinged === false) hungDormant.delete(p.obj);
      if (p.piece && p.script && p.script !== "other" && !counted.has(p.obj)) {
        counted.add(p.obj);
        const c = v.scripts[p.script];
        c.n++;
        if (p.chars !== undefined) c.min = c.min === null ? p.chars : Math.min(c.min, p.chars);
      }
      if (p.dormant && looseSince.has(p.obj)) {
        const after = s.t - looseSince.get(p.obj)!;
        looseSince.delete(p.obj);
        v.dormantN++; dormantSum += after;
        v.dormantMean = dormantSum / v.dormantN;
        v.dormantMax = Math.max(v.dormantMax ?? 0, after);
      }
      // Its speed is the body's own when the game gives it (P2 exit 2): a word that sheds a letter
      // has its centre moved to what's left of it, which its position alone would read as speed.
      const speed = p.speed ?? (was && stepSpeed < TELEPORT ? stepSpeed : 0);
      if (speed > 0) {
        if (speed > v.pieceSpeed) { v.pieceSpeed = speed; v.pieceMass = p.mass ?? null; v.pieceStruck = p.struck ?? null; }
        if (from) target(from).speed = Math.max(target(from).speed, speed);
      }
      if (p.carried && p.mass !== undefined && p.mass !== null) v.carryKg = Math.max(v.carryKg ?? 0, p.mass);
      // Out of his hand thrown: the pieces freed in the next THROW_S are its (Heavy E).
      if (held.has(p.obj) && !p.carried && p.thrown) {
        throws.set(p.obj, { t: s.t, before: s.freed });
        if (from) target(from).hitFreed ??= 0;
      }
      // Out of his hand, not thrown: a drop, followed to its landing.
      else if (held.has(p.obj) && !p.carried) { endDrop(); drop = { obj: p.obj, t: s.t, y: p.y, yt: s.t, falling: false, before: s.freed, landed: null }; }
      if (drop && drop.obj === p.obj && !drop.landed && s.t > drop.yt) {
        const vy = (p.y - drop.y) / (s.t - drop.yt);
        if (vy > FALLING) drop.falling = true;
        else if (drop.falling && vy <= LANDED) drop.landed = { t: s.t, freed: drop.before };
        drop.y = p.y; drop.yt = s.t; drop.before = s.freed;
      }
      pieces.set(p.obj, { t: s.t, x: p.x, y: p.y });
    }
    for (const [obj, th] of throws) {
      const from = fromOf.get(obj);
      if (from) { const tg = target(from); tg.hitFreed = Math.max(tg.hitFreed ?? 0, s.freed - th.before); }
      if (s.t - th.t > THROW_S) throws.delete(obj);
    }
    if (s.props.length) { held.clear(); for (const p of s.props) if (p.carried) held.add(p.obj); }
    if (s.bodies !== undefined) lastBodies = s.bodies;
    last = s;
  };

  return {
    push,
    value: (): Readings => ({ ...v, worst: v.worst ? { ...v.worst } : null, targets: cloneTargets(v.targets), words: v.words ? { ...v.words } : null, tries: cloneTries(v.tries), jumpTrace: [...v.jumpTrace],
      scripts: { latin: { ...v.scripts.latin }, arabic: { ...v.scripts.arabic }, cjk: { ...v.scripts.cjk } } }),
    /** Goes on from what an earlier run measured (the URL, after a reset): the best and the last stay until beaten or replaced. */
    seed: (r: Partial<Readings>) => {
      const sc = r.scripts ?? noScripts();
      v = { ...blank(), ...r, speed: 0, words: section.words ? { ...section.words } : null, worst: r.worst ? { ...r.worst } : null, targets: cloneTargets(r.targets ?? {}),
        tries: cloneTries(r.tries ?? noTries()), jumpTrace: [...(r.jumpTrace ?? [])], scripts: { latin: { ...sc.latin }, arabic: { ...sc.arabic }, cjk: { ...sc.cjk } } };
      dormantSum = (v.dormantMean ?? 0) * v.dormantN;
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
      firstSeen.clear(); fromOf.clear(); foreign.clear(); wentHome.clear(); swinging.clear(); wasHinged.clear(); hungDormant.clear(); counted.clear(); looseSince.clear(); held.clear();
      throws.clear(); carrySince = null;
      kick = null; hangFrom = null; landed = null; drop = null; dormantSum = 0; wasStraining = false; seenCensus = null; lastBodies = null;
    },
  };
};

// In the lab's URL (`reads=`), beside `results=` and `flags=`: what each section measured, so a
// reset (a fresh document) and the report keep it. `id:top_jump_jumps_fall_landing_piece_freed_refused_fps`,
// sections joined by `;`, an empty field for nothing measured. Nothing is saved anywhere else.
/** A push's first touch sends the body off at his walking speed (ADR-029 decision 3's lag): read from this long after, s. */
const PUSH_SETTLE_S = 0.5;
/** A push reads once it has lasted this many steps past its settling. */
const PUSH_MIN_STEPS = 30;
const FIELDS = ["topSpeed", "jump", "jumps", "fall", "landing", "pieceSpeed", "freed", "refused", "fpsLow",
  "crouchH", "wallSlide", "wallKick", "hang", "swing", "settle", "unhooked", "landingFreed", "moved",
  "latinN", "latinMin", "arabicN", "arabicMin", "cjkN", "cjkMin",
  // Readings part 4 (owner, 2026-12-29): an older URL without these still reads, with them unmeasured.
  "airJump", "airEarly", "pieceMass", "pieceStruck", "strained", "dropFreed", "dormantN", "dormantMean", "dormantMax",
  "peakBodies", "peakAsleep", "peakLive", "frameMs", "worstBodies", "worstAwake", "worstAsleep", "worstContacts", "worstTouching", "worstJoints",
  // The frame-rate profile (P2 exit 3): where the worst frame's time went.
  "worstSolver", "worstGame", "worstLab", "worstInterval",
  // Push readings (ADR-029 decision 6, amended).
  "pushSpeed", "pushJitter",
  // Heavy E (ADR-029 point 10): an older URL without these still reads, with them unmeasured.
  "carrySpeed", "carryJump", "carryKg",
  // Hanging words going dormant (ADR-030, amended 2026-12-29).
  "hangBodiesBefore", "hangBodiesAfter", "hangPivot", "hangAngle"] as const;
const NULLABLE = new Set<string>(["jump", "fall", "landing", "fpsLow", "crouchH", "wallKick", "hang", "settle", "landingFreed", "latinMin", "arabicMin", "cjkMin",
  "airJump", "pieceMass", "pieceStruck", "dropFreed", "dormantMean", "dormantMax", "worstBodies", "worstAwake", "worstAsleep", "worstContacts", "worstTouching", "worstJoints",
  "worstSolver", "worstGame", "worstLab", "worstInterval", "pushSpeed", "pushJitter", "carryJump", "carryKg", "hangBodiesBefore", "hangBodiesAfter", "hangPivot", "hangAngle"]);
/** The fields an older URL had (part 3). */
const FIELDS_V3 = 24;
/** The fields a part-4 URL had (before the push readings and Heavy E). */
const FIELDS_V4 = 47;
/** The fields a URL with the push readings had (before Heavy E). */
const FIELDS_V5 = 49;
/** The fields a URL with Heavy E had (before the hanging readings). */
const FIELDS_V6 = 52;
type Flat = Record<(typeof FIELDS)[number], number | null>;
const WORST = /^worst(Bodies|Awake|Asleep|Contacts|Touching|Joints|Solver|Game|Lab|Interval)$/;
const worstKey = (m: string) => (m[0]!.toLowerCase() + m.slice(1)) as keyof NonNullable<Readings["worst"]>;
const flat = (r: Readings): Flat => {
  const out: Record<string, number | null> = {};
  for (const f of FIELDS) {
    const m = /^(latin|arabic|cjk)(N|Min)$/.exec(f), w = WORST.exec(f);
    out[f] = m ? (m[2] === "N" ? r.scripts[m[1] as "latin"].n : r.scripts[m[1] as "latin"].min)
      : w ? (r.worst ? (r.worst[worstKey(w[1]!)] ?? null) : null)
      : (r[f as keyof Readings] as number | null);
  }
  return out as Flat;
};
const unflat = (x: Flat): Readings => {
  const r: Record<string, unknown> = { ...createReadings().value() };
  const worst: Record<string, number> = {};
  for (const f of FIELDS) {
    const m = /^(latin|arabic|cjk)(N|Min)$/.exec(f), w = WORST.exec(f);
    if (w) { if (x[f] !== null) worst[worstKey(w[1]!)] = x[f]!; }
    else if (!m) r[f] = x[f];
    else if (m[2] === "N") (r.scripts as Readings["scripts"])[m[1] as "latin"].n = x[f] ?? 0;
    else (r.scripts as Readings["scripts"])[m[1] as "latin"].min = x[f];
  }
  r.worst = ["bodies", "awake", "asleep", "contacts", "touching", "joints"].every((k) => k in worst) ? worst : null;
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
    if (xs.length !== FIELDS.length && xs.length !== FIELDS_V6 && xs.length !== FIELDS_V5 && xs.length !== FIELDS_V4 && xs.length !== FIELDS_V3) continue;
    const r: Record<string, number | null> = {};
    let ok = true;
    for (const [i, f] of FIELDS.entries()) {
      // Past an older URL's fields: unmeasured (a count, 0).
      if (i >= xs.length) { r[f] = NULLABLE.has(f) ? null : 0; continue; }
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
  const out = [...earlier, { section, with: wth.map(([k, v]) => [k, v] as [string, string]), r: { ...r, speed: 0, tries: noTries(), jumpTrace: [], targets: {} } }];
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

// `tries=section.kind:v~v~v;…`: the last five of each event, px or s.
// The jump trace rides as `section.trace:…`, rounded to whole px (it can dip below the takeoff: a step down).
export type Kept = Tries & { trace: number[] };
const round = (n: number) => Math.round(n * 1000) / 1000;
export const encodeTries = (all: ReadonlyMap<string, Readings>): string =>
  [...all].flatMap(([id, r]) => [
    ...TRY_KINDS.flatMap((k) => r.tries[k].length ? [`${id}.${k}:${r.tries[k].map(round).join("~")}`] : []),
    ...(r.jumpTrace.length ? [`${id}.trace:${r.jumpTrace.map((n) => Math.round(n)).join("~")}`] : []),
  ]).join(";");
export const decodeTries = (text: string): Map<string, Kept> => {
  const out = new Map<string, Kept>();
  for (const part of text.split(";")) {
    const m = /^([a-z][a-z0-9-]*)\.(jump|airJump|wallKick|hang|fall|drop|trace):(-?[0-9.]+(?:~-?[0-9.]+)*)$/.exec(part);
    if (!m) continue;
    const ns = m[3]!.split("~").map(Number);
    if (ns.some((n) => !Number.isFinite(n) || (m[2] !== "trace" && n < 0))) continue;
    const t = out.get(m[1]!) ?? { ...noTries(), trace: [] };
    if (m[2] === "trace") t.trace = ns.slice(0, TRACE_MAX + 1);
    else t[m[2] as keyof Tries] = ns.slice(-TRIES_KEPT);
    out.set(m[1]!, t);
  }
  return out;
};

// `targets=section.specimen:moved~speed~pieces~touched~splitAt~splitBoot;…`: each specimen's own
// reading (readings part 4), px and px/s, the split as shares of its width (empty: none yet).
const NAME = /^[a-z][a-z0-9-]*$/;
export const encodeTargets = (all: ReadonlyMap<string, Readings>): string =>
  [...all].flatMap(([id, r]) => Object.entries(r.targets).filter(([, t]) => t.moved > 0 || t.speed > 0 || t.pieces > 0 || t.touched || t.split || t.hitFreed !== null).map(([name, t]) =>
    `${id}.${name}:${[t.moved, t.speed, t.pieces, t.touched ? 1 : 0].map(round).join("~")}~${t.split ? `${round(t.split.at)}~${round(t.split.boot)}` : "~"}~${t.hitFreed === null ? "" : round(t.hitFreed)}`)).join(";");
export const decodeTargets = (text: string): Map<string, Record<string, Target>> => {
  const out = new Map<string, Record<string, Target>>();
  for (const part of text.split(";")) {
    const m = /^([a-z][a-z0-9-]*)\.([a-z][a-z0-9-]*):(.*)$/.exec(part);
    if (!m || !NAME.test(m[2]!)) continue;
    const xs = m[3]!.split("~");
    if (xs.length !== 6 && xs.length !== 7) continue; // 6: before Heavy E
    const [moved, speed, pieces, touched] = xs.slice(0, 4).map(Number) as [number, number, number, number];
    if (![moved, speed, pieces, touched].every((n) => Number.isFinite(n) && n >= 0)) continue;
    const split = xs[4] === "" || xs[5] === "" ? null : { at: Number(xs[4]), boot: Number(xs[5]) };
    if (split && !(Number.isFinite(split.at) && Number.isFinite(split.boot))) continue;
    const t = out.get(m[1]!) ?? {};
    const hit = xs[6] === undefined || xs[6] === "" ? null : Number(xs[6]);
    if (hit !== null && !(Number.isFinite(hit) && hit >= 0)) continue;
    t[m[2]!] = { moved, speed, pieces, touched: touched === 1, split, hitFreed: hit };
    out.set(m[1]!, t);
  }
  return out;
};
