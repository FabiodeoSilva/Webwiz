// The strain room's push check (ADR-029 decision 6, amended): his speed through a push, and how
// much it changes from one step to the next once the push has settled.
import { describe, expect, it } from "vitest";
import { ALL_CHAMBERS, checksOf } from "../lib/lab-chambers";
import { createReadings, decodeReadings, encodeReadings, type Sample } from "../lib/lab-readings";
import { suggest } from "../lib/lab-verdict";

const S = (t: number, vx: number, pushing = true): Sample =>
  ({ t, jay: { x: t * vx, y: 600, onGround: true, h: 64, contact: "ground", vx, pushing }, props: [], freed: 0, refused: 0, fps: 60 });
const run = (vx: (n: number) => number, steps = 120) => {
  const r = createReadings();
  for (let n = 0; n < steps; n++) r.push(S(n / 60, vx(n)));
  return r;
};
const check = checksOf(ALL_CHAMBERS.find((c) => c.id === "strain")!).find((k) => k.readings.includes("pushJitter"))!;
const want = { walk: 220, run: 290, ramp: 0, sprint: 420, jump: 0, jump2: 0, hingeLimit: 0 };

describe("the lab's push readings", () => {
  it("a steady push reads its speed and no change, and passes", () => {
    const r = run((n) => (n < 10 ? 220 : 110)); // the first touch's lag, then steady
    expect(r.value().pushSpeed).toBeCloseTo(110, 6);
    expect(r.value().pushJitter).toBe(0);
    expect(suggest(check.rule!, r.value(), want).verdict).toBe("y");
  });

  it("the stutter (a 5-step sawtooth, 110 to 220) fails", () => {
    const saw = [110, 150, 190, 220, 220];
    const r = run((n) => saw[n % 5]!);
    expect(r.value().pushJitter).toBeCloseTo(110, 6);
    expect(suggest(check.rule!, r.value(), want).verdict).toBe("n");
  });

  it("nothing reads until a push has lasted past its settling, and the URL keeps what it read", () => {
    expect(run(() => 110, 40).value().pushSpeed).toBeNull();
    const r = run(() => 110);
    expect(suggest(check.rule!, createReadings().value(), want).verdict).toBeNull();
    const back = decodeReadings(encodeReadings(new Map([["strain", r.value()]]))).get("strain")!;
    expect({ speed: back.pushSpeed, jitter: back.pushJitter }).toEqual({ speed: 110, jitter: 0 });
  });
});
