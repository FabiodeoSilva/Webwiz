// Chrome trace is a separate pass, never overlapped with FPS or draw-time
// samples. Event durations are not summed into a wall-clock frame: threads overlap.
import type { CDPSession } from "@playwright/test";
import { summarize, type Summary } from "./debris-tape";

type TraceEvent = { name: string; ts?: number; dur?: number; pid?: number; tid?: number; args?: { beginData?: { stackTrace?: { url?: string }[] }; data?: { stackTrace?: { url?: string }[] } } };
export type TraceReport = { events: Record<string, Summary | null>; forcedLayoutsInDraw: number; drawSpans: number; drawFrameIds: number[]; invalidDrawFrames: number[]; gameForcedLayouts: number };
export const captureTrace = async (cdp: CDPSession, work: () => Promise<void>): Promise<TraceEvent[]> => {
  const events: TraceEvent[] = [];
  const collect = (e: { value: unknown[] }) => events.push(...e.value as TraceEvent[]);
  cdp.on("Tracing.dataCollected", collect);
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.stack,blink.user_timing,disabled-by-default-devtools.timeline.layers", transferMode: "ReportEvents" });
  try { await work(); }
  finally {
    const done = new Promise<void>((resolve, reject) => cdp.once("Tracing.tracingComplete", (e) => e.dataLossOccurred ? reject(new Error("Chromium dropped trace events")) : resolve()));
    await cdp.send("Tracing.end");
    try { await done; } finally { cdp.off("Tracing.dataCollected", collect); }
  }
  return events;
};
export const traceReport = (events: readonly TraceEvent[], mode: "renderer" | "game"): TraceReport => {
  // CDP can deliver marks across batches and timestamps can tie. Pair by explicit
  // frame ID, not event sort order; an absent or duplicate mark is not evidence.
  const marks = new Map<number, { start: TraceEvent[]; end: TraceEvent[] }>();
  for (const e of events) {
    const match = /^ww-debris-draw-(start|end):(\d+)$/.exec(e.name);
    if (!match) continue;
    const id = Number(match[2]);
    const pair = marks.get(id) ?? { start: [], end: [] };
    (match[1] === "start" ? pair.start : pair.end).push(e);
    marks.set(id, pair);
  }
  const spans: { id: number; start: number; end: number; pid: number; tid: number }[] = [];
  const invalidDrawFrames: number[] = [];
  for (const [id, pair] of marks) {
    const a = pair.start[0], b = pair.end[0];
    if (pair.start.length !== 1 || pair.end.length !== 1 || !a || !b || a.ts === undefined || b.ts === undefined ||
        a.pid === undefined || a.tid === undefined || a.pid !== b.pid || a.tid !== b.tid || a.ts > b.ts) {
      invalidDrawFrames.push(id);
      continue;
    }
    spans.push({ id, start: a.ts, end: b.ts, pid: a.pid, tid: a.tid });
  }
  spans.sort((a, b) => a.start - b.start || a.id - b.id);
  const gameStart = events.find((e) => e.name === "ww-debris-game-trace")?.ts;
  if (mode === "game" && gameStart === undefined) throw new Error("missing game trace marker");
  if (mode === "renderer" && spans.length === 0) throw new Error("missing renderer trace markers");
  const rangeStart = mode === "renderer" ? spans[0]!.start : gameStart!;
  const rangeEnd = mode === "renderer" ? spans.at(-1)!.end : Infinity;
  const measured = events.filter((e) => e.ts !== undefined && e.ts >= rangeStart && e.ts <= rangeEnd);
  const stats: TraceReport["events"] = {};
  for (const name of ["Layout", "UpdateLayoutTree", "Paint", "RasterTask"]) {
    const samples = measured.filter((e) => e.name === name && typeof e.dur === "number" && e.dur >= 0).map((e) => e.dur! / 1000);
    stats[name] = samples.length ? summarize(samples) : null;
  }
  const layout = measured.filter((e) => e.name === "Layout");
  return {
    events: stats,
    forcedLayoutsInDraw: layout.filter((e) => spans.some((s) => e.ts! >= s.start && e.ts! <= s.end && e.pid === s.pid && e.tid === s.tid)).length,
    drawSpans: spans.length,
    drawFrameIds: spans.map((s) => s.id).sort((a, b) => a - b),
    invalidDrawFrames: invalidDrawFrames.sort((a, b) => a - b),
    gameForcedLayouts: layout.filter((e) => [...(e.args?.beginData?.stackTrace ?? []), ...(e.args?.data?.stackTrace ?? [])].some((f) => f.url?.endsWith("/game.js"))).length,
  };
};
