import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LATENCY_PRESETS_MS,
  LocalRoomAuthority,
  withLatency,
  type Anchor,
  type Rest,
  type RoomAuthority,
} from "../src/index.js";
import {
  CarrySchema,
  CorrectSchema,
  GrabRequestSchema,
  HealSchema,
  SettleSchema,
  ThrowSchema,
} from "../src/schemas/index.js";

const block = { fp: 1, occ: 0, sec: 2, ord: 0, quote: "Lead" };
const at: Anchor = { kind: "text", block, offset: 4 };
const rest: Rest = { on: at };

it("retires only the caller's exact grant, including after settlement", async () => {
  const room = new LocalRoomAuthority();
  const a = room.as("a"), b = room.as("b");
  const obj = "l:p1";
  await a.grab({ obj, t: 0 });
  const grant = { obj, ownership: 1 };
  expect((await a.heal({ obj })).ok).toBe(false);
  expect((await b.release(grant)).ok).toBe(false);
  expect((await a.release(grant)).ok).toBe(true);
  expect((await a.release(grant)).ok).toBe(true);
  expect(room.snapshot()).toEqual([]);
  await a.grab({ obj, t: 1 });
  expect(await a.release(grant)).toEqual({ ok: false, error: "stale" });
  expect(room.snapshot()).toMatchObject([{ state: "held", ownership: 3 }]);
  await a.settle({ obj, ownership: 3, rest });
  expect((await b.release({ obj, ownership: 3 })).ok).toBe(false);
  expect((await a.release({ obj, ownership: 3 })).ok).toBe(true);
  expect(room.snapshot()).toEqual([]);
});

describe("room messages (ADR-002)", () => {
  it("accept well-formed messages", () => {
    expect(GrabRequestSchema.safeParse({ obj: "h:1", t: 1000 }).success).toBe(true);
    expect(CarrySchema.safeParse({ obj: "h:1", ownership: 1, pos: { mode: "air", ref: at, dx: 0, dy: -1, vx: 0, vy: 0 } }).success).toBe(true);
    expect(
      ThrowSchema.safeParse({
        obj: "h:1",
        ownership: 1,
        from: { mode: "ground", at, facing: 1 },
        launch: { vx: 12, vy: -20 },
        keyframes: [{ at, t: 250, kind: "bounce" }],
        rest,
        flightMs: 900,
      }).success,
    ).toBe(true);
    expect(CorrectSchema.safeParse({ obj: "h:1", ownership: 1, keyframes: [], rest }).success).toBe(true);
    expect(SettleSchema.safeParse({ obj: "h:1", ownership: 1, rest }).success).toBe(true);
    expect(HealSchema.safeParse({ obj: "h:1" }).success).toBe(true);
  });

  it("reject bad IDs, ownership numbers and ground positions while carrying", () => {
    expect(GrabRequestSchema.safeParse({ obj: "has space", t: 0 }).success).toBe(false);
    expect(SettleSchema.safeParse({ obj: "h:1", ownership: 0, rest }).success).toBe(false);
    expect(CarrySchema.safeParse({ obj: "h:1", ownership: 1, pos: { mode: "ground", at, facing: 1 } }).success).toBe(false);
  });
});

