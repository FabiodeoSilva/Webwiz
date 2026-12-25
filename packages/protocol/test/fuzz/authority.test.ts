import { describe, it, expect, vi } from "vitest";
import { LocalRoomAuthority, withLatency } from "../../src/authority.js";
import { seededRng } from "../../src/rng.js";
import type { Anchor, Rest, Throw } from "../../src/types.js";
import { campaign, requireInvariant, same, STEPS } from "../../../../tools/fuzz/campaign.js";

const at: Anchor = { kind: "text", block: { fp: 1, occ: 0, sec: 2, ord: 0, quote: "Lead" }, offset: 4 };
const rest: Rest = { on: at };
const kinds = ["grab", "throw", "settle", "release", "heal"] as const;
type Action = { kind: typeof kinds[number]; player: number; obj: number; version: number; arrival: number };
const generate = (seed: number): Action[] => {
  const rng = seededRng(seed);
  const pick = (n: number) => Math.floor(rng() * n);
  return Array.from({ length: STEPS }, () => ({
    kind: kinds[pick(kinds.length)]!, player: pick(2), obj: pick(4),
    version: pick(4), arrival: pick(5),
  }));
};

type Entry = { phase: "home" | "held" | "flying" | "resting"; version: number; grant: number | null };
const home = (): Entry => ({ phase: "home", version: 0, grant: null });

// An independent transition table (rather than accepting the response as truth).
// Version selectors encode current, previous, next, and initial grants;
// resolve at send time so obsolete messages remain obsolete across arrivals.
export const replay = async (_seed: number, actions: readonly Action[]) => {
  const room = new LocalRoomAuthority();
  const model = new Map<number, Entry>();
  const trace: unknown[] = [];
  const players = [room.as("p0"), room.as("p1")];
  const check = () => {
    const expected = [...model.entries()].filter(([, e]) => e.phase !== "home").map(([obj, e]) => ({
      obj: `w:${obj}`, state: e.phase, ownership: e.version,
      ...(e.phase === "held" || e.phase === "flying" ? { owner: `p${e.grant}` } : {}),
      ...(e.phase === "flying" || e.phase === "resting" ? { rest } : {}),
    })).sort((a, b) => a.obj.localeCompare(b.obj));
    const actual = room.snapshot().sort((a, b) => a.obj.localeCompare(b.obj)).map(e => ({
      obj: e.obj, state: e.state, ownership: e.ownership,
      ...(e.owner !== undefined ? { owner: e.owner } : {}), ...(e.rest ? { rest: e.rest } : {}),
    }));
    requireInvariant(same(actual, expected), "5", "room snapshot differs from confirmed ownership model");
    return actual;
  };
  // Issue batches of up to four requests with explicitly chosen arrival order.
  // The captured version is from the last observed state when sending the batch.
  for (let i = 0; i < actions.length; i += 4) {
    const sent = actions.slice(i, i + 4).map((a, order) => {
      const current = model.get(a.obj)?.version ?? 0;
      return { ...a, order, ownership: Math.max(1, [current, current - 1, current + 1, 1][a.version]!) };
    }).sort((a, b) => a.arrival - b.arrival || a.order - b.order);
    for (const a of sent) {
      const old = model.get(a.obj) ?? home();
      let next = { ...old };
      let error: "stale" | "locked" | null = null;
      const busy = old.phase === "held" || old.phase === "flying";
      const current = old.version === a.ownership && old.grant === a.player;
      switch (a.kind) {
        case "grab":
          if (busy && old.grant !== a.player) error = "locked";
          else next = { phase: "held", grant: a.player, version: old.version + 1 };
          break;
        case "throw":
          if (!current || old.phase !== "held") error = "stale";
          else next.phase = "flying";
          break;
        case "settle":
          if (!current || !busy) error = "stale";
          else next.phase = "resting";
          break;
        case "release":
          if (old.phase === "home" && old.grant === a.player && old.version === a.ownership + 1) break;
          if (!current || old.phase === "home") error = "stale";
          else next = { phase: "home", grant: a.player, version: old.version + 1 };
          break;
        case "heal":
          if (busy) error = "locked";
          else if (old.phase === "resting") next = { phase: "home", grant: null, version: old.version + 1 };
          break;
      }
      const client = players[a.player]!;
      const obj = `w:${a.obj}`;
      const msg = { obj, ownership: a.ownership };
      const thrown: Throw = { ...msg, from: { mode: "ground", at, facing: 1 }, launch: { vx: 12, vy: -20 }, keyframes: [], rest, flightMs: 500 };
      const before = check();
      const result = await (a.kind === "grab" ? client.grab({ obj, t: i + a.order }) :
        a.kind === "throw" ? client.throw(thrown) :
        a.kind === "settle" ? client.settle({ ...msg, rest }) :
        a.kind === "release" ? client.release(msg) : client.heal({ obj }));
      if (error) {
        requireInvariant(!result.ok && result.error === error, "5", `expected ${error} for ${a.kind}`);
        requireInvariant(same(before, check()), "4", "rejected request changed room");
      } else {
        requireInvariant(result.ok && result.data.ownership === next.version, "5", `wrong confirmed version for ${a.kind}`);
        if (result.ok && a.kind === "grab") {
          requireInvariant("owner" in result.data && result.data.owner === `p${a.player}` && "obj" in result.data && result.data.obj === obj, "5", "wrong grant subject");
        }
        model.set(a.obj, next);
      }
      trace.push({ result, snapshot: check() });
    }
  }
  return trace;
};

describe("Layer 2: room authority invariant fuzzer", () => {
  it("replays seeded adversarial arrival batches", async () => campaign("authority", generate, replay), 60_000);
  it("releases a stale grant received across a delayed page cancellation", async () => {
    const room = new LocalRoomAuthority();
    vi.useFakeTimers();
    try {
      const client = withLatency(room.as("p0"), { latencyMs: 250, delay: ms => new Promise<void>(resolve => setTimeout(resolve, ms)) });
      const pending = client.grab({ obj: "w:1", t: 0 });
      expect(room.snapshot()).toEqual([]);
      await vi.advanceTimersByTimeAsync(125);
      expect(room.snapshot()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(125);
      const grant = await pending;
    if (!grant.ok) throw new Error("expected grant");
    const newer = await room.as("p0").grab({ obj: "w:1", t: 1 });
    expect(newer.ok).toBe(true);
    expect(await room.as("p0").release({ obj: "w:1", ownership: grant.data.ownership })).toEqual({ ok: false, error: "stale" });
    expect(room.snapshot()[0]?.ownership).toBe(2);
    expect(await room.as("p0").release({ obj: "w:1", ownership: 2 })).toEqual({ ok: true, data: { ownership: 3 } });
    expect(room.snapshot()).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
});
