// R3 (external review 2026-12-30, finding 4), the game's side: the Privacy switches
// show the worker's consent, never a guess.
// - On arrival and on resume, the menu takes the worker's consent.
// - A switch sends only its own field; the worker's reply is what the menu shows.
// - A write the game couldn't confirm re-reads the consent and shows that; if the read
//   fails too, the menu goes back to the last consent the worker confirmed.
// - Stats stop at once when the player turns them off; they start only once the
//   worker confirms.
// Replies are deferred promises the test settles: no sleeps.
import type { ConsentState } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { createConsentClient } from "../lib/consent-client";

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const ok = (data: unknown) => ({ ok: true, data });
const state = (telemetry: boolean, crashReports: boolean): ConsentState => ({ telemetry, crashReports, asked: true });

const setup = (lab = false) => {
  const asked: { request: Record<string, unknown>; reply: ReturnType<typeof deferred<unknown>> }[] = [];
  const shown: { telemetry: boolean; crashReports: boolean }[] = [];
  const client = createConsentClient({
    ask: (request) => {
      const reply = deferred<unknown>();
      asked.push({ request: request as Record<string, unknown>, reply });
      return reply.promise;
    },
    show: (s) => shown.push({ telemetry: s.telemetry, crashReports: s.crashReports }),
    lab,
  });
  return { client, asked, shown };
};

describe("the menu shows the worker's consent", () => {
  it("control: on arrival", () => {
    const { client, shown } = setup();
    client.adopt(state(true, false));
    expect(shown.at(-1)).toEqual({ telemetry: true, crashReports: false });
    expect(client.sharesStats()).toBe(true);
  });
  it("on resume: a page restored from the back/forward cache shows what changed meanwhile in another tab", () => {
    const { client, shown } = setup();
    client.adopt(state(false, false));
    // The page sat in the cache while the player turned both on elsewhere; the resume reply carries that.
    client.adopt(state(true, true));
    expect(shown.at(-1)).toEqual({ telemetry: true, crashReports: true });
    expect(client.sharesStats()).toBe(true);
  });
});

describe("a switch sends only its own field", () => {
  it("control: the reply is what the menu shows", async () => {
    const { client, asked, shown } = setup();
    client.adopt(state(false, false));
    client.change({ crashReports: true });
    expect(asked.map((a) => a.request)).toEqual([{ v: 1, t: "consent.set", crashReports: true }]);
    asked[0]!.reply.resolve(ok(state(true, true))); // stats were turned on in another tab
    await settle();
    expect(shown.at(-1)).toEqual({ telemetry: true, crashReports: true });
  });
  it("the card answers both", () => {
    const { client, asked } = setup();
    client.adopt({ telemetry: false, crashReports: false, asked: false });
    client.change({ telemetry: true, crashReports: false });
    expect(asked[0]!.request).toEqual({ v: 1, t: "consent.set", telemetry: true, crashReports: false });
  });
  it("an older reply never overwrites a newer change on screen", async () => {
    const { client, asked, shown } = setup();
    client.adopt(state(false, false));
    client.change({ telemetry: true });
    client.change({ crashReports: true });
    asked[0]!.reply.resolve(ok(state(true, false)));
    await settle();
    expect(shown).toEqual([{ telemetry: false, crashReports: false }]); // nothing shown from the older reply
    asked[1]!.reply.resolve(ok(state(true, true)));
    await settle();
    expect(shown.at(-1)).toEqual({ telemetry: true, crashReports: true });
  });
});

describe("a failed write re-reads the consent", () => {
  it("shows what the worker has", async () => {
    const { client, asked, shown } = setup();
    client.adopt(state(false, false));
    client.change({ telemetry: true });
    asked[0]!.reply.resolve({ ok: false, error: "internal" });
    await settle();
    expect(asked[1]!.request).toEqual({ v: 1, t: "consent.get" });
    asked[1]!.reply.resolve(ok(state(false, false)));
    await settle();
    expect(shown.at(-1)).toEqual({ telemetry: false, crashReports: false });
    expect(client.sharesStats()).toBe(false);
  });
  it("and with no answer at all, goes back to the last consent the worker confirmed", async () => {
    const { client, asked, shown } = setup();
    client.adopt(state(false, true));
    client.change({ telemetry: true });
    asked[0]!.reply.resolve(null); // no answer
    await settle();
    asked[1]!.reply.resolve(null);
    await settle();
    expect(shown.at(-1)).toEqual({ telemetry: false, crashReports: true });
    expect(client.sharesStats()).toBe(false);
  });
});

describe("stats follow consent, on the safe side", () => {
  it("stop at once when turned off, before the worker answers", () => {
    const { client } = setup();
    client.adopt(state(true, false));
    client.change({ telemetry: false });
    expect(client.sharesStats()).toBe(false);
  });
  it("start only once the worker confirms", async () => {
    const { client, asked } = setup();
    client.adopt(state(false, false));
    client.change({ telemetry: true });
    expect(client.sharesStats()).toBe(false);
    asked[0]!.reply.resolve(ok(state(true, false)));
    await settle();
    expect(client.sharesStats()).toBe(true);
  });
  it("the lab never shares: it sends both switches off, and stats stay off", async () => {
    const { client, asked } = setup(true);
    client.adopt(state(false, false));
    client.change({ telemetry: true });
    expect(asked[0]!.request).toEqual({ v: 1, t: "consent.set", telemetry: false });
    asked[0]!.reply.resolve(ok(state(false, false)));
    await settle();
    expect(client.sharesStats()).toBe(false);
  });
});

describe("after teardown", () => {
  it("a reply that arrives late shows nothing", async () => {
    const { client, asked, shown } = setup();
    client.adopt(state(false, false));
    client.change({ telemetry: true });
    client.dispose();
    asked[0]!.reply.resolve(ok(state(true, false)));
    await settle();
    expect(shown).toHaveLength(1);
  });
});
