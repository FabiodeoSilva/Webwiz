// Test-only streaming summary. The trace gate needs the marker, GC counts and
// layouts attributed to our actual game.js, not every V8/timeline event in RAM.
// Keep exact timestamps through out-of-order chunks and fail closed on overflow.
type Frame = { url?: string; functionName?: string; lineNumber?: number; columnNumber?: number };
export type TraceEvent = {
  name?: string;
  ts?: number;
  args?: { beginData?: { stackTrace?: Frame[] }; data?: { stackTrace?: Frame[] } };
};
export const TRACE_CANDIDATE_CAP = 4096;
export const CONTROL_START = "webwiz-layout-control-start";
export const CONTROL_END = "webwiz-layout-control-end";
export const PLAY_MARK = "webwiz-play-check";

export const createTraceSummary = (gameUrl: string) => {
  let minor = 0, major = 0, invalid = 0, overflow = 0;
  const markers = new Map<string, number>();
  const layouts: { ts: number; stack: Frame[] }[] = [];
  const fromGame = (url: string | undefined) =>
    url === gameUrl || url?.startsWith(gameUrl + "?") || url?.startsWith(gameUrl + "#");
  return {
    ingest(events: readonly TraceEvent[]) {
      for (const event of events) {
        if (event.name === "MinorGC") minor++;
        if (event.name === "MajorGC") major++;
        if (event.name === CONTROL_START || event.name === CONTROL_END || event.name === PLAY_MARK) {
          if (typeof event.ts === "number" && Number.isFinite(event.ts))
            markers.set(event.name, Math.min(markers.get(event.name) ?? Infinity, event.ts));
        }
        if (event.name !== "Layout") continue;
        const begin = event.args?.beginData?.stackTrace ?? [];
        const data = event.args?.data?.stackTrace ?? [];
        const stack = begin.some(frame => fromGame(frame.url)) ? begin : data;
        if (!stack.some(frame => fromGame(frame.url))) continue;
        if (typeof event.ts !== "number" || !Number.isFinite(event.ts)) { invalid++; continue; }
        if (layouts.length >= TRACE_CANDIDATE_CAP) { overflow++; continue; }
        // Bounded diagnostic stack only; attribution was checked on the full stack.
        layouts.push({ ts: event.ts, stack: stack.slice(0, 8) });
      }
    },
    result() {
      const start = markers.get(CONTROL_START) ?? 0;
      const end = markers.get(CONTROL_END) ?? 0;
      const from = markers.get(PLAY_MARK) ?? 0;
      const markerOrder = start > 0 && end > start && from >= end;
      const planted = markerOrder ? layouts.filter(x => x.ts >= start && x.ts < end).length : 0;
      const forced = from > 0 ? layouts.filter(x => x.ts >= from) : [];
      return { minor, major, invalid, overflow, start, end, from, markerOrder, planted, forced: forced.length, samples: forced.slice(0, 8), retained: layouts.length };
    },
  };
};
