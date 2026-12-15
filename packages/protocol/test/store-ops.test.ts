// The Store's operations (H1 spec, "Operations"; round-3 corrections R3-01, R3-05,
// R3-06). An operation's place in its namespace's sequence decides whether it may
// run; a pruned record never does. Pure rules: the worker applies them in its queue.
import { describe, expect, it } from "vitest";
import {
  MAX_HW_NAMESPACES,
  MAX_OP_RECORDS,
  decideOp,
  isConsistentInventory,
  migrateInventoryToV3,
  payloadHash,
  type Item,
  type Op,
  type OpPayload,
  type StoreRecord,
} from "../src/index.js";
import { InventorySchema, StoreRecordSchema } from "../src/schemas/index.js";

const item = (id: string, held = false): Item => ({
  id,
  snapshot: { kind: "word", text: id, role: "body", w: 3, h: 1 },
  held,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
});
const EMPTY: StoreRecord = { rev: 0, items: [], ops: [], hw: {} };
const NS = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const op = (seq: number, payload: OpPayload, ns = NS): Op => ({ ns, seq, payload });
const add = (id: string, expectedRev: number): OpPayload => ({ kind: "add", item: item(id), expectedRev });

/** Applies an operation as the worker would: writes when told to. */
const apply = (record: StoreRecord, o: Op, ns: string | null = NS) => {
  const d = decideOp(record, ns, o);
  return { record: d.write ?? record, reply: d.reply, wrote: d.write !== null };
};

describe("admission by sequence (R3-01)", () => {
  it("hw + 1 is admitted: decided, recorded and written in one record, at the next revision", () => {
    const { record, reply, wrote } = apply(EMPTY, op(1, add("a", 0)));
    expect(wrote).toBe(true);
    expect(record.rev).toBe(1);
    expect(record.items.map((i) => i.id)).toEqual(["a"]);
    expect(record.hw).toEqual({ [NS]: 1 });
    expect(record.ops).toEqual([{ ns: NS, seq: 1, payloadHash: payloadHash(add("a", 0)), status: "ok", committedRev: 1 }]);
    expect(reply).toEqual({ seq: 1, status: "ok", committedRev: 1, currentRev: 1, state: { rev: 1, items: record.items } });
  });

  it("every decision is recorded, rejections too, and advances hw; a retry gets the same answer", () => {
    const first = apply(EMPTY, op(1, { kind: "take", itemId: "x", expectedRev: 0 }));
    expect(first.wrote).toBe(true);
    expect(first.reply.status).toBe("invalid");
    expect(first.record.items).toEqual([]);
    expect(first.record.hw[NS]).toBe(1);
    const retry = apply(first.record, op(1, { kind: "take", itemId: "x", expectedRev: 0 }));
    expect(retry.wrote).toBe(false);
    expect(retry.reply.status).toBe("invalid");
  });

  it("a stale expectedRev is a decision like any other", () => {
    const { record } = apply(EMPTY, op(1, add("a", 0)));
    const stale = apply(record, op(2, add("b", 0)));
    expect(stale.reply.status).toBe("stale");
    expect(stale.record.items.map((i) => i.id)).toEqual(["a"]);
    expect(apply(stale.record, op(2, add("b", 0))).reply.status).toBe("stale");
  });

  it("a duplicate (≤ hw, same payload) answers its recorded status and writes nothing (T1, T2)", () => {
    const once = apply(EMPTY, op(1, add("a", 0))).record;
    const again = apply(once, op(1, add("a", 0)));
    expect(again.wrote).toBe(false);
    expect(again.reply).toMatchObject({ seq: 1, status: "ok", committedRev: 1, currentRev: 1 });
    expect(again.record.items).toHaveLength(1);
  });

  it("the same seq with a different payload is a conflict and changes nothing (I4, T5)", () => {
    const once = apply(EMPTY, op(1, add("a", 0))).record;
    const other = apply(once, op(1, add("b", 0)));
    expect(other.wrote).toBe(false);
    expect(other.reply.status).toBe("conflict");
    expect(other.record).toBe(once);
  });

  it("≤ hw with its record pruned is expired, never applied (T6)", () => {
    // Take X (seq 5) commits, stow X (seq 6) commits; then enough decisions prune both records.
    let r: StoreRecord = { ...EMPTY, items: [item("x")] };
    for (let s = 1; s <= 4; s++) r = apply(r, op(s, { kind: "remove", itemId: `none${s}`, expectedRev: r.rev })).record;
    r = apply(r, op(5, { kind: "take", itemId: "x", expectedRev: r.rev })).record;
    expect(r.items[0]!.held).toBe(true);
    r = apply(r, op(6, { kind: "stow", expectedRev: r.rev })).record;
    for (let s = 7; s < 7 + MAX_OP_RECORDS; s++) r = apply(r, op(s, { kind: "remove", itemId: `none${s}`, expectedRev: r.rev })).record;
    expect(r.ops.some((o) => o.seq === 5)).toBe(false);
    const dup = apply(r, op(5, { kind: "take", itemId: "x", expectedRev: 5 }));
    expect(dup.wrote).toBe(false);
    expect(dup.reply.status).toBe("expired");
    expect(dup.record.items[0]!.held).toBe(false); // X stays in the bag
  });

  it("a seq beyond hw + 1 is a gap: nothing written", () => {
    const gap = apply(EMPTY, op(2, add("a", 0)));
    expect(gap.wrote).toBe(false);
    expect(gap.reply.status).toBe("gap");
    expect(gap.record.items).toEqual([]);
  });
});

