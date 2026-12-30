// The hand-written guards (default entry, no Zod) must accept and reject exactly
// what the Zod schemas (schemas entry) do. Each guard is run against its schema on
// valid samples and on systematic mutants of them: every key removed, an unknown
// key added, and every leaf replaced by each awkward value below.
import { describe, expect, it } from "vitest";
import * as G from "../src/index.js";
import * as S from "../src/schemas/index.js";

const AWKWARD: unknown[] = [
  undefined, null, true, false, {}, [], [1],
  -1, 0, 1, -0.5, 0.25, 1.5, 63.99, 64, -64, 511, 511.5, 512, 65_535, 65_536, 2 ** 53 - 1, 2 ** 53, NaN, Infinity, -Infinity,
  "", "x", "en", "obj-1", "has space", "x".repeat(24), "x".repeat(25), "🧙".repeat(12), "🧙".repeat(12) + "a",
  "text", "box", "ground", "air", "left", "top", "bounce", "game.stop", "dismiss",
];

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function* mutants(value: unknown): Generator<unknown> {
  yield* AWKWARD;
  if (Array.isArray(value)) {
    yield [];
    for (let i = 0; i < value.length; i++) {
      for (const m of mutants(value[i])) yield value.map((x, j) => (j === i ? m : x));
    }
    for (const extra of AWKWARD) yield [...value, extra];
  } else if (isPlainObject(value)) {
    yield { ...value, zz: 1 };
    for (const key of Object.keys(value)) {
      const { [key]: _drop, ...without } = value;
      yield without;
      for (const m of mutants(value[key])) yield { ...value, [key]: m };
    }
  }
}

