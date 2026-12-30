// The game's side of the Store's operations (H1c; docs/plans/H1.md): one operation in
// flight, numbered in the claim's namespace; a view whose revision never goes down
// (I8); a rejection felt at once and its item held until the view catches up (I9);
// "reconnecting" after 2 s without an answer (I11).
import { describe, expect, it } from "vitest";
import type { Inventory, Item, OpPayload, OpReply, OpStatus } from "@webwiz/protocol";
import { createStoreSession, RECONNECT_MS, RETRY_MS } from "../lib/store-session";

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
const inv = (rev: number, ids: string[] = []): Inventory => ({ rev, items: ids.map(item) }) as Inventory;

type Call = { request: Record<string, unknown>; answer(raw: unknown): void };

/** A fake worker: each ask waits until the test answers it. Timers run on a fake clock. */
const setup = () => {
  const calls: Call[] = [];
  const ask = (request: unknown) =>
    new Promise<unknown>((resolve) => calls.push({ request: request as Record<string, unknown>, answer: resolve }));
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
  const seen = { states: [] as number[], rejected: [] as (OpStatus | "superseded")[], reconnecting: [] as boolean[] };
  const session = createStoreSession(ask, clock, {
    state: (v) => seen.states.push(v.rev),
    rejected: (s) => seen.rejected.push(s),
    reconnecting: (on) => seen.reconnecting.push(on),
  });
  const ops = () => calls.filter((c) => c.request["t"] === "store.op");
  const reads = () => calls.filter((c) => c.request["t"] === "inventory.get");
  return { session, calls, ops, reads, advance, seen };
};

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const reply = (seq: number, status: OpStatus, currentRev: number, ids: string[] = []): { ok: true; data: OpReply } => ({
  ok: true,
  data: { seq, status, committedRev: status === "ok" ? currentRev : null, currentRev, state: inv(currentRev, ids) },
});
const add = (id: string, expectedRev: number): OpPayload => ({ kind: "add", item: item(id), expectedRev });

