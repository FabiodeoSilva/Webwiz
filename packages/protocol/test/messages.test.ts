import { describe, expect, it } from "vitest";
import {
  MESSAGES_VERSION,
  type Item,
} from "../src/index.js";
import {
  ConsentSchema,
  InventorySchema,
  PushSchema,
  ReqSchema,
  resSchema,
  RevSchema,
  ShortcutSchema,
} from "../src/schemas/index.js";

const item: Item = {
  id: "item-1",
  snapshot: { kind: "word", text: "toaster", role: "body", w: 3, h: 1 },
  source: {
    lang: "en",
    pageId: 1,
    rev: 2,
    normVersion: 5,
    anchor: { kind: "text", block: { fp: 1, occ: 0, sec: 2, ord: 0, quote: "toaster", copies: 1 }, offset: 0 },
    context: { before: "", after: "toaster" },
  },
  held: false,
  acquiredAt: 0,
  origin: "local",
  season: "s0",
};

describe("requests: game → service worker", () => {
  it("are at version 1", () => {
    expect(MESSAGES_VERSION).toBe(1);
  });

  it.each([
    { v: 1, t: "game.ready", page: { lang: "en", pageId: 242672, rev: 1387199350 } },
    { v: 1, t: "game.ready", page: null },
    { v: 1, t: "game.resume", page: { lang: "en", pageId: 242672, rev: 1387199350 }, at: 1_764_600_000_123.5 },
    { v: 1, t: "game.resume", page: null, at: 0 },
    { v: 1, t: "game.toggle" },
    { v: 1, t: "game.shortcut" },
    { v: 1, t: "relay.pageLoaded", at: 1_764_600_000_000 },
    { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "add", item, expectedRev: 0 } },
    { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 7, payload: { kind: "hand", item: null } },
    { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 2, payload: { kind: "rest", itemId: "it-1" } },
    { v: 1, t: "game.claim", confirm: true, page: { lang: "en", pageId: 242672, rev: 1387199350 } },
    { v: 1, t: "game.claim", confirm: false, page: null },
    { v: 1, t: "notice.once", notice: "badges" },
    { v: 1, t: "game.linkUsed", linkText: "Steam whistle", held: null },
    { v: 1, t: "game.linkUsed", linkText: "Kettle", held: item },
    { v: 1, t: "game.state", hp: 80 },
    { v: 1, t: "game.state", questStep: "q1:start" },
    { v: 1, t: "game.state" },
    { v: 1, t: "inventory.get" },
    { v: 1, t: "telemetry.count", metric: "summons", value: 1 },
    { v: 1, t: "telemetry.count", metric: "frame_ms_bucket", value: 33 },
    { v: 1, t: "consent.set", telemetry: true, crashReports: false },
  ])("accepts $t", (msg) => {
    expect(ReqSchema.parse(msg)).toEqual(msg);
  });

  it.each([
    ["another version", { v: 2, t: "game.toggle" }],
    ["no version", { t: "game.toggle" }],
    ["game.ready without the page identity", { v: 1, t: "game.ready" }],
    ["game.ready with a bad page identity", { v: 1, t: "game.ready", page: { lang: "en", pageId: 0, rev: 1 } }],
    ["game.resume without the page identity", { v: 1, t: "game.resume", at: 0 }],
    ["game.resume without its activation", { v: 1, t: "game.resume", page: null }],
    ["relay.pageLoaded without its activation", { v: 1, t: "relay.pageLoaded" }],
    ["store.op outside a namespace", { v: 1, t: "store.op", ns: "tab-1", seq: 1, payload: { kind: "stow", expectedRev: 0 } }],
    ["store.op numbered from 0", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 0, payload: { kind: "stow", expectedRev: 0 } }],
    ["store.op with an unknown kind", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "drop" } }],
    ["game.claim without the page identity", { v: 1, t: "game.claim", confirm: true }],
    ["a notice not on the closed list", { v: 1, t: "notice.once", notice: "welcome back" }],
    ["relay.pageLoaded carrying data", { v: 1, t: "relay.pageLoaded", url: "https://en.wikipedia.org/wiki/X" }],
    ["an unknown type", { v: 1, t: "game.explode" }],
    ["messages the docs don't define yet", { v: 1, t: "progress.update", patch: {} }],
    ["an extra field", { v: 1, t: "game.toggle", url: "https://en.wikipedia.org/wiki/Toaster" }],
    ["a negative revision", { v: 1, t: "inventory.get", expectedRev: -1 }],
    ["a stale-proof operation without expectedRev", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "add", item } }],
    ["an invalid item", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "add", item: { ...item, season: "s1" }, expectedRev: 0 } }],
    ["a free-text item ID", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "remove", itemId: "the kettle", expectedRev: 0 } }],
    ["a metric off the closed list", { v: 1, t: "telemetry.count", metric: "page_title", value: 1 }],
    ["a metric value out of range", { v: 1, t: "telemetry.count", metric: "frame_ms_bucket", value: 17 }],
    ["text in a metric value", { v: 1, t: "telemetry.count", metric: "summons", value: "Toaster" }],
    ["negative health", { v: 1, t: "game.state", hp: -1 }],
    ["game.shortcut carrying data", { v: 1, t: "game.shortcut", name: "toggle-game" }],
    ["overlong link text", { v: 1, t: "game.linkUsed", linkText: "x".repeat(201), held: null }],
    ["a link used without saying what it carries", { v: 1, t: "game.linkUsed", linkText: "Kettle" }],
    ["what's in hand, unsaid", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "hand" } }],
    ["an invalid item in hand", { v: 1, t: "store.op", ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", seq: 1, payload: { kind: "hand", item: { ...item, held: "yes" } } }],
    ["the retired hand message (H1c: operations only)", { v: 1, t: "game.held", held: null }],
    ["a retired Store write (H1c: operations only)", { v: 1, t: "inventory.stow", expectedRev: 4 }],
    ["a link used carrying an invalid item", { v: 1, t: "game.linkUsed", linkText: "Kettle", held: { ...item, held: "yes" } }],
  ])("rejects %s", (_name, msg) => {
    expect(ReqSchema.safeParse(msg).success).toBe(false);
  });
});

