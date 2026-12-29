// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createLabBridge } from "../lib/lab-bridge";
import { ALL_CHAMBERS, CHAMBERS, LAB_IMAGE_SRC, ROOM, checksOf, expected, hypothesisOf, renderWalk, roomNumber, sectionAt, sectionX, walkWidth } from "../lib/lab-chambers";
import { DEFAULT_TUNING } from "@webwiz/content";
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
  it("authors the whole walk as real DOM: each section's specimens inside its own stretch, one floor under all, no walls", () => {
    expect(new Set(ALL_CHAMBERS.map(c => c.id)).size).toBe(15);
    const arena = document.createElement("div");
    renderWalk(arena, ALL_CHAMBERS, (k: string) => k);
    expect(arena.querySelectorAll("script, button, form, iframe, a")).toHaveLength(0);
    // No sign to start on, and no walls (owner, 2026-12-27): only the floor is structure.
    expect(arena.querySelectorAll("[data-specimen=spawn], [data-specimen^=wall-]")).toHaveLength(0);
    const floor = [...arena.querySelectorAll<HTMLElement>("[data-room=room]")];
    expect(floor.map(e => e.dataset["specimen"])).toEqual(["floor"]);
    expect(parseFloat(floor[0]!.style.left)).toBe(0);
    expect(parseFloat(floor[0]!.style.width)).toBe(walkWidth(ALL_CHAMBERS.length));
    for (const [i, c] of ALL_CHAMBERS.entries()) {
      const named = [...arena.querySelectorAll<HTMLElement>(`[data-room=${c.id}][data-specimen]:not([data-specimen=label])`)].map(e => e.dataset["specimen"]);
      expect(named.length, c.id).toBeGreaterThan(0); // every section has something to test
      expect(new Set(named).size).toBe(named.length);
      for (const el of arena.querySelectorAll<HTMLElement>(`[data-room=${c.id}]`)) {
        const x = parseFloat(el.style.left), w = parseFloat(el.style.width || "0");
        expect(x, `${c.id} ${el.dataset["specimen"]}`).toBeGreaterThan(sectionX(i));
        expect(x + w, `${c.id} ${el.dataset["specimen"]}`).toBeLessThan(sectionX(i + 1));
        expect(sectionAt(x, ALL_CHAMBERS.length)).toBe(i);
      }
    }
    for (const image of arena.querySelectorAll("img")) expect(image.src).toBe(LAB_IMAGE_SRC);
    // The floor, the plinth, the steps and the movement stones are paint the game keeps whole (rounded, as on real pages).
    const stone = [...arena.querySelectorAll<HTMLElement>("[data-room=room], [data-specimen^=step-], [data-specimen=plinth], [data-specimen=pillar], [data-specimen=low-stone], [data-specimen=shelf][data-room=walls]")];
    expect(stone.length).toBeGreaterThanOrEqual(8);
    for (const el of stone) expect(el.style.borderRadius).not.toBe("");
    const shell = arena.querySelector<HTMLElement>("p[data-room=open][data-specimen=shell]")!;
    expect(shell.style.borderTop).toBe("0px");
    expect(shell.textContent).toBe("PIXEL");
    expect(shell.childNodes).toHaveLength(1);
  });
  it("keeps the walk passable: each block of paint can be jumped onto, or leaves room to crouch under it", () => {
    const arena = document.createElement("div");
    renderWalk(arena, ALL_CHAMBERS, (k: string) => k);
    // A held jump and the air jump, with room for a late second press (a double jump reaches 200 of 236 px by hand).
    const t = DEFAULT_TUNING, reach = 0.8 * (t.jumpSpeed ** 2 / (2 * t.gravity)) * (1 + Math.min(1, t.airJumps));
    for (const el of arena.querySelectorAll<HTMLElement>("div[data-specimen]")) {
      if (el.dataset["room"] === "room" || !el.style.backgroundColor) continue;
      const top = parseFloat(el.style.top), bottom = top + parseFloat(el.style.height);
      const climb = ROOM.floor - top, under = ROOM.floor - bottom;
      expect(climb <= reach || under >= t.crouchHeight, `${el.dataset["room"]} ${el.dataset["specimen"]}: ${climb} px up, ${under} px under`).toBe(true);
    }
  });
  it("finds the section a place along the walk is in, and keeps the ends to the first and last", () => {
    expect(sectionAt(0, 15)).toBe(0);
    expect(sectionAt(sectionX(3) + 1, 15)).toBe(3);
    expect(sectionAt(sectionX(4) - 1, 15)).toBe(3);
    expect(sectionAt(walkWidth(15), 15)).toBe(14);
  });
  it("quotes what the settings in use say: speeds, the run's ramp, and a held jump's rise from its speed and gravity", () => {
    const t = { ...DEFAULT_TUNING, walkSpeed: 220, runSpeed: 290, runRampTime: 0.4, sprintSpeed: 420, jumpSpeed: 720, gravity: 2200, airJumps: 1 };
    expect(expected("walk", t, 100)).toBe("2.20");
    expect(expected("run", t, 100)).toBe("2.90");
    expect(expected("ramp", t, 100)).toBe("0.40");
    expect(expected("sprint", t, 100)).toBe("4.20");
    // 720² / (2 · 2200) = 117.8 px smooth; stepped at 60 a second as the game does, 111.9 px.
    expect(expected("jump", t, 100)).toBe("1.12");
    expect(expected("jump2", t, 100)).toBe("2.24");
    expect(expected("jump2", { ...t, airJumps: 0 }, 100)).toBe("1.12");
  });
  it("gives every section a hypothesis and two to five checks, each with its method, all in the locale file; quoted checks say $1", () => {
    const keys = messages as Record<string, { message: string }>;
    for (const [i, c] of ALL_CHAMBERS.entries()) {
      expect(c.checks.length).toBeGreaterThanOrEqual(2);
      expect(c.checks.length).toBeLessThanOrEqual(5);
      expect(keys[c.title]?.message).toBeTruthy();
      expect(keys[hypothesisOf(c)]?.message, hypothesisOf(c)).toBeTruthy();
      for (const k of checksOf(c)) {
        expect(keys[k.key]?.message, k.key).toBeTruthy();
        expect(keys[k.hint]?.message, k.hint).toBeTruthy();
        for (const [n] of k.quotes.entries()) expect(keys[k.key]!.message, k.key).toContain(`$${n + 1}`);
        if (!k.quotes.length) expect(keys[k.key]!.message, k.key).not.toContain("$1");
        for (const r of k.readings) expect(keys[`labRead_${r}`]?.message, r).toBeTruthy();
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
  it("keeps what moves out of the sky's big drawing: twinkles and wind are in the small layer over it, clear of the dunes", () => {
    // In the sky itself each twinkle repainted all of it, every frame (owner, 2026-12-27: a slow lab).
    const host = document.createElement("div");
    const t = (k: string) => (messages as Record<string, { message: string }>)[k]?.message ?? k;
    renderSky(host, { x: ROOM.x, width: 9000, floor: ROOM.floor, height: 700, pxPerMetre: 60, unit: "m", sections: 9 }, 7, t);
    const sky = host.querySelector("svg.sky")!, live = host.querySelector("svg.sky-live")!;
    expect(sky.nextElementSibling).toBe(live);
    expect(sky.querySelectorAll(".tw, .wind")).toHaveLength(0);
    expect(live.querySelectorAll(".tw").length).toBeGreaterThan(20);
    expect(live.querySelectorAll(".wind").length).toBeGreaterThan(0);
    expect(live.querySelectorAll("*").length).toBeLessThan(sky.querySelectorAll("*").length / 5);
    for (const c of live.querySelectorAll("circle")) expect(Number(c.getAttribute("cy"))).toBeLessThan(ROOM.floor - 150);
  });
});
