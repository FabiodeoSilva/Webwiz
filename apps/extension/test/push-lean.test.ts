// The owner's zombie lean (2026-12-30): the drawing leans him into a push, so the game must tell
// it when he pushes: on the ground, facing a body beside him, walking into it or straining.
import { describe, expect, it } from "vitest";
import type { World } from "@webwiz/sim";
import { pushingNow } from "../lib/play";

type Contact = World["contacts"][number];
const contact = (normal: { x: number; y: number }, state: Contact["state"] = "resting") =>
  ({ key: "prop:1", id: 1, normal, impulse: 0, velocity: { x: 0, y: 0 }, after: { x: 0, y: 0 }, relative: { x: 0, y: 0 }, massKg: 2, state }) as Contact;
const world = (o: { vx?: number; facing?: -1 | 1; ground?: boolean; contacts?: Contact[]; straining?: boolean }) =>
  ({ wizard: { vx: o.vx ?? 0, facing: o.facing ?? 1, contact: { kind: o.ground === false ? "air" : "ground" } },
    contacts: o.contacts ?? [], straining: o.straining ? [{ key: "prop:1", left: 10 }] : [] }) as unknown as World;

describe("pushing: what the drawing leans into", () => {
  // The normal points from him to the body: a body on his right has n.x < 0 here, as meetMatter reads it.
  const right = contact({ x: -1, y: 0 });
  it("walking into a body beside him, facing it, on the ground", () => expect(pushingNow(world({ vx: 120, contacts: [right] }))).toBe(true));
  it("straining against one that won't move", () => expect(pushingNow(world({ vx: 0, straining: true, contacts: [right] }))).toBe(true));
  it("not facing away, standing still beside it, in the air, standing on it, or holding it", () => {
    expect(pushingNow(world({ vx: -120, facing: -1, contacts: [right] }))).toBe(false);
    expect(pushingNow(world({ vx: 0, contacts: [right] }))).toBe(false);
    expect(pushingNow(world({ vx: 120, ground: false, contacts: [right] }))).toBe(false);
    expect(pushingNow(world({ vx: 120, contacts: [contact({ x: 0, y: -1 })] }))).toBe(false);
    expect(pushingNow(world({ vx: 120, contacts: [contact({ x: -1, y: 0 }, "held")] }))).toBe(false);
  });
});
