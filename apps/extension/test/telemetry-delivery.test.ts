// R3 (external review 2026-12-30, findings 4 and 8), the worker's side.
// - consent.set carries only the switches that changed; the worker merges them.
// - Delivery leaves the queue: storing a sample never waits on the network. A send
//   has a 5 s deadline (an AbortSignal) and a bounded number of tries, re-checks
//   consent before each, and keeps every sample the endpoint didn't accept.
// Every reply and timer is a deferred promise the test settles: no sleeps.
import { CRASH_VERSION, type ScrubbedReport } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { CONSENT_KEY, createTelemetry, SEND_DEADLINE_MS, SEND_TRIES, TELEMETRY_BUFFER_KEY } from "../lib/sw/telemetry";

const area = () => {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (key: string) => (data.has(key) ? { [key]: structuredClone(data.get(key)) } : {}),
    set: async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    remove: async (key: string) => {
      data.delete(key);
    },
  };
};

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

const report: ScrubbedReport = {
  v: CRASH_VERSION,
  where: "game",
  errorClass: "TypeError",
  frames: [{ file: "game.js", line: 1, col: 2 }],
  commands: [],
  env: { ext: "0.1.0", browser: { family: "chrome", major: 142 }, os: "linux", skin: "vector-2022", density: "A" },
};
const frame = { metric: "frame_ms_bucket", value: 16 } as const;

/** Each fetch waits for the test; each back-off and deadline is the test's to fire. */
const setup = () => {
  const local = area();
  const calls: { body: unknown; signal: AbortSignal | null | undefined; reply: ReturnType<typeof deferred<{ ok: boolean }>> }[] = [];
  const waits: { ms: number; done: ReturnType<typeof deferred<void>> }[] = [];
  const deadlines: { ms: number; controller: AbortController }[] = [];
  const t = createTelemetry(
    {
      local,
      endpoint: "http://127.0.0.1:9/telemetry",
      fetch: (_url, init) => {
        const reply = deferred<{ ok: boolean }>();
        init.signal?.addEventListener("abort", () => reply.reject(new DOMException("deadline", "TimeoutError")));
        calls.push({ body: JSON.parse(String(init.body)), signal: init.signal, reply });
        return reply.promise;
      },
      deadline: (ms) => {
        const controller = new AbortController();
        deadlines.push({ ms, controller });
        return controller.signal;
      },
      wait: (ms) => {
        const done = deferred<void>();
        waits.push({ ms, done });
        return done.promise;
      },
    },
    () => 5_000,
  );
  const buffered = () => (local.data.get(TELEMETRY_BUFFER_KEY) as { samples: unknown[]; crashes: unknown[] } | undefined) ?? { samples: [], crashes: [] };
  const consent = () => (local.data.get(CONSENT_KEY) as { consent: { telemetry: boolean; crashReports: boolean } } | undefined)?.consent;
  return { t, local, calls, waits, deadlines, buffered, consent };
};

describe("consent.set merges the switch that changed (finding 4)", () => {
  it("control: both switches given, both saved", async () => {
    const { t, consent } = setup();
    expect(await t.setConsent({ telemetry: true, crashReports: true })).toEqual({ telemetry: true, crashReports: true, asked: true });
    expect(consent()).toMatchObject({ telemetry: true, crashReports: true });
  });
  it("one switch changes that switch only: a stale view in another tab can't undo the other", async () => {
    const { t, consent } = setup();
    await t.setConsent({ telemetry: false, crashReports: false });
    // Tab A turns stats on; tab B, whose menu still shows both off, turns crash reports on.
    await t.setConsent({ telemetry: true });
    expect(await t.setConsent({ crashReports: true })).toEqual({ telemetry: true, crashReports: true, asked: true });
    expect(consent()).toMatchObject({ telemetry: true, crashReports: true });
  });
  it("a first answer with one switch leaves the other off", async () => {
    const { t } = setup();
    expect(await t.setConsent({ crashReports: true })).toEqual({ telemetry: false, crashReports: true, asked: true });
  });
});

