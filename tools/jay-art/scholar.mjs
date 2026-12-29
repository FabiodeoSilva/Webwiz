// Freeze the first study's acting layer for A/B comparison only.
export const scholar = (movement, motion, u) => {
  const p = movement.pose("walk", u, 0, 0);
  const a = 2 * Math.PI * u;
  const arc = a - 0.2 * Math.PI;
  const rot = (joint, names, angle) => motion.rotYZ(p, p[joint], names, angle * 0.75);
  rot("upperarm_l", ["lowerarm_l", "hand_l", "middle_01_l"], 0.19 - 0.15 * Math.cos(arc));
  rot("lowerarm_l", ["hand_l", "middle_01_l"], -1.44 + 0.13 * Math.cos(2 * arc - 1.35));
  rot("upperarm_r", ["lowerarm_r", "hand_r", "middle_01_r"], -0.27 * Math.cos(arc));
  rot("lowerarm_r", ["hand_r", "middle_01_r"], -0.12 * (1 + Math.cos(arc - 0.65)));
  motion.leanUpper(p, (0.045 + 0.065 * Math.cos(2 * arc - 0.55) + 0.018 * Math.sin(a)) * 0.75);
  motion.tiltHead(p, (-0.105 - 0.05 * Math.cos(2 * arc - 1.06) - 0.04 * Math.sin(a)) * 0.75);
  return movement.contacts(p, "walk", u, { ground: true });
};
