// The ribbon looks (owner, 2026-12-30, from the live studies "Grab cue studies"): a soft
// pink ribbon with an electric-blue glow that flies from target to target, a gymnast's
// ribbon on its stick. Its head draws a loose figure round the word, in depth too (in front
// of the word one way, behind it the other), and its body is the path the head drew a
// moment ago, so it never stretches. Variants: split ends ("in the wind"), a dusting of
// micro glitter, loops on longer flights, a constrictor that coils round the target and
// holds it (round a block, a band sideways or top to bottom, or tied like a present with a
// bow), mirror twins, and a mix that picks one of them at random for each new target. Now
// and then, on a long hop, it dives under the page for the middle of the way. Chunky
// glitter is a few big flecks that flash up round the target, apart from the ribbon.
//
// Its randomness is seeded (a counter through a hash), so the same run draws the same way:
// `render/test/cue.test.ts` pins it. Nothing is read from the page: the target's box comes
// in, pixels go out, in our canvas only.

export type RibbonLook =
  | "ribbonmixchunky" | "ribbonmix" | "ribbon" | "ribbonmicro" | "ribbonloopy"
  | "ribbonconstrict" | "ribbonconstrictv" | "ribbonconstricttie" | "ribbondual";
type Single = "ribbon" | "ribbonmicro" | "ribbonloopy" | "ribbonconstrict" | "ribbonconstrictv" | "ribbonconstricttie";
/** The default first (owner, 2026-12-30: "ribbon mix random plus chunky glitter"). */
export const RIBBON_LOOKS = ["ribbonmixchunky", "ribbonmix", "ribbon", "ribbonmicro", "ribbonloopy", "ribbonconstrict", "ribbonconstrictv", "ribbonconstricttie", "ribbondual"] as const satisfies readonly RibbonLook[];

type Box = { x: number; y: number; w: number; h: number };
type Hist = { t: number; x: number; y: number; fly: number; phase: number; under: number };
type At = { x: number; y: number; z: number; under: number };
type Raw = At & { s: number; hid?: boolean; cf?: number };
type Pt = { x: number; y: number; z: number; facing: number; hw: number; gap: number; under: number; nx: number; ny: number };
type Coil = { x: number; y: number; z: number; hid: boolean; cf: number };
type Pop = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; spin: number };
type Chunk = { x: number; y: number; age: number; life: number; sz: number; ang: number; col: number };

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const ease = (u: number) => 1 - (1 - u) ** 3;
const sm = (x: number) => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };
const noise = (seed: number, x: number) => { const i = Math.floor(x), u = x - i, k = u * u * (3 - 2 * u), a = hash(seed * 17.31 + i) * 2 - 1, b = hash(seed * 17.31 + i + 1) * 2 - 1; return a + (b - a) * k; };
const isBlockBox = (b: Box) => b.w > 220 || b.h > 40;

/**
 * Mixed (owner: "all of these ribbon behaviors, random, or with some bias"): each new
 * target, one of the looks, never the same twice running. On a word it leans to the light
 * ones (loopy most); on a block to the constrictor, the present tied with a bow most of all.
 */
const MIX_WORD: readonly (readonly [Single, number])[] = [["ribbon", 25], ["ribbonmicro", 20], ["ribbonloopy", 32], ["ribbonconstrict", 23]];
const MIX_BLOCK: readonly (readonly [Single, number])[] = [["ribbon", 12], ["ribbonmicro", 8], ["ribbonloopy", 15], ["ribbonconstrict", 20], ["ribbonconstrictv", 15], ["ribbonconstricttie", 30]];

