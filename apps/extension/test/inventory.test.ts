// The Store (M2 S1): every operation through the authority at 0 and 250 ms, as
// operations (H1), the limits, migration and quarantine. Concurrent games, the
// network's faults and the worker's restarts are the H1 harness's (test/h1).
import { MAX_BAG_ITEMS, SCHEMA_VERSION, withLatency, type Item, type OpPayload, type Res, type SaveAuthority } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { createInventory, migrate, type InventoryStore } from "../lib/sw/inventory";

/** A local storage area; each call waits up to `jitterMs` (seeded), so concurrent writers interleave. */
const area = (jitterMs = 0, seed = 1) => {
  const data = new Map<string, unknown>();
  let s = seed;
  const rng = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const wait = () => (jitterMs > 0 ? new Promise<void>((r) => setTimeout(r, Math.floor(rng() * jitterMs))) : Promise.resolve());
  return {
    data,
    get: async (key: string) => {
      await wait();
      return data.has(key) ? { [key]: structuredClone(data.get(key)) } : {};
    },
    set: async (items: Record<string, unknown>) => {
      await wait();
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    remove: async (key: string) => {
      await wait();
      data.delete(key);
    },
  };
};

const item = (id: string): Item => ({
  id,
  snapshot: { kind: "word", text: id, role: "body", w: 3, h: 1 },
  held: false,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
});

const NS = "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13";
/** One game's operations, numbered in its namespace (H1), as SaveAuthority answers. */
const operations = (inv: InventoryStore) => {
  let seq = 0;
  return async (payload: OpPayload): Promise<Res<{ rev: number }>> => {
    const r = await inv.apply({ ns: NS, seq: ++seq, payload }, NS);
    if (r.status === "ok") return { ok: true, data: { rev: r.currentRev } };
    return { ok: false, error: r.status === "full" || r.status === "invalid" ? r.status : "stale" };
  };
};
/** The Store as the game reaches it (ADR-011): a SaveAuthority over operations. */
const authority = (inv: InventoryStore): SaveAuthority => {
  const run = operations(inv);
  return {
    getInventory: async () => ({ ok: true, data: await inv.get() }),
    addItem: (it, rev) => run({ kind: "add", item: it, expectedRev: rev }),
    removeItem: (id, rev) => run({ kind: "remove", itemId: id, expectedRev: rev }),
    takeItem: (id, rev) => run({ kind: "take", itemId: id, expectedRev: rev }),
    stowHeld: (rev) => run({ kind: "stow", expectedRev: rev }),
    restHeld: (id) => run({ kind: "rest", itemId: id }),
  };
};
const data = <T>(r: Res<T>): T => {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.data;
};
const shape = (items: readonly Item[]) => items.map((i) => `${i.id}${i.held ? "*" : ""}`);

describe.each([0, 250] as const)("every operation through the authority at %i ms", (latencyMs) => {
  it("add, take, stow, remove, each at its revision", { timeout: 20_000 }, async () => {
    const local = area();
    const inv = createInventory(local, () => 7);
    const a = withLatency(authority(inv), { latencyMs, delay: (ms) => new Promise((r) => setTimeout(r, ms)) });
    const first = data(await a.getInventory());
    expect(first).toEqual({ rev: 0, items: [] });
    let rev = first.rev;
    rev = data(await a.addItem(item("a"), rev)).rev;
    rev = data(await a.addItem(item("b"), rev)).rev;
    rev = data(await a.takeItem("a", rev)).rev;
    expect(shape(data(await a.getInventory()).items)).toEqual(["a*", "b"]);
    rev = data(await a.takeItem("b", rev)).rev; // a swap: a goes back to the bag
    expect(shape(data(await a.getInventory()).items)).toEqual(["a", "b*"]);
    rev = data(await a.stowHeld(rev)).rev;
    rev = data(await a.removeItem("a", rev)).rev;
    expect(data(await a.getInventory())).toEqual({ rev, items: [item("b")] });
    expect(rev).toBe(6);
    // A revision the record moved past is refused, and changes no item; each
    // rejection is recorded (H1), so the revision moves on.
    expect(await a.addItem(item("c"), rev - 1)).toEqual({ ok: false, error: "stale" });
    // So is a request the rules refuse, at the right revision.
    expect(await a.stowHeld(rev + 1)).toEqual({ ok: false, error: "invalid" });
    expect(await a.takeItem("zz", rev + 2)).toEqual({ ok: false, error: "invalid" });
    expect(data(await a.getInventory())).toEqual({ rev: rev + 3, items: [item("b")] });
  });
});

describe("limits", () => {
  it("a full bag answers full; the hand is one more", async () => {
    const inv = createInventory(area(), () => 7);
    const run = operations(inv);
    let rev = 0;
    for (let i = 0; i < MAX_BAG_ITEMS; i++) rev = data(await run({ kind: "add", item: item(`i${i}`), expectedRev: rev })).rev;
    expect(await run({ kind: "add", item: item("x"), expectedRev: rev })).toEqual({ ok: false, error: "full" });
    expect(await inv.setHand(item("h"))).toEqual({ ok: true, previous: null });
    rev = (await inv.get()).rev;
    expect(await run({ kind: "stow", expectedRev: rev })).toEqual({ ok: false, error: "full" });
    expect(await inv.setHand(item("n"))).toEqual({ ok: false, error: "full" }); // h would have nowhere to go
    expect((await inv.held())?.id).toBe("h");
    rev = (await inv.get()).rev;
    rev = data(await run({ kind: "take", itemId: "i0", expectedRev: rev })).rev; // a swap still works with a full bag
    expect((await inv.held())?.id).toBe("i0");
    expect((await inv.get()).items).toHaveLength(MAX_BAG_ITEMS + 1);
  });
});

describe("migration (Section 7.2)", () => {
  it("M1's data (no meta) moves to version 3, and nothing else changes", async () => {
    const local = area();
    local.data.set("consent", { rev: 1, consent: null });
    expect(await migrate(local, () => 5)).toBe(SCHEMA_VERSION);
    expect(local.data.get("meta")).toEqual({ schemaVersion: 3 });
    expect([...local.data.keys()].sort()).toEqual(["consent", "meta"]);
  });
  it("version 1 moves to 3; version 3 stays", async () => {
    const local = area();
    local.data.set("meta", { schemaVersion: 1 });
    expect(await migrate(local, () => 5)).toBe(3);
    expect(await migrate(local, () => 5)).toBe(3);
    expect(local.data.get("meta")).toEqual({ schemaVersion: 3 });
  });
  it("version 2 moves to 3 (H1): the inventory gains empty records and marks, its revision and items kept", async () => {
    const local = area();
    local.data.set("meta", { schemaVersion: 2 });
    local.data.set("inventory", { rev: 9, items: [item("a")] });
    expect(await migrate(local, () => 5)).toBe(3);
    expect(local.data.get("inventory")).toEqual({ rev: 9, items: [item("a")], ops: [], hw: {} });
    expect(local.data.get("meta")).toEqual({ schemaVersion: 3 });
  });
  it("a 2 → 3 migration stopped after the inventory write finishes next time, changing nothing more", async () => {
    const local = area();
    local.data.set("meta", { schemaVersion: 2 });
    local.data.set("inventory", { rev: 9, items: [item("a")], ops: [], hw: {} });
    expect(await migrate(local, () => 5)).toBe(3);
    expect(local.data.get("inventory")).toEqual({ rev: 9, items: [item("a")], ops: [], hw: {} });
    expect([...local.data.keys()].some((k) => k.startsWith("quarantine:"))).toBe(false);
  });
  it("a newer version is left alone (a downgrade must not rewrite data it doesn't know)", async () => {
    const local = area();
    local.data.set("meta", { schemaVersion: 4 });
    expect(await migrate(local, () => 5)).toBe(4);
    expect(local.data.get("meta")).toEqual({ schemaVersion: 4 });
  });
  it("unreadable meta is quarantined and read as version 1", async () => {
    const local = area();
    local.data.set("meta", { schemaVersion: "two" });
    expect(await migrate(local, () => 5)).toBe(3);
    expect(local.data.get("quarantine:5")).toEqual({ meta: { schemaVersion: "two" } });
  });
  it("runs before the Store's first read", async () => {
    const local = area();
    await createInventory(local, () => 5).get();
    expect(local.data.get("meta")).toEqual({ schemaVersion: 3 });
  });
});

describe("quarantine (Section 7.2)", () => {
  it.each([
    ["two in hand", { rev: 4, items: [{ ...item("a"), held: true }, { ...item("b"), held: true }] }],
    ["a repeated id", { rev: 4, items: [item("a"), item("a")] }],
    ["not an inventory", "garbage"],
  ])("corrupt data (%s) is copied aside and the record starts empty", async (_name, raw) => {
    const local = area();
    local.data.set("inventory", raw);
    const inv = createInventory(local, () => 42);
    expect(await inv.get()).toEqual({ rev: 0, items: [] });
    expect(local.data.get("quarantine:42")).toEqual(raw);
    expect(local.data.has("inventory")).toBe(false);
    expect(data(await operations(inv)({ kind: "add", item: item("n"), expectedRev: 0 })).rev).toBe(1);
  });
});

describe.each([0, 250] as const)("an item left on a page it has no home on, at %i ms (M2 S3)", (latencyMs) => {
  it("rests out of hand and out of the bag, then comes back when the wizard leaves", { timeout: 20_000 }, async () => {
    const inv = createInventory(area(), () => 7);
    const a = withLatency(authority(inv), { latencyMs, delay: (ms) => new Promise((r) => setTimeout(r, ms)) });
    expect(await inv.setHand({ ...item("it-h"), held: true })).toMatchObject({ ok: true });
    expect(await a.restHeld("it-x")).toEqual({ ok: false, error: "invalid" }); // not in hand
    const { rev } = data(await a.restHeld("it-h"));
    const there = data(await a.getInventory());
    expect(there.rev).toBe(rev);
    expect(there.items).toEqual([{ ...item("it-h"), resting: true }]);
    expect(await inv.held()).toBeNull();
    expect(await a.takeItem("it-h", rev)).toEqual({ ok: false, error: "invalid" }); // on the page, not in the bag (recorded: rev + 1)
    await inv.returnResting();
    expect(data(await a.getInventory()).items).toEqual([item("it-h")]);
    await inv.returnResting(); // nothing resting: no write
    expect(data(await a.getInventory()).rev).toBe(rev + 2);
  });
  it("refuses with no room to come back", { timeout: 20_000 }, async () => {
    const inv = createInventory(area(), () => 7);
    const a = withLatency(authority(inv), { latencyMs, delay: (ms) => new Promise((r) => setTimeout(r, ms)) });
    let rev = 0;
    for (let i = 0; i < 40; i++) rev = data(await a.addItem(item(`it-${i}`), rev)).rev;
    expect(await inv.setHand({ ...item("it-h"), held: true })).toMatchObject({ ok: true });
    expect(await a.restHeld("it-h")).toEqual({ ok: false, error: "full" });
    expect((await inv.held())?.id).toBe("it-h");
  });
});

describe("operations in the worker's queue (H1a)", () => {
  const NS = "11111111-1111-4111-8111-111111111111";
  it("decides in the queued task and writes the state and the record as one key", async () => {
    const local = area(5);
    const inv = createInventory(local, () => 5);
    const first = await inv.apply({ ns: NS, seq: 1, payload: { kind: "add", item: item("a"), expectedRev: 0 } }, NS);
    expect(first).toMatchObject({ seq: 1, status: "ok", committedRev: 1, currentRev: 1 });
    const stored = local.data.get("inventory") as { rev: number; ops: unknown[]; hw: Record<string, number> };
    expect(stored.rev).toBe(1);
    expect(stored.ops).toHaveLength(1);
    expect(stored.hw).toEqual({ [NS]: 1 });
  });
  it("the same operation delivered twice at once has one effect, and both replies agree (T4)", async () => {
    const local = area(10, 3);
    const inv = createInventory(local, () => 5);
    const op = { ns: NS, seq: 1, payload: { kind: "add" as const, item: item("a"), expectedRev: 0 } };
    const [a, b] = await Promise.all([inv.apply(op, NS), inv.apply(op, NS)]);
    expect(a.status).toBe("ok");
    expect(b.status).toBe("ok");
    expect((await inv.get()).items).toHaveLength(1);
    expect((local.data.get("inventory") as { rev: number }).rev).toBe(1);
  });
  it("the worker's own writes (not operations) keep the records and marks as they are", async () => {
    const local = area();
    const inv = createInventory(local, () => 5);
    await inv.apply({ ns: NS, seq: 1, payload: { kind: "add", item: item("a"), expectedRev: 0 } }, NS);
    await inv.setHand(item("b")); // a link followed while holding it (game.linkUsed)
    const stored = local.data.get("inventory") as { ops: unknown[]; hw: Record<string, number> };
    expect(stored.ops).toHaveLength(1);
    expect(stored.hw).toEqual({ [NS]: 1 });
  });
});
