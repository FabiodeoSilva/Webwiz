// R1 (external review 2026-12-30, findings 1 and 5; triage rulings): the game's store
// session against the worker's real decision (`decideOp`) over a record in memory,
// with faults injected around it. Each reply is held in a deferred promise, so the
// order is exact; time is a fake clock. Every failure case has a passing control.
//
// - `internal` is no answer: the same ns, seq and payload are asked again, 3 tries in
//   all with back-off. Past that, or on any `gap`, the session suspends and asks for
//   a fresh claim; `invalid` stays final.
// - `dispose` settles every caller once, as `cancelled`; `idle()` too.
import { describe, expect, it } from "vitest";
import { decideOp, type Inventory, type Item, type OpPayload, type StoreRecord } from "@webwiz/protocol";
import { createStoreSession, RETRY_MS, STORE_TRIES } from "../lib/store-session";

const NS_A = "11111111-1111-4111-8111-111111111111";
const NS_B = "22222222-2222-4222-8222-222222222222";
const item = (id: string): Item => ({
  id,
  snapshot: { kind: "word", text: id, role: "body", w: 3, h: 1 },
  held: false,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
});
const add = (id: string, expectedRev: number): OpPayload => ({ kind: "add", item: item(id), expectedRev });
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

/** What the worker does with the next store.op: decide and answer, or fail around the write. */
type Fault = "none" | "before-write" | "after-write" | "malformed";

const setup = () => {
  let record: StoreRecord = { rev: 0, items: [], ops: [], hw: {} };
  let holderNs: string | null = NS_A;
  const faults: Fault[] = [];
  /** Requests waiting for the test to let the worker answer them, in order. */
  const held: { request: Record<string, unknown>; release(): void }[] = [];
  let hold = false;
  const sent: Record<string, unknown>[] = [];
  const handle = (request: Record<string, unknown>): unknown => {
    if (request["t"] === "inventory.get") return { ok: true, data: { rev: record.rev, items: record.items } as Inventory };
    const fault = faults.shift() ?? "none";
    if (fault === "malformed") return { ok: false, error: "invalid" };
    if (fault === "before-write") return { ok: false, error: "internal" }; // storage threw: nothing written
    const decision = decideOp(record, holderNs, { ns: request["ns"] as string, seq: request["seq"] as number, payload: request["payload"] as OpPayload });
    if (decision.write) record = decision.write;
    if (fault === "after-write") return { ok: false, error: "internal" }; // written, the answer lost
    return { ok: true, data: decision.reply };
  };
  const ask = (raw: unknown) => {
    const request = raw as Record<string, unknown>;
    sent.push(request);
    if (!hold) return Promise.resolve(handle(request));
    return new Promise<unknown>((resolve) => held.push({ request, release: () => resolve(handle(request)) }));
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock = {
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id: unknown) => void timers.delete(id as number),
  };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
      await flush();
    }
    now = end;
  };
  const seen = { suspended: 0, rejected: [] as string[], states: [] as number[] };
  const session = createStoreSession(ask, clock, {
    suspended: () => seen.suspended++,
    rejected: (s) => seen.rejected.push(s),
    state: (v) => seen.states.push(v.rev),
  });
  session.setNamespace(NS_A);
  const ops = () => sent.filter((r) => r["t"] === "store.op");
  /** The worker gives a fresh claim (game.resume): a new namespace it admits. */
  const renew = (next: string) => {
    holderNs = next;
    session.setNamespace(next);
  };
  return {
    session, faults, ops, advance, seen, renew,
    record: () => record,
    hold: (on: boolean) => (hold = on),
    held,
  };
};

