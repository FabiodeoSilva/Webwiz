// The crash-report scrubber (extension doc, Section 10.3): whatever an error
// carries, only its class name, our own files' line numbers, the command log and
// the closed environment fields leave.
import { isScrubbedReport, type Command } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { browserOf, osOf, scrubCrash } from "../src/index.js";

const ID = "abcdefghijklmnopabcdefghijklmnop";
const env = { ext: "0.1.0", browser: { family: "chrome", major: 142 }, os: "linux", skin: "vector-2022", density: "B" } as const;
const PAGE_TEXT = "A toaster is a small electric appliance";

const errorWith = (name: string, message: string, stack: string) => {
  const e = new Error(message);
  e.name = name;
  e.stack = stack;
  return e;
};

const STACK = [
  `TypeError: Cannot read properties of null (reading '${PAGE_TEXT}')`,
  `    at scanBlock (chrome-extension://${ID}/game.js:1:4821)`,
  `    at chrome-extension://${ID}/chunks/layout-x1y2.js:3:17`,
  "    at https://en.wikipedia.org/w/load.php?modules=Toaster:1:2",
  `    at chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/game.js:9:9`,
  `    at chrome-extension://${ID}/../../wiki/Toaster.js:5:5`,
  `    at Object.<anonymous> (chrome-extension://${ID}/background.js:12:340)`,
].join("\n");

describe("scrubCrash", () => {
  it("keeps the class name and our own frames, and nothing of the message", () => {
    const report = scrubCrash({ error: errorWith("TypeError", `Cannot read '${PAGE_TEXT}'`, STACK), extensionId: ID, where: "game", commands: [], env });
    expect(report).toEqual({
      v: 1,
      where: "game",
      errorClass: "TypeError",
      frames: [
        { file: "game.js", line: 1, col: 4821 },
        { file: "chunk", line: 3, col: 17 },
        { file: "background.js", line: 12, col: 340 },
      ],
      commands: [],
      env,
    });
    expect(JSON.stringify(report)).not.toMatch(/toaster|wikipedia|scanBlock|Cannot/i);
    expect(isScrubbedReport(report)).toBe(true);
  });

  it.each([
    ["a custom class name", errorWith("ToasterError", "x", ""), "Other"],
    ["a DOMException", new DOMException("Toaster", "QuotaExceededError"), "QuotaExceededError"],
    ["a thrown string", "Toaster", "Other"],
    ["a thrown object posing as an error", { name: "TypeError", message: PAGE_TEXT, stack: STACK }, "Other"],
    ["null", null, "Other"],
  ])("reduces %s to a class on the closed list", (_name, error, errorClass) => {
    const report = scrubCrash({ error, extensionId: ID, where: "game", commands: [], env });
    expect(report.errorClass).toBe(errorClass);
    expect(JSON.stringify(report)).not.toMatch(/toaster/i);
    expect(isScrubbedReport(report)).toBe(true);
  });

  it("keeps the last commands, copied field by field", () => {
    const commands = Array.from({ length: 1100 }, (_, f) => ({ f, c: { t: "move", x: 1, note: PAGE_TEXT } as unknown as Command }));
    const report = scrubCrash({ error: new Error(PAGE_TEXT), extensionId: ID, where: "game", commands, env });
    expect(report.commands).toHaveLength(1024);
    expect(report.commands[0]).toEqual({ f: 76, c: { t: "move", x: 1 } });
    expect(isScrubbedReport(report)).toBe(true);
  });

  it("copies the kick command without page-derived fields", () => {
    const commands = [{ f: 1, c: { t: "kick", note: PAGE_TEXT } as unknown as Command }];
    const report = scrubCrash({ error: new Error(PAGE_TEXT), extensionId: ID, where: "game", commands, env });
    expect(report.commands).toEqual([{ f: 1, c: { t: "kick" } }]);
    expect(isScrubbedReport(report)).toBe(true);
  });

  it("copies the environment field by field", () => {
    const wider = { ...env, url: `https://en.wikipedia.org/wiki/${PAGE_TEXT}`, browser: { ...env.browser, title: PAGE_TEXT } } as typeof env;
    const report = scrubCrash({ error: new Error(PAGE_TEXT), extensionId: ID, where: "game", commands: [], env: wider });
    expect(report.env).toEqual(env);
    expect(isScrubbedReport(report)).toBe(true);
  });

  it("caps the frames and survives a stack that isn't a string", () => {
    const deep = errorWith("RangeError", "", Array.from({ length: 100 }, (_, i) => `    at chrome-extension://${ID}/game.js:1:${i}`).join("\n"));
    expect(scrubCrash({ error: deep, extensionId: ID, where: "game", commands: [], env }).frames).toHaveLength(32);
    const odd = new Error("x");
    Object.defineProperty(odd, "stack", { value: { toString: () => PAGE_TEXT } });
    expect(scrubCrash({ error: odd, extensionId: ID, where: "game", commands: [], env }).frames).toEqual([]);
  });
});

describe("environment", () => {
  it.each([
    [[{ brand: "Not_A Brand", version: "24" }, { brand: "Chromium", version: "142" }, { brand: "Microsoft Edge", version: "142" }], { family: "edge", major: 142 }],
    [[{ brand: "Google Chrome", version: "142" }, { brand: "Chromium", version: "142" }], { family: "chrome", major: 142 }],
    [[{ brand: "Chromium", version: "143" }], { family: "chrome", major: 143 }],
    [[{ brand: "Brave", version: "1" }], { family: "other", major: 0 }],
    [undefined, { family: "other", major: 0 }],
  ])("browser from brands %j", (brands, expected) => {
    expect(browserOf(brands)).toEqual(expected);
  });

  it.each([
    ["Windows", "win"],
    ["macOS", "mac"],
    ["Linux", "linux"],
    ["Chrome OS", "cros"],
    ["Android", "android"],
    ["", "other"],
  ])("OS from platform %j", (platform, os) => {
    expect(osOf(platform)).toBe(os);
  });
});