describe("LocalRoomAuthority: the object state machine", () => {
  let room: LocalRoomAuthority;
  let me: RoomAuthority;
  let bot: RoomAuthority;
  beforeEach(() => {
    room = new LocalRoomAuthority();
    me = room.as("local");
    bot = room.as("bot-1");
  });

  it("grants a grab on an object at home and bumps its ownership number", async () => {
    expect(await me.grab({ obj: "h:1", t: 0 })).toEqual({ ok: true, data: { obj: "h:1", owner: "local", ownership: 1 } });
    expect(room.snapshot()).toEqual([{ obj: "h:1", state: "held", owner: "local", ownership: 1 }]);
  });

  it("refuses a grab on an object someone else holds", async () => {
    await me.grab({ obj: "h:1", t: 0 });
    expect(await bot.grab({ obj: "h:1", t: 1 })).toEqual({ ok: false, error: "locked" });
  });

  it("gives a contested grab to whoever arrives first", async () => {
    const [a, b] = await Promise.all([bot.grab({ obj: "h:1", t: 5 }), me.grab({ obj: "h:1", t: 3 })]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: "locked" });
  });

  it("walks home → held → flying → resting → held by a new owner → resting → home", async () => {
    await me.grab({ obj: "h:1", t: 0 });
    expect(await me.throw({ obj: "h:1", ownership: 1, from: { mode: "ground", at, facing: 1 }, launch: { vx: 1, vy: -1 }, keyframes: [], rest, flightMs: 500 })).toEqual({
      ok: true,
      data: { ownership: 1 },
    });
    expect(room.snapshot()[0]?.state).toBe("flying");
    expect(await me.settle({ obj: "h:1", ownership: 1, rest })).toEqual({ ok: true, data: { ownership: 1 } });
    expect(room.snapshot()).toEqual([{ obj: "h:1", state: "resting", ownership: 1, rest }]);

    expect(await bot.grab({ obj: "h:1", t: 9 })).toEqual({ ok: true, data: { obj: "h:1", owner: "bot-1", ownership: 2 } });
    expect(await bot.settle({ obj: "h:1", ownership: 2, rest })).toEqual({ ok: true, data: { ownership: 2 } });
    expect(await me.heal({ obj: "h:1" })).toEqual({ ok: true, data: { ownership: 3 } });
    expect(room.snapshot()).toEqual([]);
  });

  it("lets the holder drop an object without throwing it", async () => {
    await me.grab({ obj: "w:7", t: 0 });
    expect(await me.settle({ obj: "w:7", ownership: 1, rest })).toEqual({ ok: true, data: { ownership: 1 } });
  });

  it("drops stale messages from an old owner", async () => {
    await me.grab({ obj: "h:1", t: 0 });
    await me.settle({ obj: "h:1", ownership: 1, rest });
    await bot.grab({ obj: "h:1", t: 1 }); // ownership 2
    expect(await me.settle({ obj: "h:1", ownership: 1, rest })).toEqual({ ok: false, error: "stale" });
    expect(await me.settle({ obj: "h:1", ownership: 2, rest })).toEqual({ ok: false, error: "stale" }); // right number, wrong owner
  });

  it("rejects throws and settles for objects nobody holds", async () => {
    expect(await me.settle({ obj: "h:9", ownership: 1, rest })).toEqual({ ok: false, error: "stale" });
    await me.grab({ obj: "h:1", t: 0 });
    await me.settle({ obj: "h:1", ownership: 1, rest });
    expect(await me.throw({ obj: "h:1", ownership: 1, from: { mode: "ground", at, facing: 1 }, launch: { vx: 0, vy: 0 }, keyframes: [], rest, flightMs: 0 })).toEqual({
      ok: false,
      error: "stale",
    });
  });

  it("won't heal an object while it's held, and healing at home is a no-op", async () => {
    expect(await me.heal({ obj: "h:2" })).toEqual({ ok: true, data: { ownership: 0 } });
    await me.grab({ obj: "h:2", t: 0 });
    expect(await bot.heal({ obj: "h:2" })).toEqual({ ok: false, error: "locked" });
  });

  it("validates every message like a server would", async () => {
    expect(await me.grab({ obj: "not ok", t: 0 })).toEqual({ ok: false, error: "invalid" });
    expect(await me.settle({ obj: "h:1", ownership: 1, rest: { margin: "top" } } as never)).toEqual({ ok: false, error: "invalid" });
  });

  it("answers asynchronously even without latency", async () => {
    let settled = false;
    const reply = me.grab({ obj: "h:1", t: 0 }).then(() => (settled = true));
    expect(settled).toBe(false);
    await reply;
    expect(settled).toBe(true);
  });

  it("rejects player IDs that aren't tokens", () => {
    expect(() => room.as("two words")).toThrow();
  });
});

describe("withLatency (ADR-011)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  it("offers 0, 100 and 250 ms", () => {
    expect([...LATENCY_PRESETS_MS]).toEqual([0, 100, 250]);
  });

  it("delays each reply by the whole latency, deciding halfway", async () => {
    const room = new LocalRoomAuthority();
    const me = withLatency(room.as("local"), { latencyMs: 250, delay });
    let reply: unknown;
    void me.grab({ obj: "h:1", t: 0 }).then((r) => (reply = r));

    await vi.advanceTimersByTimeAsync(124);
    expect(room.snapshot()).toEqual([]); // the request hasn't arrived yet
    await vi.advanceTimersByTimeAsync(1);
    expect(room.snapshot()).toHaveLength(1); // decided at 125 ms
    expect(reply).toBeUndefined();
    await vi.advanceTimersByTimeAsync(124);
    expect(reply).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(reply).toEqual({ ok: true, data: { obj: "h:1", owner: "local", ownership: 1 } });
  });

  it("adds jitter from the seeded generator it's given", async () => {
    const room = new LocalRoomAuthority();
    const me = withLatency(room.as("local"), { latencyMs: 100, jitterMs: 40, rng: () => 0.5, delay });
    let reply: unknown;
    void me.grab({ obj: "h:1", t: 0 }).then((r) => (reply = r));
    await vi.advanceTimersByTimeAsync(139); // each leg: 50 + 0.5 × 40 = 70 ms
    expect(reply).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(reply).toBeDefined();
  });

  it("passes calls straight through at 0 ms, without touching the delay", async () => {
    const spy = vi.fn(delay);
    const me = withLatency(new LocalRoomAuthority().as("local"), { latencyMs: 0, delay: spy });
    expect((await me.grab({ obj: "h:1", t: 0 })).ok).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("wraps authorities written as classes, whose methods live on the prototype", async () => {
    class Store {
      calls = 0;
      async getInventory() {
        this.calls++;
        return { ok: true as const, data: { rev: 1, items: [] } };
      }
    }
    const store = new Store();
    const slow = withLatency(store, { latencyMs: 100, delay });
    let reply: unknown;
    void slow.getInventory().then((r) => (reply = r));
    await vi.advanceTimersByTimeAsync(99);
    expect(reply).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(reply).toEqual({ ok: true, data: { rev: 1, items: [] } });
    expect(store.calls).toBe(1); // called with the instance as `this`
  });

  it("refuses jitter without a generator", () => {
    expect(() => withLatency(new LocalRoomAuthority().as("local"), { latencyMs: 100, jitterMs: 10, delay })).toThrow();
  });
});
