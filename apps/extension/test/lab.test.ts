// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createLabBridge } from "../lib/lab-bridge";
import { CHAMBERS, LAB_IMAGE_SRC, renderChamber } from "../lib/lab-chambers";
import type { Item } from "@webwiz/protocol";

const NS = "11111111-1111-4111-8111-111111111111";
const OTHER_NS = "22222222-2222-4222-8222-222222222222";
const item: Item = { id: "lab-item", snapshot: { kind: "word", text: "PIXEL", role: "body", w: 40, h: 20 }, held: false, acquiredAt: 1, origin: "local", season: "s0" };
const call = (t: string, fields: Record<string, unknown> = {}) => ({ v: 1, t, ...fields });
describe("private physics laboratory", () => {
  it("uses the real Store's revisions and retry decisions, with no shared inventory", async () => {
    const a = createLabBridge(NS), b = createLabBridge(OTHER_NS);
    const op = call("store.op", { ns: NS, seq: 1, payload: { kind: "add", expectedRev: 0, item } });
    expect(await a.send(op)).toMatchObject({ ok: false });
    expect(await a.send(call("game.ready"))).toMatchObject({ ok: true, data: { ns: NS, consent: { telemetry: false, crashReports: false } } });
    expect(await b.send(call("game.ready"))).toMatchObject({ ok: true });
    const first = await a.send(op);
    expect(first).toMatchObject({ ok: true, data: { status: "ok", committedRev: 1 } });
    expect(await a.send(op)).toEqual(first);
    expect(await b.send(op)).toMatchObject({ ok: true, data: { status: "expired" } });
    expect(await a.send(call("inventory.get"))).toMatchObject({ ok: true, data: { rev: 1, items: [item] } });
    expect(await b.send(call("inventory.get"))).toEqual({ ok: true, data: { rev: 0, items: [] } });
    expect(await a.send(call("game.toggle"))).toMatchObject({ ok: true });
    expect(await a.send(call("game.resume"))).toEqual({ ok: true, data: null });
  });
  it("does not enable telemetry, navigate or save ghosts, even when requested", async () => {
    const bridge = createLabBridge(NS);
    await bridge.send(call("game.ready"));
    await bridge.send(call("consent.set", { telemetry: true, crashReports: true }));
    await bridge.send(call("ghost.save", { run: {} }));
    expect(await bridge.send(call("game.resume"))).toMatchObject({ ok: true, data: { consent: { telemetry: false, crashReports: false } } });
    expect(await bridge.send(call("ghost.list"))).toEqual({ ok: true, data: { runs: [] } });
    expect(await bridge.send(call("game.navigate"))).toMatchObject({ ok: false });
    expect(await bridge.send(call("store.op", { ns: NS, seq: 1, payload: { kind: "add", item: {} } }))).toMatchObject({ ok: false });
  });
  it("authors nine real DOM chambers, not simulated or scripted pieces", () => {
    expect(new Set(CHAMBERS.map(c => c.id)).size).toBe(9);
    for (const c of CHAMBERS) {
      const arena = document.createElement("div");
      renderChamber(arena, c.id, k => k);
      expect(arena.querySelector("p[data-specimen=spawn]")).not.toBeNull();
      expect(arena.querySelectorAll("script, button, form, iframe, a")).toHaveLength(0);
      const named = [...arena.querySelectorAll<HTMLElement>("[data-specimen]:not([data-specimen=label])")].map(e => e.dataset["specimen"]);
      expect(new Set(named).size).toBe(named.length);
      for (const image of arena.querySelectorAll("img")) expect(image.src).toBe(LAB_IMAGE_SRC);
    }
    const open = document.createElement("div");
    renderChamber(open, "open", k => k);
    const shell = open.querySelector<HTMLElement>("p[data-specimen=shell]")!;
    expect(shell.style.borderTop).toBe("0px");
    expect(shell.textContent).toBe("PIXEL");
    expect(shell.childNodes).toHaveLength(1);
  });
});
