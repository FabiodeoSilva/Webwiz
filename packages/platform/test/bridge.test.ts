import { describe, expect, it, vi } from "vitest";
import { ExtensionContextGone, createBridge, type RuntimeLike } from "../src/index.js";

const fakeRuntime = (id: string | undefined) => {
  const listeners = new Set<(m: unknown) => void>();
  const runtime: RuntimeLike & { id?: string } = {
    id,
    sendMessage: vi.fn(async (m: unknown) => ({ ok: true, data: m })),
    onMessage: { addListener: (cb) => listeners.add(cb), removeListener: (cb) => listeners.delete(cb) },
  };
  return { runtime, listeners };
};

describe("bridge (Sections 7.4 and 8)", () => {
  it("sends requests while the extension context is alive", async () => {
    const { runtime } = fakeRuntime("ext");
    const bridge = createBridge(() => runtime);
    expect(bridge.alive()).toBe(true);
    await expect(bridge.send({ v: 1, t: "game.toggle" })).resolves.toEqual({ ok: true, data: { v: 1, t: "game.toggle" } });
  });

  it("refuses to call into an orphaned context (after an extension update)", async () => {
    const { runtime } = fakeRuntime(undefined);
    const bridge = createBridge(() => runtime);
    expect(bridge.alive()).toBe(false);
    await expect(bridge.send({})).rejects.toBeInstanceOf(ExtensionContextGone);
    expect(runtime.sendMessage).not.toHaveBeenCalled();
  });

  it("treats a runtime that throws on access as gone", () => {
    const bridge = createBridge(() => {
      throw new Error("Extension context invalidated.");
    });
    expect(bridge.alive()).toBe(false);
  });

  it("listens for pushes and removes the listener on cleanup", () => {
    const { runtime, listeners } = fakeRuntime("ext");
    const handler = vi.fn();
    const stop = createBridge(() => runtime).listen(handler);
    for (const l of listeners) l({ v: 1, t: "game.stop", reason: "moved" });
    stop();
    expect(handler).toHaveBeenCalledOnce();
    expect(listeners.size).toBe(0);
  });
});
