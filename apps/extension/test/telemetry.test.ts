// Consent and stats in the worker (M1 PR I): nothing kept or sent without consent,
// batches only when an event calls for one, and only to a set endpoint.
import { CRASH_VERSION, MAX_BATCH_SAMPLES, METRICS_VERSION, type ScrubbedReport } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { BATCH_EVERY, batchOf, CONSENT_KEY, createTelemetry, SEND_TRIES, TELEMETRY_BUFFER_KEY } from "../lib/sw/telemetry";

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

const report: ScrubbedReport = {
  v: CRASH_VERSION,
  where: "game",
  errorClass: "TypeError",
  frames: [{ file: "game.js", line: 1, col: 2 }],
  commands: [],
  env: { ext: "0.1.0", browser: { family: "chrome", major: 142 }, os: "linux", skin: "vector-2022", density: "A" },
};

const setup = (endpoint = "http://127.0.0.1:9/telemetry", accept = true) => {
  const local = area();
  const posts: unknown[] = [];
  const t = createTelemetry(
    {
      local,
      endpoint,
      fetch: async (_url, init) => {
        posts.push(JSON.parse(String(init.body)));
        return { ok: accept };
      },
      wait: async () => undefined,
    },
    () => 5_000,
  );
  const buffered = () => (local.data.get(TELEMETRY_BUFFER_KEY) as { samples: unknown[]; crashes: unknown[] } | undefined) ?? { samples: [], crashes: [] };
  return { t, local, posts, buffered };
};

const frame = { metric: "frame_ms_bucket", value: 16 } as const;

describe("consent", () => {
  it("starts unasked with both switches off", async () => {
    expect(await setup().t.state()).toEqual({ telemetry: false, crashReports: false, asked: false });
  });
  it("records the answer and when it was first given", async () => {
    const { t, local } = setup();
    await t.setConsent({ telemetry: true, crashReports: false });
    expect(await t.state()).toEqual({ telemetry: true, crashReports: false, asked: true });
    expect(local.data.get("consent")).toEqual({ rev: 1, consent: { telemetry: true, crashReports: false, askedAt: 5_000 } });
    await t.setConsent({ telemetry: false, crashReports: false }); // declining is an answer too
    expect(await t.state()).toEqual({ telemetry: false, crashReports: false, asked: true });
  });
});

describe("nothing without consent", () => {
  it("keeps no sample and no report, and sends nothing", async () => {
    const { t, posts, buffered } = setup();
    for (let i = 0; i < BATCH_EVERY * 2; i++) await t.count(frame);
    await t.crash(report);
    expect(await t.flush()).toBe(true); // nothing waited
    expect(buffered()).toEqual({ samples: [], crashes: [] });
    expect(posts).toEqual([]);
  });
  it("keeps reports only with consent to reports, and samples only with consent to stats", async () => {
    const { t, buffered } = setup("");
    await t.setConsent({ telemetry: false, crashReports: true });
    await t.count(frame);
    await t.crash(report);
    expect(buffered()).toMatchObject({ samples: [], crashes: [report] });
  });
  it("drops what waited when a switch goes off", async () => {
    const { t, buffered } = setup("");
    await t.setConsent({ telemetry: true, crashReports: true });
    await t.count(frame);
    await t.crash(report);
    await t.setConsent({ telemetry: true, crashReports: false });
    expect(buffered()).toMatchObject({ samples: [frame], crashes: [] });
    await t.setConsent({ telemetry: false, crashReports: false });
    expect(buffered()).toMatchObject({ samples: [], crashes: [] });
  });
});

describe("batches", () => {
  it("go every 50 samples, with the counters summed, and leave the buffer once accepted", async () => {
    const { t, posts, buffered } = setup();
    await t.setConsent({ telemetry: true, crashReports: false });
    for (let i = 0; i < BATCH_EVERY - 2; i++) await t.count(frame);
    await t.count({ metric: "summons", value: 1 });
    expect(posts).toEqual([]);
    await t.count({ metric: "summons", value: 1 });
    await t.idle(); // delivered on its own (R3)
    expect(posts).toHaveLength(1);
    const batch = posts[0] as { v: number; samples: unknown[]; crashes: unknown[] };
    expect(Object.keys(batch).sort()).toEqual(["crashes", "samples", "v"]);
    expect(batch.v).toBe(METRICS_VERSION);
    expect(batch.samples[0]).toEqual({ metric: "summons", value: 2 });
    expect(batch.samples).toHaveLength(BATCH_EVERY - 1);
    expect(buffered().samples).toEqual([]);
  });
  it("keep waiting when the endpoint refuses", async () => {
    const { t, posts, buffered } = setup(undefined, false);
    await t.setConsent({ telemetry: true, crashReports: false });
    await t.count(frame);
    expect(await t.flush()).toBe(false);
    expect(posts).toHaveLength(SEND_TRIES); // bounded tries (R3)
    expect(buffered().samples).toEqual([frame]);
  });
  it("never go with an empty endpoint, and the buffer stays bounded", async () => {
    const { t, local, posts, buffered } = setup("");
    await t.setConsent({ telemetry: true, crashReports: false });
    // Start just under the bound and count past it: each count re-reads and validates
    // the whole buffer, so filling it one sample at a time is quadratic (slow on CI).
    local.data.set(TELEMETRY_BUFFER_KEY, { rev: 1, samples: Array.from({ length: MAX_BATCH_SAMPLES - 5 }, () => frame), crashes: [], added: 0 });
    for (let i = 0; i < 15; i++) await t.count(frame);
    expect(await t.flush()).toBe(false);
    expect(posts).toEqual([]);
    expect(buffered().samples).toHaveLength(MAX_BATCH_SAMPLES);
  });
  it("send a crash report at once", async () => {
    const { t, posts } = setup();
    await t.setConsent({ telemetry: false, crashReports: true });
    await t.crash(report);
    await t.idle();
    expect(posts).toEqual([{ v: METRICS_VERSION, samples: [], crashes: [report] }]);
  });
  it("don't send the same samples twice when two flushes overlap", async () => {
    const { t, posts } = setup();
    await t.setConsent({ telemetry: true, crashReports: false });
    await t.count(frame);
    await Promise.all([t.flush(), t.flush()]);
    expect(posts).toHaveLength(1);
  });
  it("cap a summed counter at the closed list's bound", () => {
    const many = Array.from({ length: 3 }, () => ({ metric: "items_carried", value: 40_000 }) as const);
    expect(batchOf(many, []).samples).toEqual([{ metric: "items_carried", value: 0xffff }]);
  });
});

describe("consent withdrawn while a sample was on its way (review fix)", () => {
  it("sends nothing under a switch that's off, even what joined the buffer after it was cleared", async () => {
    const { t, local, posts, buffered } = setup();
    await t.setConsent({ telemetry: true, crashReports: true });
    await t.count(frame);
    await t.crash(report); // sent at once with the frame
    await t.idle();
    posts.length = 0;
    await t.count(frame);
    // The race: consent goes off, but this sample had already passed its check and lands after the clear.
    const record = local.data.get(CONSENT_KEY) as { rev: number; consent: Record<string, unknown> };
    local.data.set(CONSENT_KEY, { rev: record.rev + 1, consent: { ...record.consent, telemetry: false, crashReports: false } });
    expect(buffered().samples).toHaveLength(1);
    await t.flush();
    expect(posts).toEqual([]);
    expect(buffered().samples).toEqual([]);
  });
});
