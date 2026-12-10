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
  restHand,
  restingOf,
  returnResting,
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
const ids = (items: readonly Item[]) => items.map((i) => `${i.id}${i.held ? "*" : ""}${i.resting ? "~" : ""}`);
const resting = (id: string): Item => ({ ...item(id), resting: true });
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

describe("resting on a page (M2 S3)", () => {
  it("a homeless item left on a page rests there: out of hand, not in the bag", () => {
    const items = ok(restHand([item("a", true), item("b")], "a"));
    expect(ids(items)).toEqual(["a~", "b"]);
    expect(handOf(items)).toBeNull();
    expect(ids(bagOf(items))).toEqual(["b"]);
    expect(ids(restingOf(items))).toEqual(["a~"]);
    expect(isConsistentInventory(items)).toBe(true);
  });
  it("only the item in hand can be left resting", () => {
    expect(restHand([item("a", true)], "b")).toEqual({ ok: false, error: "invalid" });
    expect(restHand([item("a")], "a")).toEqual({ ok: false, error: "invalid" });
  });
  it("needs room to come back: resting items count toward the bag's 40", () => {
    expect(restHand([...bagFull(), item("a", true)], "a")).toEqual({ ok: false, error: "full" });
    const almost = [...bagFull().slice(1), resting("r")];
    expect(addToBag(almost, item("n"))).toEqual({ ok: false, error: "full" });
    expect(stowHand([...almost, item("h", true)])).toEqual({ ok: false, error: "full" });
    expect(putInHand([...almost, item("h", true)], item("x"))).toEqual({ ok: false, error: "full" });
  });
  it("comes back to the bag when the wizard leaves the page: never lost", () => {
    const back = returnResting([resting("a"), item("b"), resting("c"), item("h", true)]);
    expect(ids(back)).toEqual(["a", "b", "c", "h*"]);
    expect(back.every((i) => !("resting" in i))).toBe(true);
    expect(returnResting([item("b")])).toEqual([item("b")]);
  });
  it("grabbed again, it moves to the hand: never twice", () => {
    const items = ok(putInHand([resting("a"), item("b")], item("a", true)));
    expect(ids(items)).toEqual(["b", "a*"]);
    expect(items.every((i) => !("resting" in i))).toBe(true);
  });
  it("can't be taken from the bag or stowed while it rests on the page", () => {
    expect(takeInHand([resting("a")], "a")).toEqual({ ok: false, error: "invalid" });
    expect(stowHand([resting("a")])).toEqual({ ok: false, error: "invalid" });
  });
  it("a throw or put down of a homed item still removes it (it heals home); resting ones stay", () => {
    expect(ids(ok(putInHand([item("h", true), resting("r")], null)))).toEqual(["r~"]);
  });
  it("is consistent only out of hand, and with 40 at most out of hand", () => {
    expect(isConsistentInventory([{ ...item("a", true), resting: true }])).toBe(false);
    expect(isConsistentInventory([...bagFull(), resting("r")])).toBe(false);
    expect(isConsistentInventory([...bagFull().slice(1), resting("r"), item("h", true)])).toBe(true);
    expect(InventorySchema.safeParse({ rev: 1, items: [{ ...item("a", true), resting: true }] }).success).toBe(false);
    expect(InventorySchema.safeParse({ rev: 1, items: [resting("a")] }).success).toBe(true);
  });
});
