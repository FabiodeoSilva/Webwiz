import { describe, it } from "vitest";
import { seededRng } from "../../src/rng.js";
import { addToBag, putInHand, removeItem, restHand, returnResting, stowHand, takeInHand, MAX_BAG_ITEMS } from "../../src/inventory.js";
import type { Item } from "../../src/types.js";
import { campaign, requireInvariant, same, STEPS } from "../../../../tools/fuzz/campaign.js";

const kinds = ["add", "hold", "remove", "rest", "return", "stow", "take"] as const;
type Action = { kind: typeof kinds[number]; id: number };
const generate = (seed: number): Action[] => {
  const rng = seededRng(seed);
  return Array.from({ length: STEPS }, () => ({ kind: kinds[Math.floor(rng() * kinds.length)]!, id: Math.floor(rng() * 46) }));
};
const item = (id: string): Item => ({ id, snapshot: { kind: "word", text: id, role: "body", w: 3, h: 1 }, held: false, acquiredAt: 1, origin: "local", season: "s0" });
type Place = "bag" | "hand" | "rest";

export const replay = (_seed: number, actions: readonly Action[]) => {
  let items: Item[] = Array.from({ length: MAX_BAG_ITEMS - 2 }, (_, i) => item(`i${i}`));
  const model = new Map<string, Place>(items.map(x => [x.id, "bag"]));
  const trace: unknown[] = [];
  const check = () => {
    const actual = items.map(x => [x.id, x.held ? "hand" : x.resting ? "rest" : "bag"]).sort((a,b) => a[0]!.localeCompare(b[0]!));
    const expected = [...model].sort((a,b) => a[0].localeCompare(b[0]));
    requireInvariant(items.every(x => !(x.held && x.resting)) && new Set(items.map(x => x.id)).size === items.length, "1", "duplicate or multiply located inventory item");
    requireInvariant(items.filter(x => x.held).length <= 1 && items.filter(x => !x.held).length <= MAX_BAG_ITEMS, "7", "inventory cap exceeded");
    requireInvariant(same(actual, expected), "3", "inventory identity/location differs from oracle");
    return actual;
  };
  for (const a of actions) {
    const id = `i${a.id}`, place = model.get(id);
    const hand = [...model].find(([,p])=>p === "hand")?.[0];
    const out = model.size - (hand ? 1 : 0);
    const before = JSON.stringify(items);
    if (a.kind === "return") {
      items = returnResting(items);
      for (const [key,p] of model) if (p === "rest") model.set(key, "bag");
    } else {
      const valid = a.kind === "add" ? !place && out < MAX_BAG_ITEMS :
        a.kind === "hold" ? !hand || hand === id || out < MAX_BAG_ITEMS || place !== undefined :
        a.kind === "remove" ? place !== undefined :
        a.kind === "take" ? place === "bag" :
        a.kind === "rest" ? id === hand && out < MAX_BAG_ITEMS :
        hand !== undefined && out < MAX_BAG_ITEMS;
      const result = a.kind === "add" ? addToBag(items,item(id)) :
        a.kind === "hold" ? putInHand(items,item(id)) :
        a.kind === "remove" ? removeItem(items,id) :
        a.kind === "take" ? takeInHand(items,id) :
        a.kind === "rest" ? restHand(items,id) : stowHand(items);
      requireInvariant(JSON.stringify(items) === before, "4", "inventory transition mutated input");
      requireInvariant(result.ok === valid, "4", `incorrect result for ${a.kind}`);
      if (result.ok) {
        items = result.items;
        if (a.kind === "add") model.set(id,"bag");
        else if (a.kind === "remove") model.delete(id);
        else if (a.kind === "rest") model.set(id,"rest");
        else if (a.kind === "stow") model.set(hand!,"bag");
        else {
          if (hand && hand !== id) model.set(hand,"bag");
          model.set(id,"hand");
        }
      }
    }
    trace.push(check());
  }
  return trace;
};

describe("Layer 2: pure inventory transitions", () => {
  it("checks hand, bag and resting ownership near capacity", async () => campaign("inventory", generate, replay), 60_000);
});
