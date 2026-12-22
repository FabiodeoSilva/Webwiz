import { describe, expect, it } from "vitest";
import { closingSpeed, contactImpulse, impactPolicy, type ContactSample } from "../src/contact.js";

describe("shared contact law", () => {
  const sample: ContactSample = { at: { x: 0, y: 0 }, normal: { nx: 0, ny: -1 },
    strikerVelocity: { x: 100, y: 600 }, targetVelocity: { x: 0, y: 0 }, strikerMass: 2, targetInverseMass: 0 };

  it("uses the same closing speed for a fixed or moving surface", () => {
    expect(closingSpeed(sample.strikerVelocity, sample.targetVelocity, sample.normal)).toBe(600);
    expect(contactImpulse(sample, 0, 0.1)).toEqual({ x: 120, y: 1200 });
    expect(contactImpulse({ ...sample, targetInverseMass: 0.5 }, 0, 0.1)).toEqual({ x: 60, y: 600 });
    expect(contactImpulse({ ...sample, targetVelocity: { x: 100, y: 700 } }, 0, 0.1)).toBeNull();
  });

  it("is invariant to shared translation and follows the contacted normal", () => {
    const shifted = { ...sample, strikerVelocity: { x: 150, y: 650 }, targetVelocity: { x: 50, y: 50 } };
    expect(contactImpulse(shifted, 0, 0.1)).toEqual(contactImpulse(sample, 0, 0.1));
    expect(contactImpulse({ ...sample, normal: { nx: -1, ny: 0 }, strikerVelocity: { x: 600, y: 100 } }, 0, 0.1))
      .toEqual({ x: 1200, y: 120 });
  });

  it("keeps physical contacts in the solver while allowing sensor attachment loads", () => {
    expect(impactPolicy("prop", "manual")).toBe("dynamic");
    expect(impactPolicy("prop", "sensor")).toBe("blocked");
    expect(impactPolicy("solid", "manual")).toBe("blocked");
    expect(impactPolicy("piece", "manual")).toBe("attachment");
    expect(impactPolicy("piece", "sensor")).toBe("attachment");
  });
});
