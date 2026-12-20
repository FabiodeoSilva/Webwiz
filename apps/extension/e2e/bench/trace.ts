// Chrome trace is a separate pass, never overlapped with FPS or draw-time
// samples. Event durations are not summed into a wall-clock frame: threads overlap.
import type { CDPSession } from "@playwright/test";
import { summarize, type Summary } from "./debris-tape";

type TraceEvent = { name: string; ts?: number; dur?: number; pid?: number; tid?: number; args?: { beginData?: { stackTrace?: { url?: string }[] } } };
export type TraceReport = { events: Record<string, Summary | null>; forcedLayoutsInDraw: number; drawSpans: number; gameForcedLayouts: number };
export const captureTrace = async (cdp: CDPSession, work: () => Promise<void>): Promise<TraceEvent[]> => {
  const events: TraceEvent[] = [];
  const collect = (e: { value: unknown[] }) => events.push(...e.value as TraceEvent[]);
  cdp.on("Tracing.dataCollected", collect);
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.stack,blink.user_timing,disabled-by-default-devtools.timeline.layers", transferMode: "ReportEvents" });
  try { await work(); }
  finally {
    const done = new Promise<void>((resolve) => cdp.once("Tracing.tracingComplete", () => resolve()));
    await cdp.send("Tracing.end");
    await done;
    cdp.off("Tracing.dataCollected", collect);
  }
  return events;
};
export const traceReport = (events: readonly TraceEvent[], mode: "renderer" | "game"): TraceReport => {
  const spans: { start: number; end: number; pid?: number; tid?: number }[] = [];
  let start: TraceEvent | undefined;
  for (const e of [...events].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0))) {
    if (e.name === "ww-debris-draw-start") start = e;
    if (e.name === "ww-debris-draw-end" && start?.ts !== undefined && e.ts !== undefined) { spans.push({ start: start.ts, end: e.ts, ...(start.pid !== undefined ? { pid: start.pid } : {}), ...(start.tid !== undefined ? { tid: start.tid } : {}) }); start = undefined; }
  }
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
    gameForcedLayouts: layout.filter((e) => e.args?.beginData?.stackTrace?.some((f) => f.url?.endsWith("/game.js"))).length,
  };
};
