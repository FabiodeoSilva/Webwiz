// Every sim test file: `step` checks the constraint table after each step
// (ADR-025, decision 4) and that his box is clear of the level (B4-01, B4-02),
// whoever calls it (a test, or the loop).
import { vi } from "vitest";

vi.mock("../../src/world.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/world.js")>();
  const { assertClear, assertLegal, before } = await import("./legal.js");
  const step: typeof real.step = (world, commands, dt, onLanding, onLedge) => {
    const b = before(world);
    const events = real.step(world, commands, dt, onLanding, onLedge);
    assertLegal(world.wizard);
    assertClear(world, b, events.some((e) => e.t === "jumped"));
    return events;
  };
  return { ...real, step };
});
