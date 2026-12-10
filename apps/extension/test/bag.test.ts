// The bag's game side (M2 S2): the Store client over worker requests, the I key,
// and how a kept item draws and is named.
import { DEFAULT_BINDINGS } from "@webwiz/content";
import type { Item, PropSnapshot } from "@webwiz/protocol";
import { describe, expect, it, vi } from "vitest";
import { isBagKey } from "../lib/input";
import { itemLook, itemName } from "../lib/props";
import { createStoreClient } from "../lib/store";

const IMG = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Toaster.jpg";
const heading: PropSnapshot = { kind: "heading", text: "History", role: "h2", w: 6, h: 1.5 };
const image: PropSnapshot = { kind: "image", imageFile: "Toaster_2.jpg", role: "body", img: { src: IMG, w: 220, h: 400 }, w: 10, h: 18 };
const item = (id: string, snapshot: PropSnapshot, held = false): Item => ({ id, snapshot, held, acquiredAt: 1, origin: "local", season: "s0" });

describe("the Store client (SaveAuthority over the worker)", () => {
  it("sends each request as the worker's message and passes good replies through", async () => {
    const replies: Record<string, unknown> = {
      "inventory.get": { ok: true, data: { rev: 3, items: [item("it-1", heading, true), item("it-2", image)] } },
      "inventory.take": { ok: true, data: { rev: 4 } },
      "inventory.stow": { ok: false, error: "full" },
      "inventory.add": { ok: true, data: { rev: 5 } },
      "inventory.remove": { ok: false, error: "stale" },
    };
    const ask = vi.fn(async (r: unknown) => replies[(r as { t: string }).t]);
    const store = createStoreClient(ask);
    expect(await store.getInventory()).toEqual(replies["inventory.get"]);
    expect(await store.takeItem("it-2", 3)).toEqual({ ok: true, data: { rev: 4 } });
    expect(await store.stowHeld(4)).toEqual({ ok: false, error: "full" });
    expect(await store.addItem(item("it-3", heading), 4)).toEqual({ ok: true, data: { rev: 5 } });
    expect(await store.removeItem("it-3", 4)).toEqual({ ok: false, error: "stale" });
    expect(ask.mock.calls.map(([r]) => r)).toEqual([
      { v: 1, t: "inventory.get" },
      { v: 1, t: "inventory.take", itemId: "it-2", expectedRev: 3 },
      { v: 1, t: "inventory.stow", expectedRev: 4 },
      { v: 1, t: "inventory.add", item: item("it-3", heading), expectedRev: 4 },
      { v: 1, t: "inventory.remove", itemId: "it-3", expectedRev: 4 },
    ]);
  });

  it("reads a reply that fails the guards, or none, as stale", async () => {
    for (const bad of [null, undefined, { ok: true, data: { rev: -1 } }, { ok: true, data: { rev: 1, items: [item("a", heading, true), item("b", heading, true)] } }, { ok: false, error: "nope" }]) {
      const store = createStoreClient(async () => bad);
      expect(await store.getInventory()).toEqual({ ok: false, error: "stale" });
      expect(await store.stowHeld(0)).toEqual({ ok: false, error: "stale" });
    }
  });
});

describe("I (M2 S2)", () => {
  const key = (over: Partial<{ code: string; repeat: boolean; isComposing: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({ code: "KeyI", ...over });
  it("is the bag's key, bare, and not while typing", () => {
    expect(DEFAULT_BINDINGS["KeyI"]).toBe("bag");
    expect(isBagKey(key(), null, DEFAULT_BINDINGS)).toBe(true);
    expect(isBagKey(key({ code: "KeyE" }), null, DEFAULT_BINDINGS)).toBe(false);
    for (const mod of ["repeat", "isComposing", "ctrlKey", "altKey", "metaKey"] as const) expect(isBagKey(key({ [mod]: true }), null, DEFAULT_BINDINGS)).toBe(false);
    const input = { tagName: "INPUT", closest: () => null } as unknown as Element;
    expect(isBagKey(key(), input, DEFAULT_BINDINGS)).toBe(false);
  });
});

describe("a kept item's look and name", () => {
  it("draws from the snapshot at this page's em: the picture, or text in its role", () => {
    expect(itemLook(image, 16)).toEqual({ role: "body", imageSrc: IMG, w: 160, h: 288 });
    expect(itemLook(heading, 10)).toEqual({ role: "h2", text: "History", w: 60, h: 15 });
    const { img: _img, ...noPicture } = image;
    expect(itemLook(noPicture, 10)).toEqual({ role: "body", text: "Toaster 2.jpg", w: 100, h: 180 });
  });
  it("is named by its text, its file name or its crate label, else its kind", () => {
    expect(itemName(heading)).toBe("History");
    expect(itemName(image)).toBe("Toaster 2.jpg");
    expect(itemName({ kind: "crate", role: "crate", label: "table: Year", w: 1, h: 1 })).toBe("table: Year");
    expect(itemName({ kind: "word", role: "body", text: "  ", w: 1, h: 1 })).toBe("word");
  });
});