describe("store session (H1c)", () => {
  it("numbers operations from 1 in the claim's namespace and keeps one in flight", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const first = t.session.submit(add("a", 0));
    const second = t.session.submit(add("b", 1));
    await flush();
    expect(t.ops()).toHaveLength(1);
    expect(t.ops()[0]!.request).toMatchObject({ t: "store.op", ns: NS_A, seq: 1 });
    t.ops()[0]!.answer(reply(1, "ok", 1, ["a"]));
    expect((await first).status).toBe("ok");
    await flush();
    expect(t.ops()).toHaveLength(2);
    expect(t.ops()[1]!.request).toMatchObject({ ns: NS_A, seq: 2 });
    t.ops()[1]!.answer(reply(2, "ok", 2, ["a", "b"]));
    expect((await second).status).toBe("ok");
  });

  it("waits for a namespace before sending anything", async () => {
    const t = setup();
    const done = t.session.submit(add("a", 0));
    await flush();
    expect(t.ops()).toHaveLength(0);
    t.session.setNamespace(NS_A);
    await flush();
    t.ops()[0]!.answer(reply(1, "ok", 1, ["a"]));
    expect((await done).status).toBe("ok");
  });

  it("a new namespace ends what's pending from the old one (H1-C01): the queued op is superseded unsent, the in-flight reply moves nothing, the view is read", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const a = t.session.submit(add("a", 0));
    const b = t.session.submit(add("b", 1));
    await flush();
    expect(t.ops()).toHaveLength(1);
    t.session.setNamespace(NS_B);
    expect(await b).toEqual({ status: "superseded", reply: null }); // its caller rolls back
    expect(t.seen.rejected).toEqual(["superseded"]);
    expect(t.reads()).toHaveLength(1); // the view is read again
    t.ops()[0]!.answer(reply(1, "ok", 1, ["a"])); // the old namespace's reply, late
    expect(await a).toMatchObject({ status: "ok" }); // resolves its own outcome
    await flush();
    expect(t.seen.states).toEqual([]); // and never moved the view
    expect(t.ops()).toHaveLength(1); // b was never sent, under either namespace
    t.reads()[0]!.answer({ ok: true, data: inv(1, ["a"]) });
    await flush();
    expect(t.session.view()).toEqual(inv(1, ["a"]));
    const c = t.session.submit(add("c", 1)); // numbering starts again in the new namespace
    await flush();
    expect(t.ops()[1]!.request).toMatchObject({ ns: NS_B, seq: 1 });
    t.ops()[1]!.answer(reply(1, "ok", 2, ["a", "c"]));
    expect(await c).toMatchObject({ status: "ok" });
  });

  it("an orphaned op isn't asked again; if its port closes with no answer it resolves superseded", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const a = t.session.submit(add("a", 0));
    await flush();
    t.session.setNamespace(NS_B);
    await t.advance(RECONNECT_MS * 3);
    expect(t.ops()).toHaveLength(1); // no retry under either namespace
    expect(t.seen.reconnecting).toEqual([]);
    t.ops()[0]!.answer(undefined);
    expect(await a).toEqual({ status: "superseded", reply: null });
  });

  it("asks again with the same number and payload when the worker gave no answer (T13)", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const done = t.session.submit(add("a", 0));
    await flush();
    t.ops()[0]!.answer(undefined); // the worker was restarting
    await flush();
    await t.advance(RETRY_MS);
    expect(t.ops()).toHaveLength(2);
    expect(t.ops()[1]!.request).toEqual(t.ops()[0]!.request);
    t.ops()[1]!.answer(reply(1, "ok", 1, ["a"]));
    expect((await done).status).toBe("ok");
  });

  it("shows reconnecting after 2 s without an answer, asks again, and reads on recovery (I11, T15)", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const done = t.session.submit(add("a", 0));
    await flush();
    await t.advance(RECONNECT_MS - 1);
    expect(t.seen.reconnecting).toEqual([]);
    await t.advance(1);
    expect(t.seen.reconnecting).toEqual([true]);
    expect(t.session.reconnecting()).toBe(true);
    expect(t.ops()).toHaveLength(2);
    expect(t.ops()[1]!.request).toEqual(t.ops()[0]!.request);
    // The first copy's answer ends it; the second's is ignored.
    t.ops()[0]!.answer(reply(1, "ok", 1, ["a"]));
    expect((await done).status).toBe("ok");
    expect(t.seen.reconnecting).toEqual([true, false]);
    expect(t.reads()).toHaveLength(1);
    t.ops()[1]!.answer(reply(1, "ok", 1, ["a"]));
    await flush();
    expect(t.seen.states).toEqual([1]);
  });

  it("a late answer to an operation already settled settles nothing else", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const first = t.session.submit(add("a", 0));
    let secondDone = false;
    void t.session.submit(add("b", 1)).then(() => (secondDone = true));
    await flush();
    await t.advance(RECONNECT_MS); // the first is sent again
    t.ops()[0]!.answer(reply(1, "ok", 1, ["a"]));
    await first;
    await flush();
    expect(t.ops()[2]!.request).toMatchObject({ seq: 2 }); // the second is in flight
    t.ops()[1]!.answer(reply(1, "ok", 1, ["a"])); // the first's second copy, late
    await flush();
    await flush();
    expect(secondDone).toBe(false);
    void t.session.submit(add("c", 2));
    await flush();
    expect(t.ops()).toHaveLength(3); // still one in flight: the third waits
    t.ops()[2]!.answer(reply(2, "ok", 2, ["a", "b"]));
    await flush();
    expect(secondDone).toBe(true);
  });

  it("never moves the view back to an older revision (I8, T5)", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const read = t.session.authority.getInventory();
    await flush();
    t.reads()[0]!.answer({ ok: true, data: inv(5, ["x"]) });
    await read;
    void t.session.submit(add("a", 5));
    await flush();
    // A reply carrying an older state (a stale read raced it): the view stays at 5.
    t.ops()[0]!.answer(reply(1, "stale", 4));
    await flush();
    expect(t.session.view()?.rev).toBe(5);
    expect(t.seen.states).toEqual([5]);
    const late = t.session.authority.getInventory();
    await flush();
    t.reads()[1]!.answer({ ok: true, data: inv(3) });
    expect(await late).toEqual({ ok: true, data: inv(5, ["x"]) });
  });

  it("feels a rejection at once: the state it carries is shown before the caller hears of it (I9, T7)", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const order: string[] = [];
    const first = t.session.submit({ kind: "take", itemId: "a", expectedRev: 1 }).then((o) => {
      order.push(`done:${t.seen.states.join(",")}:${t.seen.rejected.join(",")}`);
      return o;
    });
    await flush();
    t.ops()[0]!.answer({ ok: true, data: { seq: 1, status: "stale", committedRev: null, currentRev: 3, state: inv(3, ["a"]) } });
    expect((await first).status).toBe("stale");
    expect(order).toEqual(["done:3:stale"]);
    // The view is at the rejection's revision, so the item takes a new operation.
    const again = t.session.submit({ kind: "take", itemId: "a", expectedRev: 3 });
    await flush();
    expect(t.ops()).toHaveLength(2);
    t.ops()[1]!.answer(reply(2, "ok", 4));
    expect((await again).status).toBe("ok");
  });

  it("refuses an operation on a held item without asking the worker", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const first = t.session.submit({ kind: "take", itemId: "a", expectedRev: 1 });
    await flush();
    // The worker refused the message itself: no revision named, so the item waits for the read.
    t.ops()[0]!.answer({ ok: false, error: "invalid" });
    expect((await first).status).toBe("invalid");
    expect(t.seen.rejected).toEqual(["invalid"]);
    const held = await t.session.submit({ kind: "take", itemId: "a", expectedRev: 1 });
    expect(held.status).toBe("locked");
    expect(t.ops()).toHaveLength(1);
    // Other items are not held.
    void t.session.submit({ kind: "take", itemId: "b", expectedRev: 1 });
    await flush();
    expect(t.ops()).toHaveLength(2);
    // The read comes back: the hold ends.
    t.reads()[0]!.answer({ ok: true, data: inv(2, ["a"]) });
    await flush();
    await flush();
    t.ops()[1]!.answer(reply(2, "ok", 3));
    await flush();
    void t.session.submit({ kind: "take", itemId: "a", expectedRev: 3 });
    await flush();
    expect(t.ops()).toHaveLength(3);
  });

  it("the facade maps statuses onto SaveAuthority's errors", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    const cases: [OpStatus, string][] = [
      ["full", "full"],
      ["invalid", "invalid"],
      ["stale", "stale"],
      ["conflict", "stale"],
      ["expired", "stale"],
      ["gap", "stale"],
    ];
    let seq = 0;
    for (const [status, error] of cases) {
      const done = t.session.authority.addItem(item(`i${seq}`), 0);
      await flush();
      seq++;
      t.ops()[seq - 1]!.answer(reply(seq, status, seq));
      expect(await done).toEqual({ ok: false, error });
    }
    // The gap (last) suspended the session: a fresh claim (R1) numbers from 1 again.
    t.session.setNamespace(NS_B);
    const ok = t.session.authority.addItem(item("z"), seq);
    await flush();
    expect(t.ops()[seq]!.request).toMatchObject({ ns: NS_B, seq: 1 });
    t.ops()[seq]!.answer(reply(1, "ok", 42));
    expect(await ok).toEqual({ ok: true, data: { rev: 42 } });
  });

  it("idle resolves once nothing is in flight or waiting", async () => {
    const t = setup();
    t.session.setNamespace(NS_A);
    let idle = false;
    void t.session.hand(item("a"));
    void t.session.idle().then(() => (idle = true));
    await flush();
    expect(idle).toBe(false);
    t.ops()[0]!.answer(reply(1, "ok", 1));
    await flush();
    await flush();
    expect(idle).toBe(true);
  });
});