export const createRibbon = (doc: Document) => {
  const S = {
    hist: [] as Hist[], vis: 0, s: 1, roll: 0, last: 0, seq: 0,
    loopDir: 1, loopSize: 1, pops: [] as Pop[], popLast: 0, nextPop: 0,
    chunks: [] as Chunk[], chunkLast: 0, nextChunk: 0,
    tx: undefined as number | undefined, ty: 0, fx: 0, fy: 0, cx: 0, cy: 0, mA: null as [number, number] | null,
    arrived: undefined as number | undefined, dive: false, glow: 0, grip: 0, coilPh: 0, phase: undefined as number | undefined,
    forkA: undefined as number | undefined, bw: undefined as number | undefined, bh: 0, blk: 0,
    mixMode: null as Single | null, coilPts: null as Coil[] | null,
    uncoil: null as { t0: number; pts: Coil[]; dx?: number; dy?: number } | null,
    lane: 0, replay: false,
  };
  let lay: HTMLCanvasElement | null = null;
  /** Where it drew last (document px): the cue's canvas grows to hold it. */
  let drawn: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const rand = () => hash((S.seq += 1) * 0.6180339 + 0.123);
  const mix = (block: boolean): Single => {
    const pool = (block ? MIX_BLOCK : MIX_WORD).filter(([m]) => m !== S.mixMode), sum = pool.reduce((s, [, k]) => s + k, 0);
    let r = rand() * sum;
    for (const [m, k] of pool) if ((r -= k) < 0) return m;
    return pool[pool.length - 1]![0];
  };

  const reset = () => {
    const seq = S.seq;
    Object.assign(S, { hist: [], vis: 0, s: 1, roll: 0, last: 0, pops: [], popLast: 0, nextPop: 0, chunks: [], chunkLast: 0, nextChunk: 0, tx: undefined, mA: null, arrived: undefined, dive: false, glow: 0, grip: 0, phase: undefined, forkA: undefined, bw: undefined, mixMode: null, coilPts: null, uncoil: null, lane: 0, replay: false });
    S.seq = seq;
    drawn = null;
  };

  /** One pass: `front` draws what is in front of the word (and the sparkles), otherwise what is behind it. */
  const draw = (ctx: CanvasRenderingContext2D, t: number, b: Box, ox: number, oy: number, front: boolean, look: RibbonLook, still: boolean, dpr: number) => {
    if (look === "ribbondual") {
      // The mirror twins: one flight, drawn twice, the second the first's mirror image.
      try { S.lane = -1; one(ctx, t, b, ox, oy, front, look, still, dpr); S.replay = true; S.lane = 1; one(ctx, t, b, ox, oy, front, look, still, dpr); }
      finally { S.replay = false; S.lane = 0; }
      return;
    }
    one(ctx, t, b, ox, oy, front, look, still, dpr);
  };

  const one = (ctx: CanvasRenderingContext2D, t: number, b: Box, ox: number, oy: number, front: boolean, look: RibbonLook, still: boolean, dpr: number) => {
    const tcx = b.x + b.w / 2 + ox, tcy = b.y + b.h / 2 + oy, isBlock = isBlockBox(b);
    const mixing = look === "ribbonmix" || look === "ribbonmixchunky", chunky = look === "ribbonmixchunky";
    if (mixing && !S.mixMode) S.mixMode = mix(isBlock);
    const rm: string = mixing ? S.mixMode! : look;
    const micro = rm === "ribbonmicro";
    if (!front && !S.replay) {
      // Once a frame (in the pass behind the word): the head moves, and its path is kept.
      S.vis = Math.min(1, S.vis + 0.04);
      if (S.tx === undefined) { S.tx = S.fx = S.cx = tcx; S.ty = S.fy = S.cy = tcy; }
      if (Math.hypot(tcx - S.tx, tcy - S.ty) > 6) {
        // Letting go, it unwinds: the head leaves from the coil's end, the body pulled out after it, turn by turn.
        if (S.grip > 0.05 && S.coilPts && !still) { S.uncoil = { t0: t, pts: S.coilPts }; S.cx = S.coilPts[0]!.x; S.cy = S.coilPts[0]!.y; S.grip = 0; }
        S.mA = [S.tx, S.ty];
        S.fx = S.cx; S.fy = S.cy; S.tx = tcx; S.ty = tcy; S.s = still ? 1 : 0;
        S.loopDir = rand() < 0.5 ? -1 : 1; S.loopSize = 0.7 + rand() * 0.7;
        S.arrived = undefined;
        // About every other hop past 120 px it dives under the page for the middle of the way.
        S.dive = !still && Math.hypot(tcx - S.fx, tcy - S.fy) > 120 && rand() < 0.5;
        if (mixing) { S.mixMode = mix(isBlock); S.grip = 0; }
      }
      const dt = still ? 0 : Math.min(60, t - (S.last || t)); S.last = t;
      const D = Math.hypot(S.tx - S.fx, S.ty - S.fy) || 1;
      // A short hop is a quick glide; loopy: the next word over a glide, a medium hop one or two loops, a long one two or three.
      const loopy = /^ribbon(loopy|constrict)/.test(rm), pick = (S.loopSize - 0.7) / 0.7;
      const nLoops = loopy ? (D < 90 ? 0 : D < 300 ? (pick < 0.5 ? 1 : 2) : (pick < 0.5 ? 2 : 3)) : 1;
      const far = loopy ? 1 : Math.max(0, Math.min(1, (D - 110) / 120));
      S.s = Math.min(1, S.s + dt / (S.dive ? 1.35 : 1) / (loopy && nLoops ? Math.min(1500, 450 + 260 * nLoops + D * 0.3) : D < 110 ? 240 + D * 1.3 : Math.min(800, 380 + D * 0.9)));
      S.roll += dt * 0.0021 * (0.9 + 0.55 * noise(1, t * 0.0005));
      // Slow in, slow out, with a little draw-back first and a touch of overshoot at the end.
      const s = S.s, c1 = 1.4, back = (x: number) => 1 + (c1 + 1) * (x - 1) ** 3 + c1 * (x - 1) ** 2;
      const e = s < 0.5 ? (2 * s) ** 2 * ((c1 + 1) * 2 * s - c1) / 2 : (back(2 * s - 1) + 1) / 2;
      const w = Math.sin(Math.PI * Math.min(1, s * 1.1));
      const dx = (S.tx - S.fx) / D, dy = (S.ty - S.fy) / D, nx = dy * S.loopDir, ny = -dx * S.loopDir;
      const R = (loopy ? Math.max(16, Math.min(40, D / (2 * Math.PI * (nLoops + 1)) * 1.1)) : Math.max(20, Math.min(56, D / (2 * Math.PI) * 1.4))) * S.loopSize * far;
      const L = Math.min(1, Math.max(0, (s - 0.12) / 0.7)), le = L * L * (3 - 2 * L);
      if (loopy && nLoops) {
        // True loops: its way forward pauses at the bottom of each, so the path always crosses itself.
        const cyc = nLoops + 1, L2 = s * s * (3 - 2 * s), lp = 2 * Math.PI * cyc * L2, P = L2 - Math.sin(lp) / (2 * Math.PI * cyc);
        S.cx = S.fx + (S.tx - S.fx) * P - Math.sin(lp) * R * dx + (1 - Math.cos(lp)) * R * nx;
        S.cy = S.fy + (S.ty - S.fy) * P - Math.sin(lp) * R * dy + (1 - Math.cos(lp)) * R * ny;
      } else {
        const lp = 2 * Math.PI * nLoops * le;
        S.cx = S.fx + (S.tx - S.fx) * e - Math.sin(lp) * R * w * dx + (1 - Math.cos(lp)) * R * w * nx;
        S.cy = S.fy + (S.ty - S.fy) * e - Math.sin(lp) * R * w * dy + (1 - Math.cos(lp)) * R * w * ny;
      }
      if (S.s >= 1 && S.arrived === undefined) S.arrived = t;
      const since = S.arrived === undefined ? -1 : t - S.arrived;
      S.glow = since < 0 ? 0 : Math.max(0, 1 - Math.abs(since - 700) / 900);
      // The constrictor coils round the target once it has arrived, winding on in about a second; letting go is quick.
      const wantGrip = /^ribbonconstrict/.test(rm) && since >= 0 ? 1 : 0;
      if (wantGrip && !(S.grip > 0.001)) S.coilPh = S.phase ?? 0;
      const fork = rm === "ribbon" ? 1 : 0;
      S.forkA = still || S.forkA === undefined ? fork : S.forkA + (fork - S.forkA) * Math.min(1, dt / 220);
      S.grip = still ? wantGrip : Math.max(0, Math.min(1, S.grip + (wantGrip ? dt / 1000 : -dt / 150)));
      const spd = since < 0 ? 0.85 : 1 + 1.5 * sm(since / 450) * (1 - sm((since - 1100) / 1300));
      // Its shape follows the target's size smoothly, over about 0.3 s.
      const kk = still || S.bw === undefined ? 1 : Math.min(1, dt / 280), blkNow = isBlock ? 1 : 0;
      S.bw = S.bw === undefined ? b.w : S.bw + (b.w - S.bw) * kk; S.bh += (b.h - S.bh) * kk;
      S.blk += (blkNow - S.blk) * kk;
      // Round a block a little faster, but never more than about 450 px a second along its way.
      const orbit = 1.95 * (S.bw + S.bh + 44), rate = Math.min(0.0015 * spd * (1 + 0.6 * S.blk), S.blk > 0.5 ? 0.45 * 2 * Math.PI / orbit : Infinity);
      S.phase = (S.phase ?? t * 0.0015) + dt * rate;
      S.hist.push({ t, x: S.cx, y: S.cy, fly: w, phase: S.phase, under: S.dive && S.s < 1 ? sm((S.s - 0.06) / 0.14) * sm((0.94 - S.s) / 0.14) : 0 });
      while (S.hist.length > 2 && S.hist[1]!.t < t - 5000) S.hist.shift();
    }
    const f = ease(S.vis);
    if (f < 0.02) return;
    const tx = S.tx ?? tcx, ty = S.tx === undefined ? tcy : S.ty;
    // A block also shows its edge: a faint blue line round it and the palest pink inside, under everything.
    if (!front && !S.replay && isBlock) {
      ctx.save(); ctx.beginPath(); ctx.roundRect(b.x + ox - 5, b.y + oy - 4, b.w + 10, b.h + 8, 8);
      ctx.fillStyle = `rgba(246,150,205,${0.06 * f})`; ctx.fill();
      ctx.strokeStyle = `rgba(90,170,255,${0.3 * f})`; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
    }
    const histAt = (tt: number): Hist => {
      const h = S.hist;
      if (!h.length) return { t: tt, x: tcx, y: tcy, fly: 0, phase: tt * 0.0015, under: 0 };
      if (tt >= h[h.length - 1]!.t) return h[h.length - 1]!;
      if (tt <= h[0]!.t) return h[0]!;
      let lo = 0, hi = h.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (h[m]!.t <= tt) lo = m; else hi = m; }
      const a = h[lo]!, c = h[hi]!, u = (tt - a.t) / (c.t - a.t || 1);
      return { t: tt, x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u, fly: a.fly + (c.fly - a.fly) * u, phase: a.phase + (c.phase - a.phase) * u, under: a.under + (c.under - a.under) * u };
    };
    const now = still ? 0 : t;
    // In scale with the target: close round a letter, wider round a word, round a block the whole way round it.
    const bw = S.bw ?? b.w, bh = S.bw === undefined ? b.h : S.bh, bk = S.bw === undefined ? (isBlock ? 1 : 0) : S.blk;
    const A = Math.min(bw / 2 + Math.min(14, 4 + bh * 0.35), 74), B = Math.min(bh / 2 + Math.min(11, 3 + bh * 0.3), 34), Z = A * 0.8;
    const reach = Math.max(0, bw / 2 + 6 - A), reachY = Math.max(0, bh / 2 - B + 4);
    const A2 = bw / 2 + 16, B2 = bh / 2 + 6;
    const wid = Math.max(5, Math.min(9, bh * 0.4)), W = 0.0015;
    const at = (tt: number): At => {
      const h = still ? { x: S.cx, y: S.cy, phase: tt * W, under: 0 } : histAt(tt);
      const P = h.phase;
      const th = P + 0.9 * noise(1, tt * 0.00021), ph = 1.5 * P + 1.1 * noise(2, tt * 0.00017);
      const sweep = reach * noise(3, tt * 0.00012);
      // The word's loose figure (it never repeats exactly), and a block's orbit; between targets one blends into the other.
      const fx = h.x + sweep + A * Math.sin(th), fy = h.y + reachY * noise(6, tt * 0.0001) + B * Math.sin(ph) * (0.75 + 0.25 * noise(4, tt * 0.0003)), fz = Z * Math.cos(th);
      if (bk < 0.01) return { x: fx, y: fy, z: fz, under: h.under };
      // Round a block: close outside it, wound like a band, in front along the top and bottom, behind it down the sides.
      const s = Math.sin(th), c = Math.cos(th), wob = 1 + 0.04 * noise(7, tt * 0.0004);
      const qx = h.x + A2 * wob * Math.sign(s) * Math.abs(s) ** 0.55, qy = h.y + B2 * wob * Math.sign(c) * Math.abs(c) ** 0.55, qz = 30 * Math.cos(2 * th);
      return { x: fx + (qx - fx) * bk, y: fy + (qy - fy) * bk, z: fz + (qz - fz) * bk, under: h.under };
    };
    // Its length is fixed along its own curve, so it never stretches: flying fast, it covers less of the time behind it.
    const lenWord = Math.max(56, Math.min(250, (Math.min(bw / 2, 100) + Math.min(14, 4 + bh * 0.35)) * 2.6 + Math.min(bh, 60) * 0.5));
    const LEN = lenWord + (Math.max(250, Math.min(620, (bw + bh) * 0.55)) - lenWord) * bk, M = 400, raw: Raw[] = [];
    let acc = 0;
    // Unwinding after it lets go: the head's path since, then the coil from its end inwards, the head's path bent to start there.
    const un = S.uncoil && !still && t - S.uncoil.t0 < 3000 ? S.uncoil : null;
    if (un && un.dx === undefined) { const a0 = at(un.t0); un.dx = un.pts[0]!.x - a0.x; un.dy = un.pts[0]!.y - a0.y; }
    for (let i = 0; i <= M; i++) {
      const tt = now - i * 9;
      if (un && i && tt < un.t0) {
        let prev: { x: number; y: number } = raw[raw.length - 1]!;
        for (const q of un.pts) {
          acc += Math.hypot(q.x - prev.x, q.y - prev.y); raw.push({ x: q.x, y: q.y, z: q.z, under: 0, hid: q.hid, cf: q.cf, s: acc }); prev = q;
          if (acc >= LEN) break;
        }
        break;
      }
      let p = at(still ? -i * 9 : tt);
      if (un) { const c = sm(1 - (tt - un.t0) / 300); p = { ...p, x: p.x + un.dx! * c, y: p.y + un.dy! * c }; }
      if (i) acc += Math.hypot(p.x - raw[i - 1]!.x, p.y - raw[i - 1]!.y);
      raw.push({ ...p, s: acc });
      if (acc >= LEN) break;
    }
    const total = Math.min(LEN, acc) || 1, N = S.grip > 0.001 && bk >= 0.5 ? 240 : 110, pts: Pt[] = [];
    const fa = S.forkA ?? (rm === "ribbon" ? 1 : 0), ut = 1 - Math.min(0.3, 16 / total), uh = Math.min(0.15, 9 / total);
    const tw0 = 1.3 * noise(5, now * 0.0006);
    for (let i = 0, j = 0; i <= N; i++) {
      const want = i / N * total;
      while (j < raw.length - 2 && raw[j + 1]!.s < want) j++;
      const r0 = raw[j]!, r1 = raw[Math.min(raw.length - 1, j + 1)]!, k = r1.s > r0.s ? (want - r0.s) / (r1.s - r0.s) : 0, u = i / N;
      const x = r0.x + (r1.x - r0.x) * k, y = r0.y + (r1.y - r0.y) * k, z = r0.z + (r1.z - r0.z) * k, under = r0.under + (r1.under - r0.under) * k;
      // The twist: the flat strip turns over slowly along its length; edge on it narrows, never to nothing.
      const face = r0.cf ?? Math.cos(tw0 + u * 2.2);
      // Split ends ("in the wind"): full width to both ends, each cut in a V; in the mix they grow in and out.
      const cut = Math.max(0, (u - ut) / (1 - ut), (uh - u) / uh), notch = fa * cut;
      const taper = Math.min(1, u / 0.06, (1 - u) / 0.22) ** 0.7 * (1 - fa) + (1 + 0.22 * cut) * fa;
      const hw0 = wid / 2 * taper * (0.3 + 0.7 * Math.abs(face)) * (z < 0 ? 0.85 : 1) * (r0.hid ? 0 : 1);
      pts.push({ x, y, z: under > 0.05 ? -Math.abs(z) - 1 : z, facing: face, hw: hw0, gap: hw0 * notch, under, nx: 0, ny: 0 });
    }
    // The constrictor's coil: it winds itself round the target, head first, and holds it; now and then it squeezes.
    const grip = S.grip;
    if (grip > 0.001) {
      const ccx = tx, ccy = ty, sinceG = Math.max(0, t - (S.arrived ?? t));
      const pulse = still ? 0 : Math.max(0, Math.sin(sinceG * 0.0021 - 1.2)) ** 6;
      const loose = 1 + 0.4 * (1 - grip) - 0.06 * pulse, ph0 = S.coilPh;
      const turns = Math.max(2, Math.min(6, bw / 24)), cry = (bh / 2 + 3) * loose, crz = cry * 0.95, half = bw / 2 + 5;
      const kind = rm === "ribbonconstrictv" ? "v" : rm === "ribbonconstricttie" ? "tie" : "h";
      for (let i = 0; i <= N; i++) {
        // The head goes into the coil at its far end and winds along it; the body follows it in, turn by turn.
        const gw = grip * grip * (3 - 2 * grip), uR = i / N, u = Math.min(1, uR + 1 - gw), p = pts[i]!;
        let cx2: number, cy2: number, cz2: number, th = 0, faceB = 1;
        if (bk < 0.5) {
          th = u * turns * 2 * Math.PI + ph0;
          cx2 = ccx + half * (-1.08 + 2.16 * u); cy2 = ccy - Math.sin(th) * cry; cz2 = Math.cos(th) * crz;
        } else {
          // A block is tied like a present: a band sideways, a band top to bottom, or both crossed and tied in a bow.
          const gy = ccy, out = 1 + 0.3 * (1 - grip) - 0.02 * pulse, AA = (bw / 2 + 6) * out, HH = (bh / 2 + 6) * out, D2 = 22;
          const sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.45;
          const band = (an: number, side: boolean): [number, number, number, number] => { const s2 = sq(Math.sin(an)), c2 = sq(Math.cos(an)); return side ? [ccx + AA * s2, gy, D2 * c2, c2] : [ccx, ccy + HH * s2, D2 * c2, c2]; };
          let r: [number, number, number, number];
          if (kind !== "tie") r = band(2 * Math.PI * u + Math.PI, kind === "h");
          else {
            // One strip: a tail, round sideways, round top to bottom, the bow (a figure of eight on its side), the other tail.
            const bwB = Math.max(20, Math.min(44, bw * 0.08)), bhB = bwB * 0.6, Lt = 30, Lh = 4 * AA + 70, Lv = 4 * HH + 70, Lb = 2 * Math.PI * bwB * 1.05;
            const tot = 2 * Lt + Lh + Lv + Lb, k1 = Lt / tot, k2 = k1 + Lh / tot, k3 = k2 + Lv / tot, k4 = k3 + Lb / tot;
            if (u < k1) { const v = u / k1; r = [ccx - 10 * (1 - v), gy + 30 * (1 - v), 26, 1]; }
            else if (u < k2) r = band(2 * Math.PI * (u - k1) / (k2 - k1), true);
            else if (u < k3) r = band(2 * Math.PI * (u - k2) / (k3 - k2), false);
            else if (u < k4) { const ph = 2 * Math.PI * (u - k3) / (k4 - k3); r = [ccx + bwB * Math.sin(ph), gy - 3 - bhB * 2 * Math.sin(ph) * Math.cos(ph), 30, Math.cos(2 * ph) * 0.5 + 0.5]; }
            else { const v = (u - k4) / (1 - k4); r = [ccx + 12 * v, gy + 32 * v, 26, 1]; }
          }
          [cx2, cy2, cz2, faceB] = r;
        }
        const g = Math.max(0, Math.min(1, (gw - uR) / 0.12 + 1)), gs = g * g * (3 - 2 * g);
        const face = bk < 0.5 ? Math.cos(th) : faceB, taper = Math.min(1, uR / 0.03, (1 - uR) / 0.08) ** 0.7;
        const hw2 = wid / 2 * taper * (0.5 + 0.5 * Math.abs(face)) * (cz2 < 0 ? (bk < 0.5 ? 0.85 : 0) : 1) * (bk < 0.5 ? 1 : 1.15);
        p.x += (cx2 - p.x) * gs; p.y += (cy2 - p.y) * gs; p.z += (cz2 - p.z) * gs; p.hw += (hw2 - p.hw) * gs;
        p.facing += (face - p.facing) * gs;
      }
      if (!S.replay) S.coilPts = pts.map((p) => ({ x: p.x, y: p.y, z: p.z, hid: bk >= 0.5 && p.z < 0, cf: p.facing }));
    }
    const normals = () => {
      for (let i = 0; i <= N; i++) {
        const a = pts[Math.max(0, i - 1)]!, c = pts[Math.min(N, i + 1)]!, dx = c.x - a.x, dy = c.y - a.y, l = Math.hypot(dx, dy) || 1;
        pts[i]!.nx = -dy / l; pts[i]!.ny = dx / l;
      }
    };
    normals();
    if (S.lane) {
      // The mirror twins: holding a word, the mirror is the upright line through its middle; in flight each part is
      // mirrored by its own line (at either word the upright line through it, between them the line of the way), so
      // the two leave together, swing out to opposite sides, and arrive together. Each is a little under half as wide.
      if (S.lane > 0) {
        const A0 = S.mA ?? [tx, ty], ux = tx - A0[0], uy = ty - A0[1], L2 = ux * ux + uy * uy, g = L2 > 36 ? sm((1 - S.s) / 0.15) : 0;
        let th = Math.atan2(uy, ux); while (th > Math.PI) th -= Math.PI; while (th < 0) th += Math.PI;
        for (const p of pts) {
          const e = L2 > 36 ? Math.max(0, Math.min(1, ((p.x - A0[0]) * ux + (p.y - A0[1]) * uy) / L2)) : 1;
          const ph = Math.PI / 2 + (th - Math.PI / 2) * g * sm(e / 0.25) * sm((1 - e) / 0.25);
          const Px = A0[0] + ux * e, Py = A0[1] + uy * e, dx = Math.cos(ph), dy = Math.sin(ph), rx = p.x - Px, ry = p.y - Py, d = rx * dx + ry * dy;
          p.x = Px + 2 * d * dx - rx; p.y = Py + 2 * d * dy - ry;
        }
        normals();
      }
      for (const p of pts) { p.hw *= 0.42; p.gap *= 0.42; }
    }
    // Where it is, for the canvas's size next frame (its glow and light round it too).
    {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      const m = Math.max(46, Math.min(170, total * 0.42)) * 0.6 + 20;
      const r = { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
      drawn = drawn && S.replay ? { x0: Math.min(drawn.x0, r.x0), y0: Math.min(drawn.y0, r.y0), x1: Math.max(drawn.x1, r.x1), y1: Math.max(drawn.y1, r.y1) } : r;
    }
    // Its light on the page: a soft electric-blue light falls on the paper round it (once, under everything).
    if (!front && !S.replay) {
      let mx = 0, my = 0; for (const p of pts) { mx += p.x; my += p.y; } mx /= pts.length; my /= pts.length;
      const lr = Math.max(46, Math.min(170, total * 0.42)), lg = ctx.createRadialGradient(mx, my, 0, mx, my, lr);
      const lb = (0.85 + 0.15 * Math.sin(now * 0.0021) + 0.3 * S.glow) * (1 - 0.45 * bk);
      lg.addColorStop(0, `rgba(40,120,255,${0.13 * lb * f})`); lg.addColorStop(0.45, `rgba(40,120,255,${0.05 * lb * f})`); lg.addColorStop(1, "rgba(40,120,255,0)");
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(mx, my, lr, 0, Math.PI * 2); ctx.fill();
    }
    // The aura: strokes of the same line, wide and faint to narrow and bright, in place of a blur (slow on some chips).
    // It dims as it goes under the page, in quarter steps.
    const runs: (Pt[] & { ub?: number })[] = []; let run: (Pt[] & { ub?: number }) | null = null;
    for (let i = 0; i < N; i++) {
      const p = pts[i]!, q = pts[i + 1]!, on = ((p.z + q.z) / 2 > 0) === front && p.hw > 0.5, ub = Math.round(p.under * 4) / 4;
      if (on && (!run || run.ub !== ub)) { run = Object.assign([p], { ub }); runs.push(run); }
      if (on) run!.push(q); else run = null;
    }
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    const breathe = 0.85 + 0.15 * Math.sin(now * 0.0021) + 0.25 * S.glow;
    for (const [lw, al, col] of [[wid + 20, 0.05, "30,100,255"], [wid + 12, 0.1, "20,110,255"], [wid + 6, 0.2, "30,140,255"], [wid + 2.5, 0.42, "90,185,255"]] as const) {
      ctx.strokeStyle = `rgba(${col},${al * breathe * (front ? 1 : 0.55) * f})`; ctx.lineWidth = lw;
      for (const r of runs) { ctx.globalAlpha = 1 - 0.85 * (r.ub ?? 0); ctx.beginPath(); ctx.moveTo(r[0]!.x, r[0]!.y); for (let k = 1; k < r.length; k++) ctx.lineTo(r[k]!.x, r[k]!.y); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // The ribbon: thin slices, tail to head; soft pink on its face, a deeper rose on its back. Under the page it is
    // drawn on a layer of its own, a little dimmer (the page's letters aren't cut out of it here: the cue reads nothing).
    let g2: CanvasRenderingContext2D | null = null;
    if (!front && pts.some((p) => p.under > 0.05)) {
      const L = lay ?? (lay = doc.createElement("canvas"));
      if (L.width !== ctx.canvas.width || L.height !== ctx.canvas.height) { L.width = ctx.canvas.width; L.height = ctx.canvas.height; }
      g2 = L.getContext("2d");
      if (g2) { g2.setTransform(1, 0, 0, 1, 0, 0); g2.globalCompositeOperation = "source-over"; g2.clearRect(0, 0, L.width, L.height); g2.setTransform(ctx.getTransform()); }
    }
    for (let i = N - 1; i >= 0; i--) {
      const p = pts[i]!, q = pts[i + 1]!, zf = (p.z + q.z) / 2;
      if ((zf > 0) !== front) continue;
      const g = g2 && p.under > 0.05 ? g2 : ctx;
      const fc = (p.facing + q.facing) / 2, lit = Math.abs(fc);
      const base = fc > 0 ? [238, 136, 192] : [204, 96, 158];
      const shade = (0.72 + 0.28 * lit) * (zf > 0 ? 1 : 0.82), sheen = fc > 0 ? lit ** 8 * 0.1 : 0;
      const c = base.map((v, k) => Math.round(v * shade * (1 - sheen) + [255, 214, 236][k]! * sheen));
      // In front of the letters it is a little see-through, so the word still reads.
      const over = zf > 0 && p.x > b.x + ox - 1 && p.x < b.x + ox + b.w + 1 && p.y > b.y + oy && p.y < b.y + oy + b.h;
      g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${f * (zf > 0 && over ? (grip > 0.5 ? (bk >= 0.5 ? 0.38 : 0.5) : 0.7) : 1) * (1 - 0.4 * p.under)})`;
      // See-through slices don't overlap (overlapping ones show as stripes).
      const ov = over ? 0 : 0.3, ex = (q.x - p.x) * ov, ey = (q.y - p.y) * ov;
      g.beginPath();
      if (p.gap > 0.05 || q.gap > 0.05) {
        for (const sd of [1, -1]) {
          g.moveTo(p.x - ex + sd * p.nx * p.hw, p.y - ey + sd * p.ny * p.hw); g.lineTo(q.x + ex + sd * q.nx * q.hw, q.y + ey + sd * q.ny * q.hw);
          g.lineTo(q.x + ex + sd * q.nx * q.gap, q.y + ey + sd * q.ny * q.gap); g.lineTo(p.x - ex + sd * p.nx * p.gap, p.y - ey + sd * p.ny * p.gap); g.closePath();
        }
      } else {
        g.moveTo(p.x - ex + p.nx * p.hw, p.y - ey + p.ny * p.hw); g.lineTo(q.x + ex + q.nx * q.hw, q.y + ey + q.ny * q.hw);
        g.lineTo(q.x + ex - q.nx * q.hw, q.y + ey - q.ny * q.hw); g.lineTo(p.x - ex - p.nx * p.hw, p.y - ey - p.ny * p.hw);
        g.closePath();
      }
      g.fill();
      if (!over) { g.strokeStyle = g.fillStyle; g.lineWidth = 0.7; g.stroke(); }
    }
    if (g2 && lay) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.7; ctx.drawImage(lay, 0, 0); ctx.restore(); }
    // Rim light: a fine line of blue-white light along the edge facing the light (up and left).
    ctx.save(); ctx.lineCap = "round"; ctx.lineWidth = 1.1;
    for (let i = 0; i < N; i++) {
      const p = pts[i]!, q = pts[i + 1]!, zf = (p.z + q.z) / 2;
      if ((zf > 0) !== front || p.hw < 1 || p.under > 0.3) continue;
      const sg = p.nx * -0.5 + p.ny * -0.85 > 0 ? 1 : -1, a = (0.25 + 0.6 * Math.abs(p.facing)) * (zf > 0 ? 1 : 0.5) * f;
      ctx.strokeStyle = `rgba(200,235,255,${a})`; ctx.beginPath();
      ctx.moveTo(p.x + p.nx * p.hw * 0.72 * sg, p.y + p.ny * p.hw * 0.72 * sg); ctx.lineTo(q.x + q.nx * q.hw * 0.72 * sg, q.y + q.ny * q.hw * 0.72 * sg); ctx.stroke();
    }
    ctx.restore();
    // Glitter on the ribbon: a few glints on the plain ribbon, a whole dusting on the micro-glitter one.
    {
      const px = 1 / dpr, seed = micro ? 7.3 : 4.1;
      for (let k = 0; k < (micro ? 90 : 22); k++) {
        const per = 160 + hash(seed + k) * 380, off = hash(seed + k + 0.5) * per, ph = ((now + off) % per) / per, cyc = Math.floor((now + off) / per);
        const on = still ? (hash(seed + k + 0.7) > 0.85 ? 0.8 : 0) : ph < 0.35 ? 1 - ph / 0.35 : 0;
        if (!on) continue;
        const r = (q: number) => hash(seed + k * 13.7 + cyc * 91.3 + q), p = pts[Math.floor(r(3) * N)]!;
        if ((p.z > 0) !== front || p.hw < 1) continue;
        const sz = (r(1) < 0.7 ? 1 : 2) * px, c = ["255,255,255", "255,255,255", "236,242,250", "200,230,255", "255,232,170"][Math.floor(r(2) * 5)]!;
        ctx.fillStyle = `rgba(${c},${on * f})`;
        ctx.fillRect(Math.round((p.x + (r(4) - 0.5) * 3) / px) * px, Math.round((p.y + (r(5) - 0.5) * p.hw * 1.8) / px) * px, sz, sz);
      }
    }
    if (!front || S.replay) return; // the twin shares the first one's glitter and twinkles
    // Chunky glitter (owner: "a tiny bit, chunky ones ... around the word, outside of the ribbon"): a chunky fleck
    // flashes up somewhere round the target's edge and is gone in a moment, a few at a time, never a cloud.
    if (chunky) {
      const gdt = still ? 0 : Math.min(60, t - (S.chunkLast || t)); S.chunkLast = t;
      const bx = b.x + ox, by = b.y + oy;
      if (still && !S.chunks.length) for (let k = 0; k < 4; k++) S.chunks.push({ x: bx + b.w * (k + 0.5) / 4, y: by + (k % 2 ? b.h + 4 : -4), age: 120, life: 300, sz: 3.5, ang: k, col: k });
      if (!still && t > S.nextChunk) {
        S.nextChunk = t + 90 + rand() * 220;
        const per = 2 * (b.w + b.h), d = rand() * per, off = (rand() - 0.3) * 9;
        let x: number, y: number;
        if (d < b.w) { x = bx + d; y = by - off; } else if (d < b.w + b.h) { x = bx + b.w + off; y = by + d - b.w; }
        else if (d < 2 * b.w + b.h) { x = bx + b.w - (d - b.w - b.h); y = by + b.h + off; } else { x = bx - off; y = by + b.h - (d - 2 * b.w - b.h); }
        S.chunks.push({ x, y, age: 0, life: 220 + rand() * 260, sz: 3.2 + rand() * 2.6, ang: rand() * Math.PI, col: Math.floor(rand() * 5) });
      }
      for (const q of S.chunks) q.age += gdt;
      S.chunks = S.chunks.filter((q) => q.age < q.life);
      for (const q of S.chunks) {
        const u = q.age / q.life, a = (u < 0.15 ? u / 0.15 : (1 - u) / 0.85) * f;
        if (a < 0.03) continue;
        const c = ["255,255,255", "255,214,110", "120,196,255", "255,150,210", "200,232,255"][q.col]!, s2 = q.sz * (0.8 + 0.2 * a);
        // A little square cut on the diagonal, its lit half brighter, with a glint of light round it.
        const gl = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, s2 * 2.6);
        gl.addColorStop(0, `rgba(255,255,255,${0.55 * a})`); gl.addColorStop(1, "rgba(160,210,255,0)");
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(q.x, q.y, s2 * 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.ang + u * 0.6);
        ctx.fillStyle = `rgba(${c},${a})`; ctx.fillRect(-s2 / 2, -s2 / 2, s2, s2);
        ctx.fillStyle = `rgba(255,255,255,${0.7 * a})`; ctx.beginPath(); ctx.moveTo(-s2 / 2, -s2 / 2); ctx.lineTo(s2 / 2, -s2 / 2); ctx.lineTo(-s2 / 2, s2 / 2); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    // Twinkles: now and then a small star is left behind in the air; it brightens slowly, holds, fades, drifting up.
    const pdt = still ? 0 : Math.min(60, t - (S.popLast || t)); S.popLast = t;
    if (still && !S.pops.length) for (let k = 0; k < 4; k++) { const p = pts[Math.floor((k + 0.5) / 4 * N)]!; S.pops.push({ x: p.x, y: p.y - 4, vx: 0, vy: 0, age: 700, life: 1600, size: 0.8 + 0.1 * k, spin: k }); }
    if (!still && t > S.nextPop) {
      S.nextPop = t + 260 + rand() * 420;
      const side = pts.filter((p) => p.z > 0 && p.hw > 1), p = side.length ? side[Math.floor(rand() * side.length)]! : pts[Math.floor(rand() * N)]!;
      const hero = rand() < 0.16;
      S.pops.push({ x: p.x + (rand() - 0.5) * 6, y: p.y + (rand() - 0.5) * 6, vx: (rand() - 0.5) * 0.006, vy: -0.004 - rand() * 0.006, age: 0, life: (hero ? 1900 : 1300) + rand() * 1000, size: hero ? 1.5 + rand() * 0.4 : 0.55 + rand() * 0.7, spin: rand() * 6 });
    }
    for (const q of S.pops) { q.age += pdt; q.x += q.vx * pdt; q.y += q.vy * pdt; }
    S.pops = S.pops.filter((q) => q.age < q.life);
    if (S.pops.length > 24) S.pops.splice(0, S.pops.length - 24);
    for (const q of S.pops) {
      const u = q.age / q.life, a = Math.sin(Math.PI * u) ** 2 * f;
      if (a < 0.03) continue;
      const sz = q.size * (0.7 + 0.3 * a), R = 6 * sz + 1;
      const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, R);
      const tw = 0.85 + 0.15 * Math.sin(q.age * 0.013 + q.spin * 5);
      g.addColorStop(0, `rgba(255,255,255,${a * tw})`); g.addColorStop(0.08, `rgba(255,255,255,${0.9 * a * tw})`);
      g.addColorStop(0.22, `rgba(170,228,255,${0.5 * a})`); g.addColorStop(0.55, `rgba(70,150,255,${0.14 * a})`); g.addColorStop(1, "rgba(80,120,255,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, Math.PI * 2); ctx.fill();
      const Lr = (7 + 6 * q.size) * sz * (0.6 + 0.4 * a);
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.spin + u * 0.5); ctx.lineCap = "round";
      for (const [dx, dy, l] of [[1, 0, Lr], [0, 1, Lr], [0.707, 0.707, Lr * 0.45], [-0.707, 0.707, Lr * 0.45]] as const) {
        const rg = ctx.createLinearGradient(-dx * l, -dy * l, dx * l, dy * l);
        rg.addColorStop(0, "rgba(140,170,255,0)"); rg.addColorStop(0.3, `rgba(130,210,255,${0.35 * a})`); rg.addColorStop(0.5, `rgba(255,255,255,${0.95 * a})`);
        rg.addColorStop(0.7, `rgba(130,210,255,${0.35 * a})`); rg.addColorStop(1, "rgba(140,170,255,0)");
        ctx.strokeStyle = rg; ctx.lineWidth = l === Lr ? 0.9 : 0.7; ctx.beginPath(); ctx.moveTo(-dx * l, -dy * l); ctx.lineTo(dx * l, dy * l); ctx.stroke();
      }
      ctx.restore();
    }
  };

  return {
    draw,
    reset,
    /** Where it drew last frame, with room round it for its light (document px), or null. */
    bounds: () => drawn,
    /** Whether the micro-glitter ribbon is the look drawn now (the mix picks it now and then): the word gets a micro skin. */
    micro: (look: RibbonLook) => look === "ribbonmicro" || ((look === "ribbonmix" || look === "ribbonmixchunky") && S.mixMode === "ribbonmicro"),
  };
};
