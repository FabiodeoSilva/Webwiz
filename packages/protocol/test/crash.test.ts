// ScrubbedReport (extension doc, Section 10.3): a closed schema like the metric
// list. Nothing in it can carry free text: error messages, URLs, titles and page
// text have no field to travel in.
import { describe, expect, it } from "vitest";
import { ERROR_CLASSES, MAX_REPORT_COMMANDS, MAX_REPORT_FRAMES } from "../src/index.js";
import { ReqSchema, ScrubbedReportSchema } from "../src/schemas/index.js";

export const report = {
  v: 1,
  where: "game",
  errorClass: "TypeError",
  frames: [
    { file: "game.js", line: 1, col: 4821 },
    { file: "chunk", line: 3, col: 17 },
  ],
  commands: [
    { f: 0, c: { t: "move", x: 1 } },
    { f: 12, c: { t: "jump", down: true } },
    { f: 20, c: { t: "crouch", down: false } },
    { f: 21, c: { t: "sprint", down: true } },
    { f: 22, c: { t: "low", down: true } },
    { f: 23, c: { t: "kick" } },
  ],
  env: { ext: "0.1.0", browser: { family: "chrome", major: 142 }, os: "linux", skin: "vector-2022", density: "B" },
} as const;

describe("ScrubbedReport", () => {
  it("accepts a report", () => {
    expect(ScrubbedReportSchema.safeParse(report).success).toBe(true);
    expect(ReqSchema.safeParse({ v: 1, t: "crash.report", report }).success).toBe(true);
  });

  it.each([
    ["an error message", { ...report, message: "Cannot read properties of undefined (reading 'Toaster')" }],
    ["an error class off the closed list", { ...report, errorClass: "ToasterError" }],
    ["a stack frame's function name", { ...report, frames: [{ file: "game.js", line: 1, col: 1, fn: "onToaster" }] }],
    ["a file that isn't one of ours", { ...report, frames: [{ file: "https://en.wikipedia.org/wiki/Toaster", line: 1, col: 1 }] }],
    ["a kick with page data", { ...report, commands: [{ f: 0, c: { t: "kick", page: "Toaster" } }] }],
    ["a command with text", { ...report, commands: [{ f: 0, c: { t: "say", text: "Toaster" } }] }],
    ["a command with an extra field", { ...report, commands: [{ f: 0, c: { t: "move", x: 1, page: "Toaster" } }] }],
    ["an extension version with text", { ...report, env: { ...report.env, ext: "0.1.0 Toaster" } }],
    ["a skin off the closed list", { ...report, env: { ...report.env, skin: "Toaster" } }],
    ["a page", { ...report, page: { lang: "en", pageId: 242672, rev: 1 } }],
  ])("refuses %s", (_name, bad) => {
    expect(ScrubbedReportSchema.safeParse(bad).success).toBe(false);
  });

  it("is bounded", () => {
    const frame = report.frames[0];
    const command = report.commands[0];
    expect(ScrubbedReportSchema.safeParse({ ...report, frames: Array(MAX_REPORT_FRAMES).fill(frame) }).success).toBe(true);
    expect(ScrubbedReportSchema.safeParse({ ...report, frames: Array(MAX_REPORT_FRAMES + 1).fill(frame) }).success).toBe(false);
    expect(ScrubbedReportSchema.safeParse({ ...report, commands: Array(MAX_REPORT_COMMANDS).fill(command) }).success).toBe(true);
    expect(ScrubbedReportSchema.safeParse({ ...report, commands: Array(MAX_REPORT_COMMANDS + 1).fill(command) }).success).toBe(false);
  });

  it("names every built-in error class, and Other for the rest", () => {
    expect(ERROR_CLASSES).toEqual(expect.arrayContaining(["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "Other"]));
  });
});
