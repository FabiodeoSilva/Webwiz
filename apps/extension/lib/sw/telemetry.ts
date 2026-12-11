// Consent and stats in the service worker (ADR-009; ADR-021, decision 7; extension
// doc, Sections 7.1, 8 and 10.2; M1 PR I).
//
// - `consent` in local storage: null until the player answers the card on the first
//   summon; both switches start off, and the game plays either way.
// - `telemetryBuffer` in local storage: samples from the closed metric list and
//   scrubbed crash reports, kept only with the matching consent. Turning a switch
//   off drops what was waiting under it.
// - Batches go to the endpoint, a build-time constant that production ships empty
//   (nothing is sent until the tester package sets it, after the privacy policy).
//   Sending is event-driven, never on a timer (chrome.alarms needs a permission, and
//   the required set is frozen): when a game ends, on the next summon, and every 50
//   samples. A batch sums the counters; the samples it sent leave the buffer only
//   once the endpoint accepted it.
//
// Both records change only through their write queues (Section 7.2), which live in
// this instance, never in a module variable (CLAUDE.md rule 6).
import { MAX_BATCH_CRASHES, MAX_BATCH_SAMPLES, MAX_COUNT, METRICS_VERSION, type ConsentState, type MetricSample, type ScrubbedReport } from "@webwiz/protocol";
import { ConsentRecordSchema, TelemetryBufferRecordSchema, type Consent, type TelemetryBatch } from "@webwiz/protocol/schemas";
import type { SessionArea } from "./active-game";
import { createRecordQueue, UNCHANGED, type RecordCodec } from "./record-queue";

export const CONSENT_KEY = "consent";
export const TELEMETRY_BUFFER_KEY = "telemetryBuffer";
/** A batch goes once this many samples were added since the last one. */
export const BATCH_EVERY = 50;

export type TelemetryApi = {
  local: SessionArea;
  /** "" sends nothing: the buffer only fills up to its bound. */
  endpoint: string;
  fetch(url: string, init: RequestInit): Promise<{ ok: boolean }>;
};

type Buffer = { samples: MetricSample[]; crashes: ScrubbedReport[]; added: number };
const EMPTY: Buffer = { samples: [], crashes: [], added: 0 };

const consentCodec: RecordCodec<Consent | null> = {
  key: CONSENT_KEY,
  decode: (raw) => {
    const parsed = ConsentRecordSchema.safeParse(raw);
    return parsed.success ? { rev: parsed.data.rev, value: parsed.data.consent } : null;
  },
  encode: ({ rev, value }) => ({ rev, consent: value }),
  empty: null,
};

const bufferCodec: RecordCodec<Buffer> = {
  key: TELEMETRY_BUFFER_KEY,
  decode: (raw) => {
    const parsed = TelemetryBufferRecordSchema.safeParse(raw);
    if (!parsed.success) return null;
    const { rev, ...value } = parsed.data;
    return { rev, value };
  },
  encode: ({ rev, value }) => ({ rev, ...value }),
  empty: EMPTY,
};

/** The counters a batch sums into one sample each; the rest travel one by one. */
const SUMMED = new Set<MetricSample["metric"]>(["summons", "items_carried"]);

/** The batch for these samples and reports: summed counters first, then the rest in order. */
export const batchOf = (samples: readonly MetricSample[], crashes: readonly ScrubbedReport[]): TelemetryBatch => {
  const sums = new Map<MetricSample["metric"], number>();
  const rest: MetricSample[] = [];
  for (const s of samples) {
    if (SUMMED.has(s.metric)) sums.set(s.metric, Math.min(MAX_COUNT, (sums.get(s.metric) ?? 0) + s.value));
    else rest.push(s);
  }
  const summed = [...sums].map(([metric, value]) => ({ metric, value }) as MetricSample);
  return { v: METRICS_VERSION, samples: [...summed, ...rest], crashes: [...crashes] };
};

