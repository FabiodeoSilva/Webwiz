// Every sim test file: `step` checks the constraint table after each step
// (ADR-025, decision 4), whoever calls it (a test, or the loop).
import { vi } from "vitest";

vi.mock("../../src/world.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/world.js")>();
  const { assertLegal } = await import("./legal.js");
  const step: typeof real.step = (world, commands, dt) => {
    const events = real.step(world, commands, dt);
    assertLegal(world.wizard);
    return events;
  };
  return { ...real, step };
});
