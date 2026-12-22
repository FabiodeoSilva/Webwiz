// Shared impact math in document pixels, kg and px/s. Normals point out of
// the receiving surface. Planck supplies rigid-body contacts; the controller
// and sensor sweeps supply samples through the same convention.
export type Vector = { x: number; y: number };
export type ContactNormal = { nx: number; ny: number };
export type ContactSample = {
  at: Vector;
  normal: ContactNormal;
  strikerVelocity: Vector;
  targetVelocity: Vector;
  strikerMass: number;
  targetInverseMass: number;
};

export const closingSpeed = (v: Vector, target: Vector, n: ContactNormal): number =>
  Math.max(0, -((v.x - target.x) * n.nx + (v.y - target.y) * n.ny));

export const contactImpulse = (c: ContactSample, restitution: number, friction: number): Vector | null => {
  const { normal: n, strikerVelocity: v, targetVelocity: target, strikerMass: mass, targetInverseMass: inv } = c;
  const vn = closingSpeed(v, target, n);
  if (!(vn > 0) || !(mass > 0)) return null;
  const effective = 1 / (1 / mass + inv);
  const jn = effective * (1 + restitution) * vn;
  let x = -n.nx * jn, y = -n.ny * jn;
  const tx = v.x - target.x + vn * n.nx;
  const ty = v.y - target.y + vn * n.ny;
  const tangent = Math.hypot(tx, ty);
  if (tangent > 1e-9) {
    const jt = Math.min(effective * tangent, friction * jn);
    x += tx / tangent * jt;
    y += ty / tangent * jt;
  }
  return { x, y };
};

// The solver already resolves physical pairs. Its supplemental sweeps can
// transfer load to attached sensors only. Explicit player strikes may load
// either attached or detached matter; fixed solids remain occluders.
export const impactPolicy = (kind: "solid" | "prop" | "piece", mode: "manual" | "sensor") =>
  kind === "piece" ? "attachment" : kind === "prop" && mode === "manual" ? "dynamic" : "blocked";
