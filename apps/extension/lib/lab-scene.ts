// What a flag keeps of the moment around it (owner, 2026-12-27: "does the flagging system understand
// the whole situation ... that Jay is inside the paragraph ... that he kicked some letters and he's
// walking over some letters?"). The lab records Jay every step for the last two seconds, in memory
// only; a flag sums that record up with what touches him and what he stands in. Pure: no DOM.

/** One step of Jay, as the lab saw it. */
export type Sample = {
  step: number;
  motion: string;
  contact: string;
  /** His drawn head on his neck and his lean, degrees from rest. */
  head: number;
  lean: number;
};
/** Steps kept: two seconds at 60 a second. */
export const RECORD_STEPS = 120;

export const createRecord = (keep = RECORD_STEPS) => {
  const samples: Sample[] = [];
  return {
    /** A step's sample; the same step twice keeps the first (time stopped, or a frame without a step). */
    push(s: Sample) {
      const last = samples.at(-1);
      if (last && s.step <= last.step) {
        if (s.step < last.step) samples.length = 0; // the game restarted
        else return;
      }
      samples.push(s);
      if (samples.length > keep) samples.splice(0, samples.length - keep);
    },
    samples: (): readonly Sample[] => samples,
  };
};

export type Box = { x: number; y: number; w: number; h: number };
/** A prop with a body at the flag: what it is, and its box (centre and size, document px). */
export type Near = { kind: string; at: { x: number; y: number }; size: { w: number; h: number } };
export type Scene = {
  /** The blocks his body is in (a specimen's name, or a block's tag). */
  inside: string[];
  /** What he stands on: the sand, a solid, or props, by kind and count. */
  ground: string;
  on: { kind: string; n: number }[];
  /** Props touching his body (besides what he stands on). */
  touching: number;
  /** Seconds from his last kick to the flag, within the record. */
  kickedS: number | null;
  /** His head over the record: the turn it went through in all, and its least and most angle. */
  head: { turned: number; min: number; max: number } | null;
  from: number;
  to: number;
  /** His motions over the record, in order, each once per run. */
  motions: string[];
};

const STEP_S = 1 / 60;
const overlaps = (a: Box, b: Box, slop = 0) =>
  a.x < b.x + b.w + slop && b.x < a.x + a.w + slop && a.y < b.y + b.h + slop && b.y < a.y + a.h + slop;
/** An angle step taken the short way round, degrees. */
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * The scene at a flag: `jay` is his drawn body (document px), `feet` the line he stands on,
 * `blocks` the named blocks of the room, `props` the props with bodies.
 */
export const sceneOf = (o: {
  samples: readonly Sample[];
  step: number;
  jay: Box;
  ground: string;
  blocks: readonly { name: string; box: Box }[];
  props: readonly Near[];
}): Scene => {
  const { jay, samples } = o;
  const feet = jay.y + jay.h;
  const box = (p: Near): Box => ({ x: p.at.x - p.size.w / 2, y: p.at.y - p.size.h / 2, w: p.size.w, h: p.size.h });
  // Under his feet: a prop whose top is within a few px of his soles, across his width.
  const under = o.props.filter((p) => { const b = box(p); return b.x < jay.x + jay.w && jay.x < b.x + b.w && Math.abs(b.y - feet) <= 6; });
  const on = new Map<string, number>();
  for (const p of under) on.set(p.kind, (on.get(p.kind) ?? 0) + 1);
  const touching = o.props.filter((p) => !under.includes(p) && overlaps(jay, box(p), 2)).length;
  let kickedS: number | null = null;
  for (let i = samples.length - 1; i >= 0; i--) if (samples[i]!.motion === "kick") { kickedS = (o.step - samples[i]!.step) * STEP_S; break; }
  let head: Scene["head"] = null;
  if (samples.length) {
    let turned = 0, min = samples[0]!.head, max = min;
    for (let i = 1; i < samples.length; i++) {
      turned += Math.abs(turn(samples[i - 1]!.head, samples[i]!.head));
      min = Math.min(min, samples[i]!.head);
      max = Math.max(max, samples[i]!.head);
    }
    head = { turned, min, max };
  }
  const motions: string[] = [];
  for (const s of samples) if (motions.at(-1) !== s.motion) motions.push(s.motion);
  return {
    inside: o.blocks.filter((b) => overlaps(jay, b.box)).map((b) => b.name),
    ground: under.length ? "props" : o.ground,
    on: [...on].map(([kind, n]) => ({ kind, n })),
    touching,
    kickedS,
    head,
    from: samples[0]?.step ?? o.step,
    to: samples.at(-1)?.step ?? o.step,
    motions: motions.slice(-6),
  };
};

// In the URL with its flag: `key=value` pairs joined by `;`, lists by `.`, kinds as `kind*n`.
const r1 = (n: number) => String(Math.round(n * 10) / 10);
const clean = (s: string) => s.replace(/[;=.*~,]/g, "_");
export const encodeScene = (s: Scene): string => [
  `in=${s.inside.map(clean).join(".")}`,
  `g=${clean(s.ground)}`,
  `on=${s.on.map((k) => `${clean(k.kind)}*${k.n}`).join(".")}`,
  `t=${s.touching}`,
  `k=${s.kickedS === null ? "" : r1(s.kickedS)}`,
  `h=${s.head ? [s.head.turned, s.head.min, s.head.max].map((n) => Math.round(n)).join("_") : ""}`,
  `s=${s.from}_${s.to}`,
  `m=${s.motions.map(clean).join(".")}`,
].join(";");
export const decodeScene = (text: string): Scene | null => {
  const kv = new Map(text.split(";").map((p) => { const i = p.indexOf("="); return [p.slice(0, i), p.slice(i + 1)] as const; }));
  const list = (k: string) => (kv.get(k) ? kv.get(k)!.split(".") : []);
  const nums = (k: string) => (kv.get(k) ?? "").split("_").map(Number);
  const [from, to] = nums("s");
  if (!kv.has("g") || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  const h = nums("h");
  const t = Number(kv.get("t"));
  return {
    inside: list("in"),
    ground: kv.get("g")!,
    on: list("on").flatMap((p) => { const [kind, n] = p.split("*"); return kind && Number(n) > 0 ? [{ kind, n: Number(n) }] : []; }),
    touching: Number.isFinite(t) ? t : 0,
    kickedS: kv.get("k") ? Number(kv.get("k")) : null,
    head: h.length === 3 && h.every(Number.isFinite) ? { turned: h[0]!, min: h[1]!, max: h[2]! } : null,
    from: from!, to: to!,
    motions: list("m"),
  };
};