describe("namespaces (R3-06)", () => {
  it("another namespace is never admitted: a surviving record answers, otherwise expired", () => {
    const r = apply(EMPTY, op(1, add("a", 0), OTHER), OTHER).record; // decided while OTHER was current
    const retry = apply(r, op(1, add("a", 0), OTHER), NS); // NS holds the game now
    expect(retry.wrote).toBe(false);
    expect(retry.reply.status).toBe("ok");
    const fresh = apply(r, op(2, add("b", 1), OTHER), NS);
    expect(fresh.wrote).toBe(false);
    expect(fresh.reply.status).toBe("expired");
    expect(fresh.record.items.map((i) => i.id)).toEqual(["a"]);
  });

  it("with no game at all, nothing is admitted", () => {
    const none = apply(EMPTY, op(1, add("a", 0)), null);
    expect(none.wrote).toBe(false);
    expect(none.reply.status).toBe("expired");
  });

  it("a namespace starts at seq 1", () => {
    const r = apply(EMPTY, op(1, add("a", 0))).record;
    expect(apply(r, op(1, add("b", 1), OTHER), OTHER).reply.status).toBe("ok");
  });
});

describe("bounds", () => {
  it("keeps the last 64 records and the hw of the last 8 namespaces, the current one always", () => {
    let r = EMPTY;
    const spaces = Array.from({ length: 10 }, (_, i) => `${i}0000000-0000-4000-8000-000000000000`);
    for (const ns of spaces) for (let s = 1; s <= 10; s++) r = apply(r, op(s, { kind: "remove", itemId: "none", expectedRev: r.rev }, ns), ns).record;
    expect(r.ops).toHaveLength(MAX_OP_RECORDS);
    expect(Object.keys(r.hw)).toEqual(spaces.slice(-MAX_HW_NAMESPACES));
    expect(r.hw[spaces.at(-1)!]).toBe(10);
  });
});

describe("revisions (R3-05)", () => {
  it("rev rises on every commit; a reply carries the state at currentRev, never a historical one", () => {
    let r = apply(EMPTY, op(1, add("a", 0))).record;
    r = apply(r, op(2, add("b", 1))).record;
    const dup = apply(r, op(1, add("a", 0)));
    expect(dup.reply).toMatchObject({ committedRev: 1, currentRev: 2 });
    expect(dup.reply.state.items.map((i) => i.id)).toEqual(["a", "b"]);
  });
});

describe("payloads and format", () => {
  it("hashes a payload by its content, whatever the key order", () => {
    const a: OpPayload = { kind: "take", itemId: "x", expectedRev: 3 };
    const b = JSON.parse('{"expectedRev":3,"itemId":"x","kind":"take"}') as OpPayload;
    expect(payloadHash(a)).toBe(payloadHash(b));
    expect(payloadHash(a)).not.toBe(payloadHash({ ...a, expectedRev: 4 }));
  });

  it("the hand payload keeps one place for every item", () => {
    let r = apply(EMPTY, op(1, add("a", 0))).record;
    r = apply(r, op(2, { kind: "hand", item: item("b", true) })).record;
    r = apply(r, op(3, { kind: "hand", item: item("a", true) })).record;
    expect(isConsistentInventory(r.items)).toBe(true);
    expect(r.items.filter((i) => i.held).map((i) => i.id)).toEqual(["a"]);
  });

  it("migrates a version-2 record by adding empty records and marks (SCHEMA_VERSION 3)", () => {
    const v2 = { rev: 7, items: [item("a")] };
    expect(InventorySchema.safeParse(v2).success).toBe(true);
    const v3 = migrateInventoryToV3(v2);
    expect(v3).toEqual({ rev: 7, items: [item("a")], ops: [], hw: {} });
    expect(StoreRecordSchema.safeParse(v3).success).toBe(true);
  });

  it("the stored record's schema refuses records over the bounds", () => {
    const tooMany = { ...EMPTY, ops: Array.from({ length: MAX_OP_RECORDS + 1 }, (_, i) => ({ ns: NS, seq: i + 1, payloadHash: 1, status: "ok", committedRev: 1 })) };
    expect(StoreRecordSchema.safeParse(tooMany).success).toBe(false);
  });
});
