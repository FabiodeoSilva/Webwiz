// The authority sees requests in arrival order; render cadence and wall-clock time are not inputs.
// Record delivery times separately from decisions. Replay the same controlled schedule with real guards.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalRoomAuthority, withLatency, type LatencyMs } from "../src/authority.js";
import { seededRng } from "../src/rng.js";
import type { Anchor, Rest, Throw } from "../src/types.js";

const at: Anchor = { kind: "text", block: { fp: 1, occ: 0, sec: 2, ord: 0, quote: "Lead" }, offset: 4 };
const rest: Rest = { on: at };
const obj = "w:7";
const throwMsg: Throw = { obj, ownership: 1, from: { mode: "ground", at, facing: 1 }, launch: { vx: 12, vy: -20 }, keyframes: [], rest, flightMs: 500 };

const replay = async (latencyMs: LatencyMs, jitterMs: number, seed: number, reverse = false) => {
  const room = new LocalRoomAuthority();
  const start = Date.now();
  const rng = seededRng(seed);
  const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const a = withLatency(room.as("alice"), { latencyMs, jitterMs, rng, delay });
  const b = withLatency(room.as("bob"), { latencyMs, jitterMs, rng, delay });
  const replies: { label: string; ms: number; result: unknown }[] = [];
  const checkpoints: { label: string; state: ReturnType<LocalRoomAuthority["snapshot"]> }[] = [];
  const pending: Promise<void>[] = [];
  const send = (label: string, request: Promise<unknown>) => {
    pending.push(request.then(result => { replies.push({ label, ms: Date.now() - start, result: structuredClone(result) }); }));
  };
  const checkpoint = async (label: string) => {
    // A 250-ms round trip plus two legs of at most 8-ms jitter fits comfortably.
    await vi.advanceTimersByTimeAsync(300);
    await Promise.all(pending.splice(0));
    checkpoints.push({ label, state: structuredClone(room.snapshot()) });
  };
  const first = reverse ? b : a, second = reverse ? a : b;
  send("first grab", first.grab({ obj, t: 0 }));
  await vi.advanceTimersByTimeAsync(20); // both are outstanding under 250-ms latency; order beats jitter
  send("contested grab", second.grab({ obj, t: 20 }));
  await checkpoint("contested");
  send("wrong owner throw", second.throw(throwMsg)); await checkpoint("wrong owner");
  send("throw", first.throw(throwMsg)); await checkpoint("flying");
  send("heal in flight", second.heal({ obj })); await checkpoint("locked heal");
  send("settle", first.settle({ obj, ownership: 1, rest })); await checkpoint("resting");
  send("second owner grab", second.grab({ obj, t: 1 })); await checkpoint("transferred");
  send("stale settle", first.settle({ obj, ownership: 1, rest })); await checkpoint("stale");
  send("new owner settle", second.settle({ obj, ownership: 2, rest })); await checkpoint("new resting");
  send("heal", first.heal({ obj })); await checkpoint("home");
  send("grab after heal", first.grab({ obj, t: 2 })); await checkpoint("regrabbed");
  send("ABA old throw", first.throw(throwMsg)); await checkpoint("ABA rejected");
  send("invalid", first.grab({ obj: "not valid", t: 3 })); await checkpoint("invalid rejected");
  return { replies, checkpoints };
};

describe("ownership replay with real arrival-order authority", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("reproduces decisions, delivery order, ownership versions and snapshots, with seeded jitter", async () => {
    const result = await replay(250, 8, 17);
    expect(await replay(250, 8, 17)).toEqual(result);
    expect(result.replies.map(r => [r.label, r.result])).toEqual([
      ["first grab", { ok: true, data: { obj, owner: "alice", ownership: 1 } }],
      ["contested grab", { ok: false, error: "locked" }],
      ["wrong owner throw", { ok: false, error: "stale" }],
      ["throw", { ok: true, data: { ownership: 1 } }],
      ["heal in flight", { ok: false, error: "locked" }],
      ["settle", { ok: true, data: { ownership: 1 } }],
      ["second owner grab", { ok: true, data: { obj, owner: "bob", ownership: 2 } }],
      ["stale settle", { ok: false, error: "stale" }],
      ["new owner settle", { ok: true, data: { ownership: 2 } }],
      ["heal", { ok: true, data: { ownership: 3 } }],
      ["grab after heal", { ok: true, data: { obj, owner: "alice", ownership: 4 } }],
      ["ABA old throw", { ok: false, error: "stale" }],
      ["invalid", { ok: false, error: "invalid" }],
    ]);
    const states = result.checkpoints.map(c => c.state);
    expect(states[2]).toEqual([{ obj, owner: "alice", state: "flying", ownership: 1, rest }]);
    expect(states[5]).toEqual([{ obj, owner: "bob", state: "held", ownership: 2 }]);
    expect(states[8]).toEqual([]);
    expect(states[9]).toEqual([{ obj, owner: "alice", state: "held", ownership: 4 }]);
    expect(states[10]).toEqual(states[9]);
    expect(states[11]).toEqual(states[9]);
    expect(result.replies[0]!.ms).toBeGreaterThanOrEqual(250);
  });
  it("preserves logical outcomes across 0 and 250 ms when arrival order is preserved", async () => {
    const local = await replay(0, 0, 17);
    const delayed = await replay(250, 8, 17);
    const logical = (r: Awaited<ReturnType<typeof replay>>) => ({ checkpoints: r.checkpoints, replies: r.replies.map(({ label, result }) => ({ label, result })) });
    expect(logical(delayed)).toEqual(logical(local));
    expect(delayed.replies[0]!.ms).toBeGreaterThan(local.replies[0]!.ms);
  });
  it("does not incorrectly require equal outcomes when competing arrivals are reversed", async () => {
    const reversed = await replay(250, 8, 17, true);
    expect(reversed.checkpoints[0]!.state).toEqual([{ obj, owner: "bob", state: "held", ownership: 1 }]);
    expect(reversed.checkpoints[9]!.state).toEqual([{ obj, owner: "bob", state: "held", ownership: 4 }]);
  });
});
