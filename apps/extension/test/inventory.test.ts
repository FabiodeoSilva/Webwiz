// The Store (M2 S1): every operation through the authority at 0 and 250 ms,
// concurrent writers never duplicate or lose an item, migration and quarantine.
import { MAX_BAG_ITEMS, SCHEMA_VERSION, withLatency, type Item, type Res, type SaveAuthority } from "@webwiz/protocol";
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

/** The Store as the game reaches it (ADR-011): a SaveAuthority. */
const authority = (inv: InventoryStore): SaveAuthority => ({
  getInventory: async () => ({ ok: true, data: await inv.get() }),
  addItem: (it, rev) => inv.add(it, rev),
  removeItem: (id, rev) => inv.remove(id, rev),
  takeItem: (id, rev) => inv.take(id, rev),
  stowHeld: (rev) => inv.stow(rev),
  restHeld: (id) => inv.rest(id),
});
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
    // A revision the record moved past is refused, and changes nothing.
    expect(await a.addItem(item("c"), rev - 1)).toEqual({ ok: false, error: "stale" });
    // So is a request the rules refuse, at the right revision.
    expect(await a.stowHeld(rev)).toEqual({ ok: false, error: "invalid" });
    expect(await a.takeItem("zz", rev)).toEqual({ ok: false, error: "invalid" });
    expect(data(await a.getInventory()).rev).toBe(rev);
  });
});

describe("limits", () => {
  it("a full bag answers full; the hand is one more", async () => {
    const inv = createInventory(area(), () => 7);
    let rev = 0;
    for (let i = 0; i < MAX_BAG_ITEMS; i++) rev = data(await inv.add(item(`i${i}`), rev)).rev;
    expect(await inv.add(item("x"), rev)).toEqual({ ok: false, error: "full" });
    expect(await inv.setHand(item("h"))).toEqual({ ok: true, previous: null });
    rev = (await inv.get()).rev;
    expect(await inv.stow(rev)).toEqual({ ok: false, error: "full" });
    expect(await inv.setHand(item("n"))).toEqual({ ok: false, error: "full" }); // h would have nowhere to go
    expect((await inv.held())?.id).toBe("h");
    rev = data(await inv.take("i0", rev)).rev; // a swap still works with a full bag
    expect((await inv.held())?.id).toBe("i0");
    expect((await inv.get()).items).toHaveLength(MAX_BAG_ITEMS + 1);
  });
});

describe("two tabs writing at once never duplicate or lose an item", () => {
  /**
   * Two tabs send requests at once. Both reach the one service worker, so both go
   * through its one Store and write queue (Section 7.2), with storage calls that
   * interleave. (Two Store instances on one storage would be two workers: Chrome runs
   * one per extension, and without transactions their writes can't be fully guarded;
   * see record-queue.ts.)
   * Each runs a seeded mix of requests; a stale answer re-reads and retries at most
   * 3 times, then gives up. Afterwards the record holds exactly the items added and
   * not removed, each once, with at most one in hand.
   */
  it.each([1, 2, 3, 4, 5])("seed %i", { timeout: 20_000 }, async (seed) => {
    const local = area(4, seed);
    const added = new Set<string>();
    const removed = new Set<string>();
    let stale = 0;
    let swaps = 0;
    // mulberry32: a seeded generator whose low bits don't cycle (an LCG's do).
    let rnd = seed * 7919;
    const next = (n: number) => {
      rnd = (rnd + 0x6d2b79f5) | 0;
      let t = Math.imul(rnd ^ (rnd >>> 15), 1 | rnd);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
    };

    const client = async (name: string, inv: InventoryStore) => {
      for (let step = 0; step < 25; step++) {
        const op = next(6);
        for (let tries = 0; tries <= 3; tries++) {
          const { rev, items } = await inv.get();
          const bag = items.filter((i) => !i.held);
          let res: Res<{ rev: number }> | { ok: true } | { ok: false; error: string };
          let gained: string | null = null; // an item new to the Store
          let dropped: string | null = null; // an item leaving it
          if (op <= 1) res = await inv.add(item((gained = `${name}${step}`)), rev);
          else if (op === 2 && bag.length > 0) res = await inv.take(bag[next(bag.length)]!.id, rev);
          else if (op === 3) res = await inv.stow(rev);
          else if (op === 4 && items.length > 0) res = await inv.remove((dropped = items[next(items.length)]!.id), rev);
          else res = await inv.setHand(next(2) === 0 ? null : item((gained = `${name}h${step}`))); // a grab, or a throw
          if (res.ok) {
            if (gained) added.add(gained);
            if (dropped) removed.add(dropped);
            break;
          }
          if (res.error !== "stale") break; // refused by the rules: nothing changed
          stale++;
        }
      }
    };
    // A throw empties the hand: that item rests on the page, outside the Store.
    const a = createInventory(local, () => 1);
    const b = a;
    const thrown = new Set<string>();
    const watch = (inv: InventoryStore): InventoryStore => ({
      ...inv,
      setHand: async (it) => {
        const res = await inv.setHand(it);
        if (res.ok && res.previous && it && res.previous.id !== it.id) swaps++; // a grab while holding: the old one goes to the bag
        if (res.ok && res.previous && res.previous.id !== it?.id && it === null) thrown.add(res.previous.id);
        return res;
      },
    });
    await Promise.all([client("a", watch(a)), client("b", watch(b))]);

    const { items } = await a.get();
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length); // no duplicate
    expect(items.filter((i) => i.held).length).toBeLessThanOrEqual(1);
    const expected = [...added].filter((id) => !removed.has(id) && !thrown.has(id)).sort();
    expect([...ids].sort()).toEqual(expected); // no loss
    expect(stale).toBeGreaterThan(0); // the tabs did collide
    expect(swaps).toBeGreaterThan(0); // and a grab replaced what was in hand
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
    expect(data(await inv.add(item("n"), 0)).rev).toBe(1);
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
    expect(await a.takeItem("it-h", rev)).toEqual({ ok: false, error: "invalid" }); // on the page, not in the bag
    await inv.returnResting();
    expect(data(await a.getInventory()).items).toEqual([item("it-h")]);
    await inv.returnResting(); // nothing resting: no write
    expect(data(await a.getInventory()).rev).toBe(rev + 1);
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
  it("the game's old requests keep the records and marks as they are", async () => {
    const local = area();
    const inv = createInventory(local, () => 5);
    await inv.apply({ ns: NS, seq: 1, payload: { kind: "add", item: item("a"), expectedRev: 0 } }, NS);
    await inv.add(item("b"), 1);
    const stored = local.data.get("inventory") as { ops: unknown[]; hw: Record<string, number> };
    expect(stored.ops).toHaveLength(1);
    expect(stored.hw).toEqual({ [NS]: 1 });
  });
});