export const createTelemetry = (api: TelemetryApi, now: () => number = Date.now) => {
  const consentStore = createRecordQueue(api.local, consentCodec);
  const bufferStore = createRecordQueue(api.local, bufferCodec);
  /** One batch at a time: a game ending and a summon right after don't send the same samples twice. */
  let sending: Promise<boolean> = Promise.resolve(true);

  const consent = async (): Promise<Consent | null> => (await consentStore.current()).value;

  const state = async (): Promise<ConsentState> => {
    const c = await consent();
    return { telemetry: c?.telemetry ?? false, crashReports: c?.crashReports ?? false, asked: c !== null };
  };

  /** The player answered the card, or changed a switch in the pause menu. */
  const setConsent = async (telemetry: boolean, crashReports: boolean): Promise<void> => {
    const res = await consentStore.write((current) => ({ telemetry, crashReports, askedAt: current?.askedAt ?? now() }));
    if (!res.ok) throw new Error("consent: stale after retries");
    // Withdrawn: whatever waited under that switch goes too.
    await bufferStore.write((b) =>
      (telemetry || b.samples.length === 0) && (crashReports || b.crashes.length === 0)
        ? UNCHANGED
        : { samples: telemetry ? b.samples : [], crashes: crashReports ? b.crashes : [], added: telemetry ? b.added : 0 },
    );
  };

  const send = async (): Promise<boolean> => {
    if (api.endpoint === "") return false;
    // Consent read again at send time: a sample counted while it was being withdrawn may
    // have joined after the buffer was cleared. Nothing goes out under a switch that's off.
    const allowed = await state();
    if ((!allowed.telemetry || !allowed.crashReports)) {
      await bufferStore.write((b) =>
        (allowed.telemetry || b.samples.length === 0) && (allowed.crashReports || b.crashes.length === 0)
          ? UNCHANGED
          : { samples: allowed.telemetry ? b.samples : [], crashes: allowed.crashReports ? b.crashes : [], added: allowed.telemetry ? b.added : 0 },
      );
    }
    const { value } = await bufferStore.current();
    if (value.samples.length === 0 && value.crashes.length === 0) return true;
    const sent = { samples: value.samples.length, crashes: value.crashes.length };
    let ok = false;
    try {
      const res = await api.fetch(api.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(batchOf(value.samples, value.crashes)),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      ok = res.ok;
    } catch {
      ok = false; // offline or refused: the samples wait for the next batch
    }
    if (!ok) return false;
    // New samples only ever join at the end, so the first `sent` are the ones that went.
    await bufferStore.write((b) => ({ samples: b.samples.slice(sent.samples), crashes: b.crashes.slice(sent.crashes), added: 0 }));
    return true;
  };

  /** Sends what waits, if anything does and the endpoint is set. False when nothing could be sent. */
  const flush = (): Promise<boolean> => {
    sending = sending.then(send, send);
    return sending;
  };

  /** A sample, kept only with consent to stats; a full buffer drops new ones. */
  const count = async (sample: MetricSample): Promise<void> => {
    if (!(await consent())?.telemetry) return;
    let due = false;
    await bufferStore.write((b) => {
      if (b.samples.length >= MAX_BATCH_SAMPLES) return UNCHANGED;
      const added = b.added + 1;
      due = added >= BATCH_EVERY;
      return { ...b, samples: [...b.samples, sample], added };
    });
    if (due) await flush();
  };

  /** A scrubbed crash report, kept only with consent to crash reports; sent at once, with what else waits. */
  const crash = async (report: ScrubbedReport): Promise<void> => {
    if (!(await consent())?.crashReports) return;
    await bufferStore.write((b) => (b.crashes.length >= MAX_BATCH_CRASHES ? UNCHANGED : { ...b, crashes: [...b.crashes, report] }));
    await flush(); // a crash ends the game, like a dismissal
  };

  return { state, setConsent, count, crash, flush };
};

export type Telemetry = ReturnType<typeof createTelemetry>;