describe("delivery leaves the queue (finding 8)", () => {
  it("control: a sample is stored, and the batch goes with a deadline", async () => {
    const { t, calls, deadlines, buffered } = setup();
    await t.setConsent({ telemetry: true });
    await t.count(frame);
    const sent = t.flush();
    await settle();
    expect(calls).toHaveLength(1);
    expect(deadlines.map((d) => d.ms)).toEqual([SEND_DEADLINE_MS]);
    expect(calls[0]!.signal).toBe(deadlines[0]!.controller.signal);
    calls[0]!.reply.resolve({ ok: true });
    expect(await sent).toBe(true);
    expect(buffered().samples).toEqual([]);
  });
  it("storing a sample never waits on the network, even with a batch due", async () => {
    const { t, calls, buffered } = setup();
    await t.setConsent({ telemetry: false, crashReports: true });
    // A crash report starts a batch at once; the endpoint never answers.
    await t.crash(report);
    await settle();
    expect(calls).toHaveLength(1);
    expect(buffered().crashes).toHaveLength(1);
    // The next report is stored while the first send hangs.
    await t.crash(report);
    expect(buffered().crashes).toHaveLength(2);
  });
  it("a send that outlives its deadline is aborted, tried again after a back-off, and keeps its samples", async () => {
    const { t, calls, waits, deadlines, buffered } = setup();
    await t.setConsent({ telemetry: true });
    await t.count(frame);
    const sent = t.flush();
    await settle();
    deadlines[0]!.controller.abort(); // 5 s pass
    await settle();
    expect(buffered().samples).toEqual([frame]);
    expect(waits).toHaveLength(1);
    waits[0]!.done.resolve();
    await settle();
    expect(calls).toHaveLength(2);
    calls[1]!.reply.resolve({ ok: true });
    expect(await sent).toBe(true);
    expect(buffered().samples).toEqual([]);
  });
  it(`gives up after ${SEND_TRIES} tries, and the samples wait for the next batch`, async () => {
    const { t, calls, waits, buffered } = setup();
    await t.setConsent({ telemetry: true });
    await t.count(frame);
    const sent = t.flush();
    for (let i = 0; i < SEND_TRIES; i++) {
      await settle();
      calls[i]!.reply.resolve({ ok: false });
      await settle();
      if (i < SEND_TRIES - 1) waits[i]!.done.resolve();
    }
    expect(await sent).toBe(false);
    expect(calls).toHaveLength(SEND_TRIES);
    expect(waits.map((w) => w.ms)).toEqual([1_000, 2_000]);
    expect(buffered().samples).toEqual([frame]);
    // The next batch takes them.
    const again = t.flush();
    await settle();
    calls[SEND_TRIES]!.reply.resolve({ ok: true });
    expect(await again).toBe(true);
    expect(buffered().samples).toEqual([]);
  });
  it("consent is checked again before each try: withdrawn during the back-off, nothing more goes", async () => {
    const { t, local, calls, waits, buffered } = setup();
    await t.setConsent({ telemetry: true });
    await t.count(frame);
    const sent = t.flush();
    await settle();
    calls[0]!.reply.resolve({ ok: false });
    await settle();
    // Stats go off while the worker waits, and the sample is still in the buffer (it
    // joined after the clear: the race of the 12-11 review fix). Only the check before
    // the next try stops it.
    const record = local.data.get(CONSENT_KEY) as { rev: number; consent: Record<string, unknown> };
    local.data.set(CONSENT_KEY, { rev: record.rev + 1, consent: { ...record.consent, telemetry: false } });
    expect(buffered().samples).toEqual([frame]);
    waits[0]!.done.resolve();
    await settle();
    expect(calls).toHaveLength(1);
    expect(buffered().samples).toEqual([]);
    expect(await sent).toBe(true); // nothing left to send
  });
  it("samples that joined during a send stay for the next batch", async () => {
    const { t, calls, buffered } = setup();
    await t.setConsent({ telemetry: true });
    await t.count(frame);
    const sent = t.flush();
    await settle();
    await t.count({ metric: "frame_ms_bucket", value: 33 });
    calls[0]!.reply.resolve({ ok: true });
    expect(await sent).toBe(true);
    expect(buffered().samples).toEqual([{ metric: "frame_ms_bucket", value: 33 }]);
  });
});
