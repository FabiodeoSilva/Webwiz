// R1 (architect, 12-30, on group R): the game renews its claim at most once per 30 s.
// Past that it stays suspended, and the player hears of it once.
import { describe, expect, it } from "vitest";
import { RENEW_EVERY_MS, createRenewal } from "../lib/store-renewal";

describe("claim renewal, at most once per 30 s (R1)", () => {
  it("control: the first suspension renews, and so does one 30 s later", () => {
    let t = 1000;
    const r = createRenewal(() => t);
    expect(r.next()).toBe("renew");
    t += RENEW_EVERY_MS;
    expect(r.next()).toBe("renew");
  });
  it("a second suspension within 30 s stays suspended and tells the player once", () => {
    let t = 0;
    const r = createRenewal(() => t);
    expect(r.next()).toBe("renew");
    t += RENEW_EVERY_MS - 1;
    expect(r.next()).toBe("stuck");
    expect(r.next()).toBe("quiet");
    expect(RENEW_EVERY_MS).toBe(30_000);
  });
});
