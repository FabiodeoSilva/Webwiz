import { describe, expect, it, vi } from "vitest";
import type { Coordinator } from "../lib/sw/coordinator";
import { handleMessage } from "../lib/sw/router";
import { GHOST_VERSION, packFrames, toBase64 } from "@webwiz/protocol";

const RUNTIME = "ext-id";
const sender = {
  id: RUNTIME,
  url: "https://en.wikipedia.org/wiki/Toaster",
  frameId: 0,
  documentId: "DOC-A",
  documentLifecycle: "active",
  tab: { id: 4, url: "https://en.wikipedia.org/wiki/Toaster" },
};
/** The sending document as the coordinator sees it (H1). */
const from = { tabId: 4, documentId: "DOC-A", frameId: 0, lifecycle: "active" };
const NS = "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13";
const page = { lang: "en", pageId: 242672, rev: 1387199350 };

const fakeCoordinator = () =>
  ({
    gameReady: vi.fn(async (): Promise<unknown> => ({ held: null, consent: { telemetry: false, crashReports: false, asked: false }, ns: NS, keptInHand: false })),
    op: vi.fn(async () => ({ seq: 1, status: "ok", committedRev: 1, currentRev: 1, state: { rev: 1, items: [] } })),
    linkUsed: vi.fn(async () => true),
    gameDismissed: vi.fn(async () => undefined),
    relayPageLoaded: vi.fn(async () => true),
    shortcut: vi.fn(async () => "Ctrl+Shift+X"),
    crash: vi.fn(async () => undefined),
    setConsent: vi.fn(async (change: { telemetry?: boolean; crashReports?: boolean }) => ({ telemetry: change.telemetry ?? false, crashReports: change.crashReports ?? true, asked: true })),
    consent: vi.fn(async () => ({ telemetry: false, crashReports: true, asked: true })),
    gameSample: vi.fn(async () => undefined),
    saveGhost: vi.fn(async () => true),
    ghostRuns: vi.fn(async () => []),
  }) as unknown as Coordinator &
    Record<
      "gameReady" | "op" | "linkUsed" | "held" | "gameDismissed" | "relayPageLoaded" | "shortcut" | "crash" | "setConsent" | "consent" | "gameSample" | "saveGhost" | "ghostRuns",
      ReturnType<typeof vi.fn>
    >;

