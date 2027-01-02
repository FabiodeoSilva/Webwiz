import { clamp } from "./skeleton.js";

// Bounded damped followers in presentation space. The drag term is driven by
// the velocity of the attachment, not an oscillator on an independent clock.
export const follower = (frequency: number, damping: number) => {
  let value = 0, velocity = 0;
  return (goal: number, dt: number, reset: boolean) => {
    if (reset) { value = goal; velocity = 0; }
    for (let t = Math.min(dt, .1); t > 1e-8; t -= 1/180) {
      const h = Math.min(t, 1/180);
      velocity += ((goal-value)*frequency*frequency - 2*damping*frequency*velocity)*h;
      value += velocity*h;
    }
    return value;
  };
};

type Limb = { thigh: number; arm: number }; // radians from vertical, positive towards the back
type FabricInput = {
  vx: number; vy: number; facing: number; wind?: number; // world px/s, y down
  sides: [Limb, Limb]; // near, far
  wave?: number; // periodic phase when baking a loop
};

const hinge = () => {
  const swing = follower(21, .64), sleeve = follower(16, .56);
  let previous = { thigh: 0, arm: 0 };
  return (l: Limb, dt: number, reset: boolean, flow: number) => {
    const rate = (d: number) => reset || dt <= 0 ? 0 : clamp(Math.sin(d) / dt, -10, 10);
    const lag = swing(rate(l.thigh - previous.thigh) * .028, dt, reset);
    const cuff = sleeve(rate(l.arm - previous.arm) * 2.3 + flow * Math.cos(l.arm) * .12, dt, reset);
    previous = l;
    return { lag, cuff: clamp(cuff, -22, 22) };
  };
};

/** Follow the final pose. Integrate horizontal momentum in world space so
 * turning Jay around doesn't reverse the direction of a gust. */
export function makeFabric() {
  const velocity = follower(12, .92), waist = follower(23, .74), skirt = follower(16, .60);
  const tail = follower(12, .47), vertical = follower(15, .52), fold = follower(19, .68);
  const near = hinge(), far = hinge();
  let phase = 0, fresh = true;
  return {
    reset() { phase = 0; fresh = true; },
    step(input: FabricInput, seconds: number) {
      const dt = clamp(seconds, 0, .1), { vx, vy, facing, sides } = input;
      const follow = (f: ReturnType<typeof follower>, goal: number) => f(goal, dt, fresh);
      const lag = follow(velocity, vx) - vx;
      const air = (input.wind ?? 0) - vx;
      const drag = 104 * Math.tanh((air + lag * 1.55) / 390);
      const top = follow(waist, drag);
      const mid = follow(skirt, .65 * top + .35 * drag);
      const end = follow(tail, .63 * mid + .37 * drag);
      const flow = clamp(end * facing, -126, 126);
      const lift = follow(vertical, clamp(vy * .093, -32, 77));
      const stride = follow(fold, Math.abs(Math.sin(sides[0].thigh) - Math.sin(sides[1].thigh)));
      const energy = clamp(Math.abs(flow) / 95 + Math.abs(lift) / 115 + stride * .22);
      phase = input.wave ?? (phase + dt * (6 + energy * 10)) % (Math.PI * 2);
      const result = {
        top: top * facing, mid: mid * facing, flow, lift, stride, energy, phase,
        sides: [near(sides[0], dt, fresh, flow), far(sides[1], dt, fresh, flow)] as const,
      };
      fresh = false;
      return result;
    },
  };
}
export type FabricState = ReturnType<ReturnType<typeof makeFabric>["step"]>;

/** Shared deformation field in Jay's local drawing units. The shoulders are
 * pinned. Edge ranges from -1 (back) to 1 (front). Trim uses the same map. */
export function clothPoint(s: FabricState, down: number, edge: number): [number, number] {
  const u = clamp(down, 0, 1.08), e = clamp(edge, -1, 1);
  const a = 1 - u;
  const drag = a*a*s.top + 2*a*u*s.mid + u*u*s.flow;
  const loose = .68 + .32 * e * Math.tanh(drag / 40);
  const wave = s.phase - 6.4 * u + 2.7 * e;
  const ripple = s.energy * (Math.sin(wave) + .32 * Math.sin(2 * wave + e));
  const flare = s.stride * 14 + Math.max(0, s.lift) * .42;
  const dx = u*u * (drag * loose + e * flare + 15 * ripple * loose);
  const dy = u*u * (-(.55 + .45 * e*e) * s.lift - .0044 * drag*drag * loose
    - s.stride * (12 + 9 * e) + u * (13 * ripple + 6 * s.energy * Math.cos(wave - e)));
  return [dx, dy];
}
