// Two states, one body (ADR-032, amended with the owner; the spike, preview builds only).
// In control, his controller moves him exactly as before: `step` runs untouched. Out of control
// (an outside speed over looseSpeedPx, or a fall past looseDropPx), his body is a dynamic body
// in the engine (physics `launchJay`), and he goes where the engine takes him: what he meets, he
// strikes by L4–L6, in every direction, with no judges and no ledge catches. Once he rests on
// something, he gets up (getUpSteps, his input ignored), and the controller takes him from where
// he lies. The switch is the only rule.
import type { JayBodyTuning, JayMatter } from "@webwiz/content";
import type { Command } from "@webwiz/protocol";
import type { DropWatch } from "./impacts.js";
import type { LooseJay } from "./physics.js";
import { step, type StepEvent, type World } from "./world.js";

export type JayState =
  | { mode: "control" }
  /** His body is the engine's; `still` counts his steps at rest; `angle` is his body's, rad. */
  | { mode: "loose"; still: number; angle: number }
  /** Getting up where he came to rest: steps left, his input ignored. */
  | { mode: "getup"; left: number };
export const createJayState = (): JayState => ({ mode: "control" });

export type JayBodyPhysics = {
  launchJay: (b: { x: number; y: number; w: number; h: number; vx: number; vy: number }, massKg: number, gravityScale: number, t: JayBodyTuning) => boolean;
  jayLoose: () => LooseJay | null;
  landJay: () => void;
};

/** His speed that only an outside push gives: sideways or up (his fall is counted by its drop). */
const outsideSpeed = (vx: number, vy: number) => Math.hypot(vx, Math.min(0, vy));

/**
 * One step of Jay, in place of `step(world, commands, dt)`: the controller in control, the
 * engine's body out of control. Run it after the physics step, as `step` is.
 */
export const stepJay = (
  o: { world: World; physics: JayBodyPhysics; state: { current: JayState }; matter: Pick<JayMatter, "jayMassKg">; body: JayBodyTuning; watch: DropWatch },
  commands: readonly Command[],
  dt: number,
): StepEvent[] => {
  const w = o.world.wizard;
  const s = o.state.current;
  if (s.mode === "control") {
    const fell = o.watch.top === null || w.contact.kind !== "air" ? 0 : w.y - o.watch.top;
    if (outsideSpeed(w.vx, w.vy) > o.body.looseSpeedPx || fell > o.body.looseDropPx) {
      const t = o.world.tuning;
      const launched = o.physics.launchJay(
        { x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, vx: w.vx, vy: w.vy },
        o.matter.jayMassKg,
        t.fallGravityMultiplier,
        o.body,
      );
      if (launched) {
        w.contact = { kind: "air" };
        o.state.current = { mode: "loose", still: 0, angle: 0 };
        return [];
      }
    }
    return step(o.world, commands, dt);
  }
  if (s.mode === "loose") {
    const b = o.physics.jayLoose();
    if (!b) {
      o.state.current = { mode: "control" };
      return step(o.world, commands, dt);
    }
    w.x = b.x - w.w / 2;
    w.y = b.y - w.h / 2;
    w.vx = b.vx;
    w.vy = b.vy;
    w.contact = { kind: "air" };
    const resting = b.supported && Math.hypot(b.vx, b.vy) < o.body.restSpeedPx;
    const still = resting ? s.still + 1 : 0;
    if (still < o.body.restSteps) {
      o.state.current = { mode: "loose", still, angle: b.angle };
      return [];
    }
    // At rest: upright where he lies, his feet at his body's lowest point.
    const c = Math.abs(Math.cos(b.angle)), sn = Math.abs(Math.sin(b.angle));
    const bottom = b.y + (sn * w.w + c * w.h) / 2;
    o.physics.landJay();
    w.x = Math.min(Math.max(0, b.x - w.w / 2), o.world.level.width - w.w);
    w.y = bottom - w.h;
    // Lying across stone, he stands on it: never inside a solid (B4-01).
    for (let i = 0; i < 4; i++) {
      const inside = o.world.level.solidsIn(w.x, w.y, w.x + w.w, w.y + w.h).filter((q) => w.x < q.x + q.w && w.x + w.w > q.x && w.y < q.y + q.h && w.y + w.h > q.y);
      if (inside.length === 0) break;
      w.y = Math.min(...inside.map((q) => q.y)) - w.h;
    }
    w.vx = 0;
    w.vy = 0;
    o.watch.top = null;
    o.state.current = { mode: "getup", left: o.body.getUpSteps };
    return step(o.world, [], dt);
  }
  const left = s.left - 1;
  o.state.current = left > 0 ? { mode: "getup", left } : { mode: "control" };
  return step(o.world, [], dt);
};