describe("message router: every message is checked first (Section 10.1)", () => {
  it.each([
    ["another extension", { ...sender, id: "someone-else" }],
    ["a page that isn't Wikipedia", { ...sender, url: "https://example.org/", tab: { id: 4, url: "https://example.org/" } }],
    ["no tab (an extension page)", { id: RUNTIME, url: "chrome-extension://ext-id/options.html" }],
  ])("refuses a message from %s", async (_name, from) => {
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "game.ready", page }, from, RUNTIME, c)).toEqual({ ok: false, error: "invalid" });
    expect(c.gameReady).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown type", { v: 1, t: "game.explode" }],
    ["another version", { v: 2, t: "game.toggle" }],
    ["game.ready without a page", { v: 1, t: "game.ready" }],
    ["text", "game.ready"],
  ])("refuses %s", async (_name, msg) => {
    expect(await handleMessage(msg, sender, RUNTIME, fakeCoordinator())).toEqual({ ok: false, error: "invalid" });
  });

  it("refuses page.style: the game owns its hole sheet now (H2), the worker styles no page", async () => {
    const IMG = "body > *:nth-child(1) > *:nth-child(7) > *:nth-child(1)";
    expect(await handleMessage({ v: 1, t: "page.style", hidden: [IMG], previous: null }, sender, RUNTIME, fakeCoordinator())).toEqual({ ok: false, error: "invalid" });
  });

  it("dispatches game.ready with the sending document and the page; stale when it doesn't hold the game (H1, T8)", async () => {
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "game.ready", page }, sender, RUNTIME, c)).toEqual({ ok: true, data: { held: null, consent: { telemetry: false, crashReports: false, asked: false }, ns: NS, keptInHand: false } });
    expect(c.gameReady).toHaveBeenCalledWith(from, page);
    c.gameReady.mockResolvedValueOnce(null);
    expect(await handleMessage({ v: 1, t: "game.ready", page }, sender, RUNTIME, c)).toEqual({ ok: false, error: "stale" });
  });

  it("a sender without a documentId or frame never reads as the holder", async () => {
    const c = fakeCoordinator();
    await handleMessage({ v: 1, t: "game.ready", page }, { id: RUNTIME, url: sender.url, tab: sender.tab }, RUNTIME, c);
    expect(c.gameReady).toHaveBeenCalledWith({ tabId: 4, documentId: "", frameId: -1, lifecycle: undefined }, page);
  });

  it("dispatches store.op with the sending document, and refuses one outside the schema", async () => {
    const c = fakeCoordinator();
    const op = { ns: NS, seq: 1, payload: { kind: "stow", expectedRev: 0 } };
    expect(await handleMessage({ v: 1, t: "store.op", ...op }, sender, RUNTIME, c)).toMatchObject({ ok: true, data: { status: "ok" } });
    expect(c.op).toHaveBeenCalledWith(from, op);
    expect(await handleMessage({ v: 1, t: "store.op", ...op, seq: 0 }, sender, RUNTIME, c)).toEqual({ ok: false, error: "invalid" });
    expect(c.op).toHaveBeenCalledTimes(1);
  });

  it("dispatches game.linkUsed, and answers stale when the sender's tab doesn't hold the game", async () => {
    const c = fakeCoordinator();
    const msg = { v: 1, t: "game.linkUsed", linkText: "Kettle", held: null };
    expect(await handleMessage(msg, sender, RUNTIME, c)).toEqual({ ok: true, data: null });
    expect(c.linkUsed).toHaveBeenCalledWith(from, "Kettle", null);
    c.linkUsed.mockResolvedValueOnce(false);
    expect(await handleMessage(msg, sender, RUNTIME, c)).toEqual({ ok: false, error: "stale" });
  });

  it("dispatches game.toggle and relay.pageLoaded", async () => {
    const c = fakeCoordinator();
    await handleMessage({ v: 1, t: "game.toggle" }, sender, RUNTIME, c);
    await handleMessage({ v: 1, t: "relay.pageLoaded", at: 1_764_600_000_000.5 }, sender, RUNTIME, c);
    expect(c.gameDismissed).toHaveBeenCalledWith(from);
    expect(c.relayPageLoaded).toHaveBeenCalledWith(from, 1_764_600_000_000.5);
  });

  it("passes a valid crash report on (the worker keeps it only with consent) and refuses any other shape", async () => {
    const report = {
      v: 1,
      where: "game",
      errorClass: "TypeError",
      frames: [{ file: "game.js", line: 1, col: 2 }],
      commands: [],
      env: { ext: "0.1.0", browser: { family: "chrome", major: 142 }, os: "linux", skin: "vector-2022", density: "B" },
    };
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "crash.report", report }, sender, RUNTIME, c)).toEqual({ ok: true, data: null });
    expect(await handleMessage({ v: 1, t: "crash.report", report: { ...report, message: "Toaster" } }, sender, RUNTIME, c)).toEqual({ ok: false, error: "invalid" });
    expect(c.crash).toHaveBeenCalledTimes(1);
    expect([c.gameReady, c.gameDismissed, c.relayPageLoaded].every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it("passes consent.set on, and answers with consent as saved", async () => {
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "consent.set", telemetry: true, crashReports: false }, sender, RUNTIME, c)).toEqual({ ok: true, data: { telemetry: true, crashReports: false, asked: true } });
    expect(c.setConsent).toHaveBeenCalledWith({ telemetry: true, crashReports: false });
  });

  it("passes on only the switch that changed (R3), and refuses a consent.set that changes none", async () => {
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "consent.set", telemetry: true }, sender, RUNTIME, c)).toEqual({ ok: true, data: { telemetry: true, crashReports: true, asked: true } });
    expect(c.setConsent).toHaveBeenLastCalledWith({ telemetry: true });
    expect(await handleMessage({ v: 1, t: "consent.set" }, sender, RUNTIME, c)).toEqual({ ok: false, error: "invalid" });
    expect(c.setConsent).toHaveBeenCalledTimes(1);
  });

  it("answers consent.get with consent as the worker has it (R3)", async () => {
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "consent.get" }, sender, RUNTIME, c)).toEqual({ ok: true, data: { telemetry: false, crashReports: true, asked: true } });
  });

  it("takes only frame buckets from the game, in the closed list's bounds", async () => {
    const c = fakeCoordinator();
    expect(await handleMessage({ v: 1, t: "telemetry.count", metric: "frame_ms_bucket", value: 16 }, sender, RUNTIME, c)).toEqual({ ok: true, data: null });
    expect(c.gameSample).toHaveBeenCalledWith({ metric: "frame_ms_bucket", value: 16 });
    for (const [metric, value] of [["frame_ms_bucket", 17], ["summons", 1], ["session_length_s", 60], ["items_carried", 1]] as const) {
      expect(await handleMessage({ v: 1, t: "telemetry.count", metric, value }, sender, RUNTIME, c)).toEqual({ ok: false, error: "invalid" });
    }
    expect(c.gameSample).toHaveBeenCalledTimes(1);
  });

  it("keeps a checked ghost run and lists a page's runs (S12)", async () => {
    const c = fakeCoordinator();
    const frames = toBase64(packFrames([{ mode: "ground", block: 0, at: { kind: "text", offset: 1 }, facing: 1 }]));
    const run = { v: GHOST_VERSION, page, recordedAt: 1, widthPx: 1280, blocks: [{ fp: 1, occ: 0, sec: 2, ord: 0, quote: "x" }], frames, events: [] };
    expect(await handleMessage({ v: 1, t: "ghost.save", run }, sender, RUNTIME, c)).toEqual({ ok: true, data: null });
    expect(c.saveGhost).toHaveBeenCalledWith(run);
    expect(await handleMessage({ v: 1, t: "ghost.save", run: { ...run, blocks: [] } }, sender, RUNTIME, c)).toEqual({ ok: false, error: "invalid" }); // a frame outside the table
    expect(c.saveGhost).toHaveBeenCalledTimes(1);
    expect(await handleMessage({ v: 1, t: "ghost.list", page }, sender, RUNTIME, c)).toEqual({ ok: true, data: { runs: [] } });
    expect(c.ghostRuns).toHaveBeenCalledWith(page);
  });

  it("answers a relay with stale once no game is active, so it stops reporting", async () => {
    const c = fakeCoordinator();
    c.relayPageLoaded.mockResolvedValueOnce(false);
    expect(await handleMessage({ v: 1, t: "relay.pageLoaded", at: 1 }, sender, RUNTIME, c)).toEqual({ ok: false, error: "stale" });
  });

  it("answers game.shortcut with the assigned shortcut", async () => {
    expect(await handleMessage({ v: 1, t: "game.shortcut" }, sender, RUNTIME, fakeCoordinator())).toEqual({ ok: true, data: { shortcut: "Ctrl+Shift+X" } });
  });

  it("answers internal for valid messages not handled yet", async () => {
    expect(await handleMessage({ v: 1, t: "inventory.get" }, sender, RUNTIME, fakeCoordinator())).toEqual({ ok: false, error: "internal" });
  });

  it("answers internal when handling fails", async () => {
    const c = fakeCoordinator();
    c.relayPageLoaded.mockRejectedValueOnce(new Error("storage unavailable"));
    expect(await handleMessage({ v: 1, t: "relay.pageLoaded", at: 1 }, sender, RUNTIME, c)).toEqual({ ok: false, error: "internal" });
  });
});
