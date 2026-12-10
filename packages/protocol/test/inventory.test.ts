// The Store's rules (M2 S1; extension doc, Section 7.1): one record holds the hand
// and the bag, an item lives in exactly one place, the bag holds at most 40.
import { describe, expect, it } from "vitest";
import {
  MAX_BAG_ITEMS,
  addToBag,
  bagOf,
  handOf,
  isConsistentInventory,
  putInHand,
  removeItem,
  stowHand,
  takeInHand,
  type Item,
} from "../src/index.js";
import { InventorySchema } from "../src/schemas/index.js";

const item = (id: string, held = false): Item => ({
  id,
  snapshot: { kind: "word", text: id, role: "body", w: 3, h: 1 },
  held,
  acquiredAt: 1,
  origin: "local",
  season: "s0",
});
const ids = (items: readonly Item[]) => items.map((i) => `${i.id}${i.held ? "*" : ""}`);
const bagFull = () => Array.from({ length: MAX_BAG_ITEMS }, (_, i) => item(`b${i}`));
const ok = (r: ReturnType<typeof addToBag>) => {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.items;
};

describe("add", () => {
  it("puts the item in the bag, never in hand", () => {
    expect(ids(ok(addToBag([item("a", true)], item("b", true))))).toEqual(["a*", "b"]);
  });
  it("refuses an id already kept, in hand or in the bag", () => {
    expect(addToBag([item("a", true)], item("a"))).toEqual({ ok: false, error: "invalid" });
    expect(addToBag([item("a")], item("a"))).toEqual({ ok: false, error: "invalid" });
  });
  it("refuses a 41st item in the bag; the hand doesn't count", () => {
    expect(addToBag(bagFull(), item("x"))).toEqual({ ok: false, error: "full" });
    expect(ok(addToBag(bagFull().slice(1).concat(item("h", true)), item("x")))).toHaveLength(MAX_BAG_ITEMS + 1);
  });
});

describe("remove", () => {
  it("removes the item from wherever it is", () => {
    expect(ids(ok(removeItem([item("a", true), item("b")], "a")))).toEqual(["b"]);
    expect(ids(ok(removeItem([item("a", true), item("b")], "b")))).toEqual(["a*"]);
  });
  it("refuses an id not kept", () => {
    expect(removeItem([item("a")], "z")).toEqual({ ok: false, error: "invalid" });
  });
});

describe("take", () => {
  it("moves a bagged item to the hand", () => {
    expect(ids(ok(takeInHand([item("a"), item("b")], "b")))).toEqual(["a", "b*"]);
  });
  it("swaps with what's in hand: nothing is dropped", () => {
    expect(ids(ok(takeInHand([item("a", true), item("b")], "b")))).toEqual(["a", "b*"]);
  });
  it("swaps even with a full bag (the count stays)", () => {
    const items = bagFull().concat(item("h", true));
    const after = ok(takeInHand(items, "b0"));
    expect(handOf(after)?.id).toBe("b0");
    expect(bagOf(after)).toHaveLength(MAX_BAG_ITEMS);
  });
  it("refuses an id not in the bag", () => {
    expect(takeInHand([item("a", true)], "a")).toEqual({ ok: false, error: "invalid" });
    expect(takeInHand([item("a")], "z")).toEqual({ ok: false, error: "invalid" });
  });
});

describe("stow", () => {
  it("moves the hand to the bag", () => {
    expect(ids(ok(stowHand([item("a"), item("b", true)])))).toEqual(["a", "b"]);
  });
  it("refuses empty hands, and a full bag", () => {
    expect(stowHand([item("a")])).toEqual({ ok: false, error: "invalid" });
    expect(stowHand(bagFull().concat(item("h", true)))).toEqual({ ok: false, error: "full" });
  });
});

describe("put in hand (a confirmed grab, a throw or put down)", () => {
  it("holds a new item", () => {
    expect(ids(ok(putInHand([item("a")], item("n"))))).toEqual(["a", "n*"]);
  });
  it("updates the same item in hand, in place", () => {
    const after = ok(putInHand([item("a", true)], { ...item("a"), acquiredAt: 9 }));
    expect(after).toEqual([{ ...item("a", true), acquiredAt: 9 }]);
  });
  it("takes a bagged item out of the bag: one place only", () => {
    expect(ids(ok(putInHand([item("a"), item("b")], item("a"))))).toEqual(["b", "a*"]);
  });
  it("bags what was in hand before, and refuses when the bag is full", () => {
    expect(ids(ok(putInHand([item("a", true)], item("n"))))).toEqual(["a", "n*"]);
    expect(putInHand(bagFull().concat(item("h", true)), item("n"))).toEqual({ ok: false, error: "full" });
  });
  it("null empties the hand: the item rests on the page, outside the Store", () => {
    expect(ids(ok(putInHand([item("a"), item("h", true)], null)))).toEqual(["a"]);
    expect(ids(ok(putInHand([item("a")], null)))).toEqual(["a"]);
  });
});

describe("consistency", () => {
  it("holds for every result above", () => {
    expect(isConsistentInventory(bagFull().concat(item("h", true)))).toBe(true);
    expect(isConsistentInventory([])).toBe(true);
  });
  it("rejects two hands, a repeated id and an overfull bag", () => {
    expect(isConsistentInventory([item("a", true), item("b", true)])).toBe(false);
    expect(isConsistentInventory([item("a"), item("a")])).toBe(false);
    expect(isConsistentInventory([item("a", true), item("a")])).toBe(false);
    expect(isConsistentInventory(bagFull().concat(item("x")))).toBe(false);
  });
  it("is what the stored record's schema checks", () => {
    expect(InventorySchema.safeParse({ rev: 3, items: bagFull().concat(item("h", true)) }).success).toBe(true);
    expect(InventorySchema.safeParse({ rev: 3, items: [item("a", true), item("b", true)] }).success).toBe(false);
    expect(InventorySchema.safeParse({ rev: 3, items: [item("a"), item("a")] }).success).toBe(false);
    expect(InventorySchema.safeParse({ rev: 3, items: bagFull().concat(item("x")) }).success).toBe(false);
  });
});
