// The lab's glove as a hand (G2; architect's rulings, 2026-12-27). Playtest builds only: the
// props host installs it only there, and the physics' joint comes from @webwiz/sim's
// installGlove, which the release build never imports (the gate looks for its marker).
//
// A second holder, `lab-glove`, through the same request → grant as Jay's hand: a prop of
// ours is taken only once the room grants it to the glove; a piece is ours alone, held at once,
// as his hand holds one. Session-only: nothing it holds goes to the bag, the Store or a saved
// item. It takes anything on screen, holds it in its own plane with a capped joint, and lets go
// with the body's own velocity, sent to the room as a throw before the joint lets go.
import { anchorAt } from "@webwiz/adapters";
import { IMAGE_MATERIAL } from "@webwiz/content";
import type { RoomAuthority, Throw as ThrowMsg } from "@webwiz/protocol";
import { PX_PER_M } from "@webwiz/sim";
import type { Host, Prop, PropsOptions } from "./host";

/** The joint's cap: what Jay can carry (96 kg), lifted with a quarter to spare, N. */
export const gloveForceN = (gravityPx: number): number => IMAGE_MATERIAL.carryLimitKg * (gravityPx / PX_PER_M) * 1.25;

export type GloveTake = "held" | "asking" | "refused" | "none";

export const installGloveHand = (host: Host, o: PropsOptions, room: RoomAuthority) => {
  let held: Prop | null = null;
  let asking: Prop | null = null;
  const at = (x: number, y: number): Prop | undefined => {
    const near = new Set(host.geometry.bodiesIn({ x: x - 2, y: y - 2, w: 4, h: 4 }));
    for (const p of host.props.values()) {
      if (p.body === null || !near.has(p.body)) continue;
      if (p.phase !== "resting" && p.phase !== "flying") continue; // not in Jay's hand, not on its way
      return p;
    }
    return undefined;
  };
  const grip = (p: Prop, x: number, y: number): boolean => {
    const glove = host.physics?.glove;
    if (!glove || p.body === null || !glove.hold(p.body, x, y, gloveForceN(o.gravityPx))) return false;
    held = p;
    p.gloved = true;
    p.phase = "flying";
    return true;
  };
  return {
    /** Take what's at a document point: held now (a piece), asked of the room (a prop), refused, or nothing there. */
    take: (x: number, y: number): GloveTake => {
      if (held || asking || !host.physics?.glove) return "none";
      const p = at(x, y);
      if (!p) return "none";
      if (p.piece) return grip(p, x, y) ? "held" : "none";
      asking = p;
      void room.grab({ obj: p.obj, t: Math.max(0, o.now()) }).then((res) => {
        if (asking !== p) return;
        asking = null;
        if (!res.ok || !host.live(p) || (p.phase !== "resting" && p.phase !== "flying")) return;
        p.ownership = res.data.ownership;
        p.room = room;
        if (!grip(p, x, y)) p.phase = "flying"; // granted, but it moved off the point: it settles with the glove's room
      });
      return "asking";
    },
    /** Where the glove pulls to (document px): the joint takes it at the next step. */
    to: (x: number, y: number) => { if (held) host.physics?.glove?.target(x, y); },
    /** Let go: a piece at once; a prop once the room has its throw. */
    letGo: () => {
      asking = null;
      const p = held;
      if (!p || !host.physics?.glove) return;
      held = null;
      const done = () => { p.gloved = false; host.physics?.glove?.release(); };
      if (p.piece || !host.live(p)) { done(); return; }
      const s = host.physics.prop(p.body!);
      const msg: ThrowMsg = {
        obj: p.obj,
        ownership: p.ownership,
        from: { mode: "ground", at: anchorAt(host.read(), { x: s.x, y: s.y + s.h / 2 + 2 }) ?? p.anchor, facing: s.vx < 0 ? -1 : 1 },
        launch: { vx: s.vx / host.emPx, vy: s.vy / host.emPx },
        keyframes: [],
        rest: { on: p.anchor },
        flightMs: 0,
      };
      void room.throw(msg).then(done, done);
    },
    /** What the glove holds: its object, or null. */
    held: () => (held && host.live(held) ? held.obj : null),
  };
};