describe("responses", () => {
  const InventoryRes = resSchema(InventorySchema);

  it("carry data on success", () => {
    const ok = { ok: true, data: { rev: 5, items: [item] } };
    expect(InventoryRes.parse(ok)).toEqual(ok);
    expect(resSchema(RevSchema).parse({ ok: true, data: { rev: 6 } })).toEqual({ ok: true, data: { rev: 6 } });
  });

  it.each(["stale", "invalid", "locked", "internal"])("carry the %s error", (error) => {
    expect(InventoryRes.parse({ ok: false, error })).toEqual({ ok: false, error });
  });

  it("carry the assigned shortcut, empty when Chrome dropped it", () => {
    for (const shortcut of ["Ctrl+Shift+X", "⇧⌘X", ""]) {
      expect(resSchema(ShortcutSchema).parse({ ok: true, data: { shortcut } })).toEqual({ ok: true, data: { shortcut } });
    }
    expect(ShortcutSchema.safeParse({ shortcut: "x".repeat(65) }).success).toBe(false);
    expect(ShortcutSchema.safeParse({ shortcut: "Ctrl+X", name: "toggle-game" }).success).toBe(false);
  });

  it("reject other errors, data on failure, or a missing body", () => {
    expect(InventoryRes.safeParse({ ok: false, error: "nope" }).success).toBe(false);
    expect(InventoryRes.safeParse({ ok: false, error: "stale", data: { rev: 1, items: [] } }).success).toBe(false);
    expect(InventoryRes.safeParse({ ok: true }).success).toBe(false);
    expect(InventoryRes.safeParse({ ok: true, data: { rev: -1, items: [] } }).success).toBe(false);
  });
});

describe("pushes: service worker → game", () => {
  it.each([
    { v: 1, t: "game.stop", reason: "dismiss" },
    { v: 1, t: "game.stop", reason: "moved" },
    { v: 1, t: "game.stop", reason: "update" },
    { v: 1, t: "game.claimRequest" },
  ])("accepts $t", (msg) => {
    expect(PushSchema.parse(msg)).toEqual(msg);
  });

  it("rejects unknown reasons and types", () => {
    expect(PushSchema.safeParse({ v: 1, t: "game.stop", reason: "bored" }).success).toBe(false);
    expect(PushSchema.safeParse({ v: 1, t: "game.ready" }).success).toBe(false);
  });
});

describe("consent record (Section 7.1)", () => {
  it("accepts both switches and when the player was asked", () => {
    const c = { telemetry: false, crashReports: true, askedAt: 1_764_600_000_000 };
    expect(ConsentSchema.parse(c)).toEqual(c);
    expect(ConsentSchema.safeParse({ telemetry: "yes", crashReports: true, askedAt: 0 }).success).toBe(false);
  });
});
