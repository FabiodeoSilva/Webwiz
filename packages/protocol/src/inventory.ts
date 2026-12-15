// The Store's rules (M2 S1; extension doc, Section 7.1). One record, `inventory`
// in local storage, holds the hand and the bag: the hand is the one item with
// `held: true`, the bag is every other item. Keeping both in one record makes a
// move between them one write, so an item lives in exactly one place and can't
// be duplicated or lost between two records. An item put down on a page it has no
// home on rests there (`resting: true`, M2 S3): out of the hand and out of the bag
// view, still in the record, and back in the bag once the wizard leaves the page.
// One put down on its own page heals home and leaves the Store.
//
// Pure functions over the item list: the service worker applies them inside its
// write queue, with `expectedRev` for the game's requests (Section 7.2).
import type { Item } from "./schemas/saved.js";

export const INVENTORY_KEY = "inventory";
/** The bag holds at most this many; the hand is one more. */
export const MAX_BAG_ITEMS = 40;

/** Where saved data's format version lives (Section 7.1): `{ schemaVersion }`. */
export const META_KEY = "meta";
/** 2 since M2 S1 (the inventory), 3 since H1 (operation records and marks); M1 kept no `meta`, which reads as 1. */
export const SCHEMA_VERSION = 3;

export type InventoryChange = { ok: true; items: Item[] } | { ok: false; error: "invalid" | "full" };

export const handOf = (items: readonly Item[]): Item | null => items.find((i) => i.held) ?? null;
/** The bag as the player sees it: neither in hand nor resting on the page. */
export const bagOf = (items: readonly Item[]): Item[] => items.filter((i) => !i.held && !i.resting);
/** Items left on the page the game is on (M2 S3): they come back to the bag when the wizard leaves. */
export const restingOf = (items: readonly Item[]): Item[] => items.filter((i) => i.resting === true);
/** Out of hand: the bag and the resting items, which need its room to come back (M2 S3). */
const outOfHand = (items: readonly Item[]): Item[] => items.filter((i) => !i.held);

const has = (items: readonly Item[], id: string) => items.some((i) => i.id === id);
const bagged = ({ resting: _r, ...i }: Item): Item => ({ ...i, held: false });
const inHand = ({ resting: _r, ...i }: Item): Item => ({ ...i, held: true });

/** At most one in hand, never resting in hand, every id once, at most MAX_BAG_ITEMS out of hand. */
export const isConsistentInventory = (items: readonly Item[]): boolean =>
  items.filter((i) => i.held).length <= 1 &&
  items.every((i) => !(i.held && i.resting)) &&
  new Set(items.map((i) => i.id)).size === items.length &&
  outOfHand(items).length <= MAX_BAG_ITEMS;

/** A new item into the bag. */
export const addToBag = (items: readonly Item[], item: Item): InventoryChange => {
  if (has(items, item.id)) return { ok: false, error: "invalid" };
  if (outOfHand(items).length >= MAX_BAG_ITEMS) return { ok: false, error: "full" };
  return { ok: true, items: [...items, bagged(item)] };
};

/** An item out of the Store, from the hand or the bag. */
export const removeItem = (items: readonly Item[], id: string): InventoryChange =>
  has(items, id) ? { ok: true, items: items.filter((i) => i.id !== id) } : { ok: false, error: "invalid" };

/** A bagged item into the hand; what was in hand goes to the bag in its place. */
export const takeInHand = (items: readonly Item[], id: string): InventoryChange => {
  if (!bagOf(items).some((i) => i.id === id)) return { ok: false, error: "invalid" };
  return { ok: true, items: items.map((i) => (i.id === id ? inHand(i) : i.held ? bagged(i) : i)) };
};

/** The hand into the bag. */
export const stowHand = (items: readonly Item[]): InventoryChange => {
  if (!handOf(items)) return { ok: false, error: "invalid" };
  if (outOfHand(items).length >= MAX_BAG_ITEMS) return { ok: false, error: "full" };
  return { ok: true, items: items.map((i) => (i.held ? bagged(i) : i)) };
};

/**
 * What the game confirmed is in hand (game.held, game.linkUsed): the item, or null
 * after a homed item's throw or put down (it heals home). An item already kept, in
 * the bag, in hand or resting, moves to the hand; a different item in hand goes to the bag.
 */
export const putInHand = (items: readonly Item[], item: Item | null): InventoryChange => {
  const rest = items.filter((i) => !i.held && i.id !== item?.id);
  const previous = handOf(items);
  if (item === null) return { ok: true, items: rest };
  if (previous && previous.id !== item.id) {
    if (rest.length >= MAX_BAG_ITEMS) return { ok: false, error: "full" };
    rest.push(bagged(previous));
  }
  return { ok: true, items: [...rest, inHand(item)] };
};

/**
 * The item in hand, left on a page it has no home on (M2 S3): it rests there, out of
 * the hand and out of the bag view. "full" when it would have no room to come back.
 */
export const restHand = (items: readonly Item[], id: string): InventoryChange => {
  if (handOf(items)?.id !== id) return { ok: false, error: "invalid" };
  if (outOfHand(items).length >= MAX_BAG_ITEMS) return { ok: false, error: "full" };
  return { ok: true, items: items.map((i) => (i.held ? { ...i, held: false, resting: true as const } : i)) };
};

/** The wizard left the page (a new page, a reload, the game's end): everything resting comes back to the bag. */
export const returnResting = (items: readonly Item[]): Item[] => items.map((i) => (i.resting ? bagged(i) : i));
