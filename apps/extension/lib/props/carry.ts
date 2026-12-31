// Carry (P2 A1): a prop in hand, put down or thrown through the room, and settling.
import { anchorAt } from "@webwiz/adapters";
import type { Anchor, Rest, Settle, Throw as ThrowMsg } from "@webwiz/protocol";
import { JAY_CARRY_PX } from "@webwiz/render";
import type { Wizard } from "@webwiz/sim";
import { imageThrowFactor } from "../image-weight";
import { THROW_SHARE, PLACE_GAP_PX, PLACE_LIFT_PX, type Point, type Throw, type Prop, BOUNCE_MIN_PX_S, MAX_KEYFRAMES, type PropsOptions, type Host } from "./host";

export const installCarry = (host: Host, o: PropsOptions): void => {
  /** Where a put-down prop's centre goes: just in front of the wizard's feet, its bottom on his line, inside the page. */
  /** The prop's bottom meets the painted hand; the kinematic body uses the same fixed socket. */
  host.carryAt = (w: { x: number; y: number; w: number; h: number }, p: Prop) => ({ x: w.x + w.w / 2, y: w.y + w.h - JAY_CARRY_PX - p.size.h / 2 });
  /** How far the drawn prop in hand has moved relative to the drawn wizard since it was taken (end-to-end checks: 0). */

  host.placeAt = (w: Wizard, prop: Prop): { x: number; y: number } => {
    const half = prop.size.w / 2;
    const x = w.x + w.w / 2 + w.facing * (w.w / 2 + half + PLACE_GAP_PX);
    const width = host.level?.width ?? Infinity;
    return { x: Math.min(Math.max(x, half), width - half), y: w.y + w.h - prop.size.h / 2 - PLACE_LIFT_PX };
  };

  /**
   * The launch of a throw (ADR-024, decision 1): toward the pointer when there's an
   * aim, else forward; "drop" lets go where it is (end-to-end builds).
   */
  host.launchOf = (wizard: Wizard, from: { x: number; y: number }, how: Throw): { vx: number; vy: number } => {
    const cap = host.physics!.speedCapPx;
    if (how === "drop") return { vx: 0, vy: 0 };
    if (how !== "forward") {
      const dx = how.x - from.x;
      const dy = how.y - from.y;
      const d = Math.hypot(dx, dy);
      if (d >= 1) return { vx: (dx / d) * cap * THROW_SHARE, vy: (dy / d) * cap * THROW_SHARE };
    }
    return { vx: wizard.facing * cap * 0.7, vy: -cap * 0.3 };
  };

  /** One physical release operation. The authority policy determines when
   * it is called, not how a body is launched or placed. False when a throw found no room
   * (triage ruling 3): it stays in his hand and he strains. */
  host.launchMatter = (prop: Prop, v: Point, spot: Point | null, facing?: 1 | -1): boolean => {
    if (!host.physics || prop.body===null) return false;
    if (spot) {
      const s=host.physics.prop(prop.body);
      if (host.physics.fixtureBody(prop.body)) host.physics.placeProp(prop.body,s.x,s.y,s.angle);
      else host.physics.placeProp(prop.body,spot.x,spot.y);
    } else if (!host.physics.throwProp(prop.body,v.x,v.y,facing)) {
      prop.phase="carried";
      strainInHand(prop);
      return false;
    }
    prop.phase="flying";
    return true;
  };
  /** A release with no room to let go (ruling 3): a strain where it is, until he lets go of the key. */
  const strainInHand = (prop: Prop): void => {
    if (!host.physics || prop.body === null) return;
    const s = host.physics.prop(prop.body);
    host.refuseHeavy({ box: { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h }, at: { x: s.x, y: s.y } }, false);
  };

  /**
   * Let go of what's carried, through the room (throw.request → confirmed): thrown
   * (`how`), or put down upright at the wizard's feet, resting on his line (`place`).
   */
  host.release = (wizard: Wizard, how: Throw | "place") => {
    const prop = host.carried();
    if (!prop || prop.phase !== "carried" || prop.body === null || !host.physics) return;
    const s = host.physics.prop(prop.body);
    const launch = how === "place" ? { vx: 0, vy: 0 } : host.launchOf(wizard, s, how);
    // Reduce the confirmed launch itself, not just the rendered motion.
    // Mass is frozen at extraction and already known by the physics wrapper.
    const factor = __PHYSICS_PREVIEW__ && ((o.physicalImages && prop.snapshot.kind === "image") || host.physics.fixtureBody(prop.body)) ? imageThrowFactor(host.physics.mass(prop.body)) : 1;
    const v = { vx: launch.vx * factor, vy: launch.vy * factor };
    const spot = how === "place" ? host.placeAt(wizard, prop) : null;
    // No room to let go where it is (ruling 3): nothing is asked of the room; it stays in his hand.
    if (!spot && !host.physics.mayRelease(prop.body, v.vx, v.vy, wizard.facing)) { strainInHand(prop); return; }
    if (prop.piece) {
      // Ephemeral matter is local; saved objects wait for the room.
      host.launchMatter(prop,{x:v.vx,y:v.vy},spot,wizard.facing);
      return;
    }
    const here = anchorAt(host.read(), { x: s.x, y: s.y + s.h / 2 + 2 }) ?? prop.anchor;
    const predicted: Rest = { on: prop.anchor };
    // No home on this page (M2 S3): it rests here, in the Store first, and comes back
    // to the bag when the wizard leaves. A homed prop heals home instead. (Read while
    // it's still "carried": heldItem() is only for a prop in hand.)
    const kept = prop.target === null ? host.heldItem() : null;
    prop.phase = "throwing";
    const msg: ThrowMsg = {
      obj: prop.obj,
      ownership: prop.ownership,
      from: { mode: "ground", at: here, facing: wizard.facing },
      launch: { vx: v.vx / host.emPx, vy: v.vy / host.emPx },
      keyframes: [],
      rest: predicted,
      flightMs: 0,
    };
    const allowed: Promise<boolean> = kept
      ? o.rest(kept.id).then((r) => {
          if (r.ok) return true;
          if (host.live(prop) && prop.phase === "throwing") {
            prop.phase = "carried";
            if (r.error === "full") o.restRefused();
          }
          return false;
        })
      : Promise.resolve(true);
    void allowed.then(async (go) => {
      if (!go || !host.live(prop) || prop.phase !== "throwing") return;
      const res = await o.room.throw(msg);
      if (!host.live(prop) || prop.phase !== "throwing") return;
      if (!res.ok) {
        prop.phase = "carried"; // stale: still ours in the hand
        if (kept) o.held(kept); // and in the Store's hand again
        return;
      }
      // The room said yes, but in the meantime its spot filled up: it stays in his hand (ruling 3).
      if (!host.launchMatter(prop,{x:v.vx,y:v.vy},spot,wizard.facing)) { if (kept) o.held(kept); return; }
      if (!kept) o.held(null); // out of the hands: the next page starts empty-handed (a resting item already left them)
      if (o.observe) prop.flight = { t0: o.now(), msg, keyframes: [], vy: 0 };
    });
  };

  /** Where a resting prop is, as a Rest: the text or element under its bottom edge. */
  host.restOf = (prop: Prop): Rest => {
    const s = host.physics!.prop(prop.body!);
    const under: Anchor | null = anchorAt(host.read(), { x: s.x, y: s.y + s.h / 2 + 2 });
    return { on: under ?? prop.anchor };
  };

  host.settle = (prop: Prop) => {
    if (prop.piece) {
      prop.phase = "resting";
      return;
    }
    prop.phase = "settling";
    const msg: Settle = { obj: prop.obj, ownership: prop.ownership, rest: host.restOf(prop) };
    void (prop.room ?? o.room).settle(msg).then((res) => {
      if (!host.live(prop) || prop.phase !== "settling") return;
      prop.phase = res.ok ? "resting" : "flying";
      prop.restSteps = 0;
      const flight = prop.flight;
      if (!res.ok || !flight || !o.observe || prop.piece) return;
      prop.flight = null;
      o.observe.thrown(flight.t0, { ...flight.msg, keyframes: flight.keyframes, rest: msg.rest, flightMs: Math.round(o.now() - flight.t0) });
      o.observe.settled(o.now(), msg);
    });
  };

  /** A bounce of a prop in flight: a fall turned upward (ADR-002 keyframe), at the text under it. */
  host.watchFlight = (p: Prop) => {
    const flight = p.flight;
    if (!flight || p.body === null || !host.physics || !o.observe) return;
    const s = host.physics.prop(p.body);
    if (flight.vy > BOUNCE_MIN_PX_S && s.vy < 0 && flight.keyframes.length < MAX_KEYFRAMES) {
      const at = o.observe.anchorNear(s.x, s.y + s.h / 2);
      if (at) flight.keyframes.push({ at, t: Math.round(o.now() - flight.t0), kind: "bounce" });
    }
    flight.vy = s.vy;
  };
};
