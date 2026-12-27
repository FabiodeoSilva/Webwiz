// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createLabBridge } from "../lib/lab-bridge";
import { ALL_CHAMBERS, CHAMBERS, LAB_IMAGE_SRC, ROOM, checksOf, renderRoom, roomNumber } from "../lib/lab-chambers";
import messages from "../public/_locales/en/messages.json";
import { renderSky } from "../lib/lab-sky";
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
  it("authors each room as real DOM, one per page, with its specimens inside its walls", () => {
    expect(new Set(ALL_CHAMBERS.map(c => c.id)).size).toBe(13);
    for (const c of ALL_CHAMBERS) {
      const arena = document.createElement("div");
      renderRoom(arena, c.id, (k: string) => k);
      // No sign to start on (owner, 2026-12-27): Jay starts on the sand, at #lab-start outside the room.
      expect(arena.querySelectorAll("[data-specimen=spawn]")).toHaveLength(0);
      expect([...arena.querySelectorAll("p")].map(e => e.textContent)).not.toContain("labSpawn");
      expect(arena.querySelectorAll("script, button, form, iframe, a")).toHaveLength(0);
      const named = [...arena.querySelectorAll<HTMLElement>(`[data-room=${c.id}][data-specimen]:not([data-specimen=label])`)].map(e => e.dataset["specimen"]);
      expect(named.length).toBeGreaterThan(0); // every room has something to test
      expect(new Set(named).size).toBe(named.length);
      for (const image of arena.querySelectorAll("img")) expect(image.src).toBe(LAB_IMAGE_SRC);
      // Specimens stay between the room's walls.
      for (const el of arena.querySelectorAll<HTMLElement>(`[data-room=${c.id}]`)) {
        const x = parseFloat(el.style.left), w = parseFloat(el.style.width || "0");
        expect(x).toBeGreaterThan(ROOM.x);
        expect(x + w).toBeLessThan(ROOM.x + ROOM.width);
      }
      // The room's structure, the plinth and the steps are paint the game keeps whole (rounded, as on real pages).
      const stone = [...arena.querySelectorAll<HTMLElement>("[data-room=room], [data-specimen^=step-], [data-specimen=plinth]")];
      expect(stone.length).toBeGreaterThanOrEqual(3);
      for (const el of stone) expect(el.style.borderRadius).not.toBe("");
    }
    const arena = document.createElement("div");
    renderRoom(arena, "open", (k: string) => k);
    const shell = arena.querySelector<HTMLElement>("p[data-room=open][data-specimen=shell]")!;
    expect(shell.style.borderTop).toBe("0px");
    expect(shell.textContent).toBe("PIXEL");
    expect(shell.childNodes).toHaveLength(1);
  });
  it("gives every room two or three named checks, each with a hint, all in the locale file", () => {
    const keys = messages as Record<string, { message: string }>;
    for (const [i, c] of ALL_CHAMBERS.entries()) {
      expect(c.checks).toBeGreaterThanOrEqual(2);
      expect(c.checks).toBeLessThanOrEqual(3);
      expect(keys[c.title]?.message).toBeTruthy();
      for (const k of checksOf(c)) {
        expect(keys[k.key]?.message, k.key).toBeTruthy();
        expect(keys[k.hint]?.message, k.hint).toBeTruthy();
      }
      expect(roomNumber(i)).toMatch(/^\d\d$/);
    }
    expect(CHAMBERS.length).toBeGreaterThan(0);
  });
  it("draws draft 1's night: two different named constellations and the glove on its hook, all from locale text", () => {
    const host = document.createElement("div");
    const t = (k: string) => (messages as Record<string, { message: string }>)[k]?.message ?? `missing:${k}`;
    for (const seed of [7, 8, 9]) {
      host.replaceChildren();
      renderSky(host, { x: ROOM.x, width: ROOM.width, floor: ROOM.floor, height: 700, pxPerMetre: 60, unit: "m" }, seed, t);
      const names = [...host.querySelectorAll(".constellation text")].map((e) => e.textContent);
      expect(names).toHaveLength(2);
      expect(new Set(names).size).toBe(2);
      expect(host.querySelector(".glove-stand text")?.textContent).toBe(t("labGloveStand"));
      expect(host.textContent).not.toContain("missing:");
    }
  });
});