const block = { fp: 2 ** 52 + 5, occ: 0, sec: 99, ord: 3, quote: "The toaster is a small e" };
const blockKeyed = { ...block, key: "heading:History", quote: "🧙".repeat(12) };
const textAnchor = { kind: "text", block, offset: 412 };
const boxAnchor = { kind: "box", block: blockKeyed, u: 0.25, v: 1 };
const ground = { mode: "ground", at: textAnchor, facing: -1 };
const air = { mode: "air", ref: boxAnchor, dx: -1.5, dy: 3, vx: 12, vy: -40 };
const rests = [{ on: textAnchor }, { onObject: "obj-2", dx: 0.5, dy: -1 }, { margin: "right", near: block, dy: 2 }];
const keyframe = { at: textAnchor, t: 250, kind: "bounce" };
const style = { family: "'Linux Libertine', Georgia, serif", sizePx: 28.8, weight: 400, italic: false, color: "rgb(0, 0, 0)" };
const snapshots = [
  { kind: "heading", text: "History", role: "h2", style, w: 8, h: 1.8 },
  { kind: "word", text: "קומקום", role: "body", style: { ...style, dir: "rtl" }, w: 3, h: 1 },
  { kind: "link", text: "Kettle", role: "link", href: "/wiki/Kettle", style: { ...style, italic: true, color: "rgba(51, 102, 204, 0.5)" }, w: 3, h: 1 },
  { kind: "image", imageFile: "Toaster.jpg", role: "body", w: 10, h: 7.5 },
  { kind: "image", imageFile: "Toaster.jpg", role: "body", img: { src: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Toaster.jpg", w: 250, h: 188 }, w: 10, h: 7.5 },
  { kind: "crate", role: "crate", label: "table: Specifications", colors: { fg: "rgb(1, 2, 3)", bg: "rgb(250, 250, 250)" }, w: 4, h: 4 },
];
const counted = { ...block, copies: 1 };
const sources = [
  { lang: "en", pageId: 30654, rev: 1250000000, normVersion: 2, anchor: { kind: "text", block: counted, offset: 4 }, context: { before: "The ", after: "toaster is a sma" } },
  { lang: "en", pageId: 30654, rev: 1250000000, normVersion: 2, anchor: { kind: "box", block: { ...blockKeyed, occ: 1, copies: 2 }, u: 0, v: 0.5 } },
];
const item = { id: "it-1a2b", snapshot: snapshots[0], source: sources[0], held: true, acquiredAt: 1765000000000, origin: "local", season: "s0" };

const frames = G.toBase64(
  G.packFrames([
    { mode: "ground", block: 0, at: { kind: "text", offset: 3 }, facing: 1 },
    { mode: "air", block: 1, ref: { kind: "box", u: 0.5, v: 0.25 }, dx: 1.5, dy: -2, vx: 3, vy: -12 },
  ]),
);
const ghostRun = {
  v: 2,
  page: { lang: "en", pageId: 30654, rev: 1250000000 },
  recordedAt: 1765000000000,
  widthPx: 1280,
  blocks: [block, { el: "body > *:nth-child(2) > *:nth-child(5)" }],
  frames,
  events: [
    { t: 100, kind: "grab", grab: { obj: "l:p1", owner: "local", ownership: 1 }, snapshot: snapshots[0] },
    { t: 900, kind: "throw", throw: { obj: "l:p1", ownership: 1, from: ground, launch: { vx: 12, vy: -20 }, keyframes: [keyframe], rest: rests[0], flightMs: 600 } },
    { t: 1500, kind: "settle", settle: { obj: "l:p1", ownership: 1, rest: rests[0] } },
    { t: 9000, kind: "heal", heal: { obj: "l:p1" } },
  ],
};

type Case = [name: string, guard: (x: unknown) => boolean, schema: { safeParse(x: unknown): { success: boolean } }, samples: unknown[]];

const CASES: Case[] = [
  ["isBlockRef", G.isBlockRef, S.BlockRefSchema, [block, blockKeyed, { ...block, occ: 1, copies: 2 }]],
  ["isAnchor", G.isAnchor, S.AnchorSchema, [textAnchor, boxAnchor]],
  ["isPos", G.isPos, S.PosSchema, [ground, air]],
  ["isObjectId", G.isObjectId, S.ObjectIdSchema, ["obj-1", "h:12:0"]],
  ["isRest", G.isRest, S.RestSchema, rests],
  ["isPageRef", G.isPageRef, S.PageRefSchema, [{ lang: "zh-min-nan", pageId: 242672, rev: 1387199350 }]],
  ["isGrabRequest", G.isGrabRequest, S.GrabRequestSchema, [{ obj: "h:1", t: 1000 }]],
  ["isGrabGranted", G.isGrabGranted, S.GrabGrantedSchema, [{ obj: "h:1", owner: "local", ownership: 1 }]],
  ["isCarry", G.isCarry, S.CarrySchema, [{ obj: "h:1", ownership: 2, pos: air }]],
  [
    "isThrow",
    G.isThrow,
    S.ThrowSchema,
    [{ obj: "h:1", ownership: 1, from: ground, launch: { vx: 12, vy: -20 }, keyframes: [keyframe], rest: rests[0], flightMs: 900 }],
  ],
  ["isCorrect", G.isCorrect, S.CorrectSchema, [{ obj: "h:1", ownership: 3, keyframes: [keyframe, { ...keyframe, kind: "hit" }], rest: rests[1] }]],
  ["isSettle", G.isSettle, S.SettleSchema, rests.map((rest) => ({ obj: "h:1", ownership: 1, rest }))],
  ["isHeal", G.isHeal, S.HealSchema, [{ obj: "h:1" }]],
  ["isPush", G.isPush, S.PushSchema, [{ v: 1, t: "game.stop", reason: "moved" }, { v: 1, t: "game.claimRequest" }]],
  [
    "isMetricSample",
    G.isMetricSample,
    S.MetricSampleSchema,
    [
      { metric: "session_length_s", value: 600 },
      { metric: "summons", value: 3 },
      { metric: "frame_ms_bucket", value: 33 },
    ],
  ],
  [
    "isScrubbedReport",
    G.isScrubbedReport,
    S.ScrubbedReportSchema,
    [
      {
        v: 1,
        where: "game",
        errorClass: "TypeError",
        frames: [{ file: "game.js", line: 1, col: 4821 }],
        commands: [
          { f: 0, c: { t: "move", x: -1 } },
          { f: 3, c: { t: "jump", down: false } },
          { f: 9, c: { t: "crouch", down: true } },
          { f: 10, c: { t: "sprint", down: true } }, // B4: Shift
          { f: 11, c: { t: "low", down: false } }, // B4: C
        ],
        env: { ext: "0.1.0", browser: { family: "edge", major: 142 }, os: "win", skin: "vector", density: "C" },
      },
      { v: 1, where: "worker", errorClass: "Other", frames: [], commands: [], env: { ext: "1", browser: { family: "other", major: 0 }, os: "other", skin: "other", density: "A" } },
    ],
  ],
  ["isPropSnapshot", G.isPropSnapshot, S.PropSnapshotSchema, snapshots],
  ["isSavedSource", G.isSavedSource, S.SavedSourceSchema, sources],
  ["isItem", G.isItem, S.ItemSchema, [item, { ...item, snapshot: snapshots[2], source: sources[1], held: false, acquiredAt: 0 }, { id: "it-sp", snapshot: snapshots[0], held: true, acquiredAt: 1, origin: "local", season: "s0" }, { id: "it-r", snapshot: snapshots[0], held: false, resting: true, acquiredAt: 1, origin: "local", season: "s0" }]],
  [
    "isArrival",
    G.isArrival,
    S.ArrivalSchema,
    [
      { held: null, consent: { telemetry: false, crashReports: false, asked: false }, ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13", keptInHand: false },
      { held: item, consent: { telemetry: true, crashReports: false, asked: true }, ns: "C0FFEE00-1234-4ABC-8DEF-0123456789AB", keptInHand: true },
    ],
  ],
  ["isElsewhere", G.isElsewhere, S.ElsewhereSchema, [{ elsewhere: true }]],
  [
    "isOpReply",
    G.isOpReply,
    S.OpReplySchema,
    [
      { seq: 1, status: "ok", committedRev: 3, currentRev: 3, state: { rev: 3, items: [] } },
      { seq: 9, status: "expired", committedRev: null, currentRev: 0, state: { rev: 0, items: [item] } },
      { seq: 2, status: "conflict", committedRev: 1, currentRev: 4, state: { rev: 4, items: [] } },
    ],
  ],
  ["isNoticeShown", G.isNoticeShown, S.NoticeShownSchema, [{ show: true }, { show: false }]],
  [
    "isInventory",
    G.isInventory,
    S.InventorySchema,
    [
      { rev: 0, items: [] },
      { rev: 7, items: [item, { ...item, id: "it-2", snapshot: snapshots[2], source: sources[1], held: false, acquiredAt: 0 }] },
    ],
  ],
  ["isRev", G.isRev, S.RevSchema, [{ rev: 0 }, { rev: 12 }]],
  ["isGhostRun", G.isGhostRun, S.GhostRunSchema, [ghostRun, { ...ghostRun, blocks: [], frames: "", events: [] }]],
  ["isGhostRuns", G.isGhostRuns, S.GhostRunsSchema, [{ runs: [] }, { runs: [ghostRun] }]],
  ["isShortcut", G.isShortcut, S.ShortcutSchema, [{ shortcut: "Ctrl+Shift+X" }, { shortcut: "" }]],
  [
    "isRes(isPageRef)",
    (x) => G.isRes(x, G.isPageRef),
    S.resSchema(S.PageRefSchema),
    [{ ok: true, data: { lang: "en", pageId: 1, rev: 2 } }, { ok: false, error: "stale" }],
  ],
  // R3 (architect, 12-30): consent.set and consent.get answer the ConsentState the worker has.
  ["isConsentState", G.isConsentState, S.ConsentStateSchema, [{ telemetry: false, crashReports: false, asked: false }, { telemetry: true, crashReports: false, asked: true }]],
  [
    "isRes(isConsentState)",
    (x) => G.isRes(x, G.isConsentState),
    S.resSchema(S.ConsentStateSchema),
    [{ ok: true, data: { telemetry: false, crashReports: true, asked: true } }, { ok: false, error: "internal" }],
  ],
];

describe("guards agree with the Zod schemas", () => {
  it.each(CASES)("%s", (_name, guard, schema, samples) => {
    let checked = 0;
    const disagreements: string[] = [];
    for (const sample of samples) {
      expect(schema.safeParse(sample).success).toBe(true); // the samples really are valid
      for (const candidate of [sample, ...mutants(sample)]) {
        checked++;
        const expected = schema.safeParse(candidate).success;
        if (guard(candidate) !== expected) {
          disagreements.push(`${expected ? "rejected" : "accepted"} ${JSON.stringify(candidate, (_k, v: unknown) => (v === undefined ? "__undefined__" : typeof v === "number" && !Number.isFinite(v) ? String(v) : v))}`);
        }
      }
    }
    expect(disagreements.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(40);
  });
});

describe("isPropSnapshot and the schema agree on image sources (ADR-024, decision 5)", () => {
  it.each([
    "https://upload.wikimedia.org/wikipedia/commons/a/ab/Toaster.jpg",
    "https://thumb.wikimedia.org/x/A.png",
    "http://upload.wikimedia.org/a.png",
    "https://evil.example/A.png",
    "https://upload.wikimedia.org.example.org/a.png",
    "https://thumb.wikimedia.org:444/A.png",
    "https://user@upload.wikimedia.org/a.png",
    "https://UPLOAD.wikimedia.org/a.png",
    "//upload.wikimedia.org/a.png",
    "data:image/png;base64,AAAA",
    'https://upload.wikimedia.org/a".png',
    "https://upload.wikimedia.org/a b.png",
    `https://upload.wikimedia.org/${"a".repeat(2048)}`,
  ])("%s", (src) => {
    const snapshot = { kind: "image", imageFile: "A.png", role: "body", img: { src, w: 1, h: 1 }, w: 1, h: 1 };
    expect(G.isPropSnapshot(snapshot)).toBe(S.PropSnapshotSchema.safeParse(snapshot).success);
  });
});