describe("store recovery (R1, external review finding 1)", () => {
  it("control: with no faults, operations commit in order and the next one is admitted", async () => {
    const t = setup();
    expect((await t.session.submit(add("a", 0))).status).toBe("ok");
    expect((await t.session.submit(add("b", 1))).status).toBe("ok");
    expect(t.record().items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(t.seen.suspended).toBe(0);
  });

  it("a failure before the write is asked again with the same ns, seq and payload, and commits once", async () => {
    const t = setup();
    t.faults.push("before-write");
    const done = t.session.submit(add("a", 0));
    await flush();
    expect(t.ops()).toHaveLength(1);
    await t.advance(RETRY_MS);
    expect((await done).status).toBe("ok");
    expect(t.ops().map((r) => [r["ns"], r["seq"]])).toEqual([[NS_A, 1], [NS_A, 1]]);
    expect(t.ops()[1]!["payload"]).toEqual(t.ops()[0]!["payload"]);
    expect(t.record().items.map((i) => i.id)).toEqual(["a"]);
    // The next valid operation goes through, with no reload and no new claim.
    expect((await t.session.submit(add("b", 1))).status).toBe("ok");
    expect(t.ops().at(-1)).toMatchObject({ ns: NS_A, seq: 2 });
    expect(t.seen.suspended).toBe(0);
  });

  it("a lost answer after the write is asked again and answered from the worker's record: one durable effect", async () => {
    const t = setup();
    t.faults.push("after-write");
    const done = t.session.submit(add("a", 0));
    await flush();
    expect(t.record().rev).toBe(1); // written
    await t.advance(RETRY_MS);
    expect(await done).toMatchObject({ status: "ok", reply: { seq: 1, committedRev: 1 } });
    expect(t.record().rev).toBe(1); // and not again
    expect(t.record().items).toHaveLength(1);
    expect((await t.session.submit(add("b", 1))).status).toBe("ok");
  });

  it("retries back off: the second retry waits twice as long as the first", async () => {
    const t = setup();
    t.faults.push("before-write", "before-write");
    void t.session.submit(add("a", 0));
    await flush();
    await t.advance(RETRY_MS);
    expect(t.ops()).toHaveLength(2);
    await t.advance(RETRY_MS);
    expect(t.ops()).toHaveLength(2); // not yet
    await t.advance(RETRY_MS);
    expect(t.ops()).toHaveLength(3);
  });

  it(`after ${STORE_TRIES} tries the session suspends and asks for a fresh claim; then a valid operation commits without a reload`, async () => {
    const t = setup();
    t.faults.push(...Array<Fault>(STORE_TRIES).fill("before-write"));
    const a = t.session.submit(add("a", 0));
    const b = t.session.submit(add("b", 0)); // waiting behind it
    await flush();
    await t.advance(RETRY_MS * 8);
    expect(t.ops()).toHaveLength(STORE_TRIES); // bounded
    expect((await a).status).toBe("expired"); // commit unknown: the read says what's true
    expect(t.seen.suspended).toBe(1);
    // Suspended: nothing else is sent until the claim is renewed.
    await t.advance(RETRY_MS * 8);
    expect(t.ops()).toHaveLength(STORE_TRIES);
    t.renew(NS_B);
    expect((await b).status).toBe("superseded"); // never sent (H1-C01)
    await flush();
    const c = t.session.submit(add("c", 0));
    expect((await c).status).toBe("ok");
    expect(t.ops().at(-1)).toMatchObject({ ns: NS_B, seq: 1 });
    expect(t.record().items.map((i) => i.id)).toEqual(["c"]);
  });

  it("a gap suspends at once and asks for a fresh claim (control above: no gap, no suspension)", async () => {
    const t = setup();
    expect((await t.session.submit(add("a", 0))).status).toBe("ok");
    // The worker's mark for this namespace goes back (its write of seq 1 lost): it expects
    // 1 again, and the session's 2 is a gap that no read can fill.
    t.record().hw[NS_A] = 0;
    const b = await t.session.submit(add("b", 1));
    expect(b.status).toBe("gap");
    expect(t.seen.suspended).toBe(1);
    // Suspended: an operation now waits, unsent, until the claim is renewed.
    const sentBefore = t.ops().length;
    const waits = t.session.submit(add("w", 1));
    await t.advance(RETRY_MS * 8);
    expect(t.ops()).toHaveLength(sentBefore);
    t.renew(NS_B);
    expect((await waits).status).toBe("superseded");
    await flush();
    expect((await t.session.submit(add("b", 1))).status).toBe("ok");
    expect(t.seen.suspended).toBe(1);
  });

  it("invalid stays final: never asked again, never suspends", async () => {
    const t = setup();
    t.faults.push("malformed");
    expect((await t.session.submit(add("a", 0))).status).toBe("invalid");
    await t.advance(RETRY_MS * 8);
    expect(t.ops()).toHaveLength(1);
    expect(t.seen.suspended).toBe(0);
    expect((await t.session.submit(add("b", 0))).status).toBe("ok");
  });
});

describe("store disposal (R1, external review finding 5)", () => {
  it("control: idle resolves 'idle' once the work is done", async () => {
    const t = setup();
    const done = t.session.submit(add("a", 0));
    expect(await t.session.idle()).toBe("idle");
    expect((await done).status).toBe("ok");
  });

  it("dispose settles the one in flight and the waiting ones once, as cancelled, and sends nothing after", async () => {
    const t = setup();
    t.hold(true);
    const settled: string[] = [];
    const a = t.session.submit(add("a", 0)).then((o) => (settled.push(`a:${o.status}`), o));
    const b = t.session.submit(add("b", 1)).then((o) => (settled.push(`b:${o.status}`), o));
    const idle = t.session.idle();
    await flush();
    expect(t.held).toHaveLength(1);
    t.session.dispose();
    await flush();
    expect(settled).toEqual(["a:cancelled", "b:cancelled"]);
    expect(await idle).toBe("cancelled");
    t.held[0]!.release(); // the late reply
    await flush();
    expect(settled).toHaveLength(2); // once
    expect(t.seen.states).toEqual([]); // nothing moves after teardown
    await t.advance(RETRY_MS * 20);
    expect(t.ops()).toHaveLength(1);
    expect(await a).toEqual({ status: "cancelled", reply: null });
    expect(await b).toEqual({ status: "cancelled", reply: null });
    t.session.dispose(); // again: safe
    expect(t.seen.rejected).toEqual([]); // cancellation isn't a rejection: no toast
    expect(await t.session.idle()).toBe("cancelled");
    expect((await t.session.submit(add("c", 0))).status).toBe("cancelled");
    expect(t.ops()).toHaveLength(1);
  });

  it("dispose also settles an orphan of an old namespace, once, as cancelled", async () => {
    const t = setup();
    t.hold(true);
    const a = t.session.submit(add("a", 0));
    await flush();
    t.renew(NS_B); // a is orphaned, still waiting for its reply
    t.session.dispose();
    expect(await a).toEqual({ status: "cancelled", reply: null });
    t.held[0]!.release();
    await flush();
    expect(t.seen.states).toEqual([]);
  });
});
