// Records a ghost run (spike S12; ADR-021, decision 8): the wizard's positions at
// 10 Hz as ADR-001 wire updates against the run's block table, and props' room
// messages (ADR-002) as they were confirmed. The run is the multiplayer format,
// kept on the device: the game sends it to the service worker when it ends.
//
// The run's size is counted as it grows, exactly as ghostBytes measures it, and
// recording stops at the 64 KB cap: a replay keeps its start rather than its end.
// A tick with no position (the wizard off every block), or one missed in a stall,
// repeats the last one, so a frame's index stays its time and nothing is backdated.
// The run starts at the first position.
import {
  blockOfPos,
  createBlockTable,
  encodeUpdate,
  GHOST_FRAME_MS,
  GHOST_VERSION,
  MAX_GHOST_BYTES,
  MAX_GHOST_EVENTS,
  packFrames,
  toBase64,
  toWire,
  utf8Length,
  type GhostEvent,
  type GhostRun,
  type PageRef,
  type GhostPos,
  type WirePos,
} from "@webwiz/protocol";

type EventBody = GhostEvent extends infer E ? (E extends GhostEvent ? Omit<E, "t"> : never) : never;

export type GhostRecorderOptions = { page: PageRef; widthPx: number; recordedAt: number; maxBytes?: number };

const base64Length = (bytes: number): number => 4 * Math.ceil(bytes / 3);

export const createGhostRecorder = (o: GhostRecorderOptions) => {
  const maxBytes = o.maxBytes ?? MAX_GHOST_BYTES;
  const table = createBlockTable();
  const frames: WirePos[] = [];
  const events: GhostEvent[] = [];
  const skeleton: GhostRun = { v: GHOST_VERSION, page: o.page, recordedAt: o.recordedAt, widthPx: o.widthPx, blocks: [], frames: "", events: [] };
  const fixed = utf8Length(JSON.stringify(skeleton));
  let blockBytes = 0;
  let frameBytes = 0;
  let eventBytes = 0;
  let start: number | null = null;
  let last: WirePos | null = null;
  let full = false;

  const listBytes = (sum: number, n: number) => sum + Math.max(0, n - 1); // the commas between items
  const total = (b = blockBytes, nb = table.blocks.length, f = frameBytes, e = eventBytes, ne = events.length) =>
    fixed + listBytes(b, nb) + base64Length(f) + listBytes(e, ne);

  /** The wire update for `pos`, adding its block if it fits; null if it doesn't or breaks the wire rules. */
  const wireOf = (pos: GhostPos): { wire: WirePos; cost: { block: number; frame: number } } | null => {
    const block = blockOfPos(pos);
    const known = table.find(block);
    const id = known ?? table.blocks.length;
    let wire: WirePos;
    let frame: number;
    try {
      wire = toWire(pos, id);
      frame = encodeUpdate(wire).length;
    } catch {
      return null; // beyond the re-anchor limit or the speed cap: not a position the wire can carry
    }
    return { wire, cost: { block: known === undefined ? utf8Length(JSON.stringify(block)) : -1, frame } };
  };

  const pushFrame = (pos: GhostPos | null): boolean => {
    let wire = last;
    let blockCost = -1;
    let frameCost = last ? encodeUpdate(last).length : 0;
    if (pos) {
      const w = wireOf(pos);
      if (w) {
        wire = w.wire;
        blockCost = w.cost.block;
        frameCost = w.cost.frame;
      }
    }
    if (!wire) return false;
    const nb = table.blocks.length + (blockCost >= 0 ? 1 : 0);
    if (total(blockBytes + Math.max(0, blockCost), nb, frameBytes + frameCost) > maxBytes || nb > 0xffff) {
      full = true;
      return false;
    }
    if (blockCost >= 0) {
      table.idOf(blockOfPos(pos!));
      blockBytes += blockCost;
    }
    frames.push(wire);
    frameBytes += frameCost;
    last = wire;
    return true;
  };

  return {
    /** The run reached the cap: nothing more is added. */
    get full() {
      return full;
    },
    /** Whether a position at `t` (ms, any clock) would add a frame. */
    due(t: number): boolean {
      return !full && (start === null || t - start >= frames.length * GHOST_FRAME_MS);
    },
    /**
     * The wizard's position at `t`, or null when it hangs on no block: fills every tick up to `t`.
     * Ticks missed in a stall hold the last observed position (sample-and-hold, R5); only the
     * last tick, the one `t` falls in, takes `pos`, so a ghost never arrives before he did.
     */
    position(t: number, pos: GhostPos | null): void {
      if (full) return;
      if (start === null) {
        if (!pos || !wireOf(pos)) return;
        start = t;
      }
      while (!full && t - start >= frames.length * GHOST_FRAME_MS) {
        const seenNow = t - start < (frames.length + 1) * GHOST_FRAME_MS;
        if (!pushFrame(seenNow ? pos : null)) break;
      }
    },
    /** A confirmed room message at `t` (same clock); before the first position it's dropped. */
    event(t: number, body: EventBody): void {
      if (full || start === null) return;
      const e = { t: Math.max(0, Math.round(t - start)), ...body } as GhostEvent;
      const cost = utf8Length(JSON.stringify(e));
      if (events.length >= MAX_GHOST_EVENTS || total(blockBytes, table.blocks.length, frameBytes, eventBytes + cost, events.length + 1) > maxBytes) {
        full = true;
        return;
      }
      events.push(e);
      eventBytes += cost;
    },
    /** Positions recorded so far. */
    frames: (): number => frames.length,
    /** The size of the run so far, as ghostBytes will measure it. */
    bytes: (): number => total(),
    /** The run so far, events in time order; null before the first position. */
    run(): GhostRun | null {
      if (start === null) return null;
      return { ...skeleton, blocks: [...table.blocks], frames: toBase64(packFrames(frames)), events: [...events].sort((a, b) => a.t - b.t) };
    },
  };
};

export type GhostRecorder = ReturnType<typeof createGhostRecorder>;
