// The stored consent and telemetry records and the batch sent to the endpoint
// (ADR-009; extension doc, Sections 7.1, 8 and 10.2): closed shapes, bounded sizes.
import { describe, expect, it } from "vitest";
import { CRASH_VERSION, MAX_BATCH_CRASHES, MAX_BATCH_SAMPLES, METRICS_VERSION } from "../src/index.js";
import { ConsentRecordSchema, ConsentStateSchema, TelemetryBatchSchema, TelemetryBufferRecordSchema } from "../src/schemas/index.js";

const report = {
  v: CRASH_VERSION,
  where: "game",
  errorClass: "TypeError",
  frames: [{ file: "game.js", line: 1, col: 2 }],
  commands: [],
  env: { ext: "0.1.0", browser: { family: "chrome", major: 120 }, os: "linux", skin: "vector-2022", density: "A" },
};

describe("consent", () => {
  it("is stored with a revision; null until the player answers", () => {
    expect(ConsentRecordSchema.safeParse({ rev: 0, consent: null }).success).toBe(true);
    expect(ConsentRecordSchema.safeParse({ rev: 3, consent: { telemetry: true, crashReports: false, askedAt: 1 } }).success).toBe(true);
    expect(ConsentRecordSchema.safeParse({ rev: 3, consent: { telemetry: true, crashReports: false } }).success).toBe(false);
  });
  it("reaches the game as two switches and whether it was asked, nothing else", () => {
    expect(ConsentStateSchema.safeParse({ telemetry: false, crashReports: false, asked: false }).success).toBe(true);
    expect(ConsentStateSchema.safeParse({ telemetry: false, crashReports: false, asked: false, askedAt: 1 }).success).toBe(false);
  });
});

describe("the telemetry buffer", () => {
  it("holds samples and scrubbed reports, bounded", () => {
    const samples = Array.from({ length: MAX_BATCH_SAMPLES }, () => ({ metric: "summons", value: 1 }));
    expect(TelemetryBufferRecordSchema.safeParse({ rev: 1, samples, crashes: [report], added: 3 }).success).toBe(true);
    expect(TelemetryBufferRecordSchema.safeParse({ rev: 1, samples: [...samples, samples[0]], crashes: [], added: 0 }).success).toBe(false);
    const crashes = Array.from({ length: MAX_BATCH_CRASHES + 1 }, () => report);
    expect(TelemetryBufferRecordSchema.safeParse({ rev: 1, samples: [], crashes, added: 0 }).success).toBe(false);
  });
  it("can't carry a string where a number goes", () => {
    expect(TelemetryBufferRecordSchema.safeParse({ rev: 1, samples: [{ metric: "summons", value: "Toaster" }], crashes: [], added: 0 }).success).toBe(false);
  });
});

describe("the batch", () => {
  it("names the metric list's version and carries only samples and reports", () => {
    expect(TelemetryBatchSchema.safeParse({ v: METRICS_VERSION, samples: [{ metric: "frame_ms_bucket", value: 16 }], crashes: [report] }).success).toBe(true);
    expect(TelemetryBatchSchema.safeParse({ v: METRICS_VERSION + 1, samples: [], crashes: [] }).success).toBe(false);
    expect(TelemetryBatchSchema.safeParse({ v: METRICS_VERSION, samples: [], crashes: [], url: "https://en.wikipedia.org/wiki/Toaster" }).success).toBe(false);
  });
});
