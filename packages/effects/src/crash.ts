// Crash-report scrubbing (extension doc, Section 10.3). Whatever an error holds,
// a report keeps only: its class name if it's on the closed list, the file, line
// and column of frames in our own bundle files, the last commands (copied field
// by field), and the closed environment fields. Error messages, function names
// and every other URL are dropped: they can quote page text.

import {
  CRASH_VERSION,
  ERROR_CLASSES,
  MAX_BROWSER_MAJOR,
  MAX_REPORT_COMMANDS,
  MAX_REPORT_FRAMES,
  MAX_STACK_LINE,
  type Command,
  type CommandLogEntry,
  type ErrorClass,
  type ScrubbedReport,
} from "@webwiz/protocol";

type Frame = ScrubbedReport["frames"][number];
export type CrashEnv = ScrubbedReport["env"];

export type CrashInput = {
  error: unknown;
  /** Our extension's ID (chrome.runtime.id): only frames from its own URLs are kept. */
  extensionId: string;
  where: ScrubbedReport["where"];
  commands: readonly CommandLogEntry[];
  env: CrashEnv;
};

/** The class name, if the error is a real Error (or DOMException) whose name is on the closed list. */
const errorClassOf = (error: unknown): ErrorClass => {
  const isError = error instanceof Error || (typeof DOMException !== "undefined" && error instanceof DOMException);
  const name = isError ? (error as { name?: unknown }).name : undefined;
  return (ERROR_CLASSES as readonly unknown[]).includes(name) && name !== "Other" ? (name as ErrorClass) : "Other";
};

const FRAME = /chrome-extension:\/\/([a-p]{32})\/([A-Za-z0-9_\-/.]+?\.js):(\d+):(\d+)/;

const fileOf = (path: string): Frame["file"] | null => {
  if (path === "game.js" || path === "background.js" || path === "relay.js") return path;
  return /^chunks\/[A-Za-z0-9_-]+\.js$/.test(path) ? "chunk" : null;
};

const framesOf = (error: unknown, extensionId: string): Frame[] => {
  const stack = error instanceof Error ? (error as { stack?: unknown }).stack : undefined;
  if (typeof stack !== "string") return [];
  const frames: Frame[] = [];
  for (const text of stack.split("\n")) {
    const m = FRAME.exec(text);
    if (!m || m[1] !== extensionId) continue;
    const file = fileOf(m[2] as string);
    const line = Number(m[3]);
    const col = Number(m[4]);
    if (file && line >= 1 && line <= MAX_STACK_LINE && col <= MAX_STACK_LINE) frames.push({ file, line, col });
    if (frames.length === MAX_REPORT_FRAMES) break;
  }
  return frames;
};

/** A command rebuilt from its known fields only. */
const copyCommand = (c: Command): Command => {
  switch (c.t) {
    case "move":
      return { t: "move", x: c.x };
    case "jump":
      return { t: "jump", down: c.down };
    case "crouch":
      return { t: "crouch", down: c.down };
    case "sprint":
      return { t: "sprint", down: c.down };
    case "low":
      return { t: "low", down: c.down };
    case "grab":
      return { t: "grab" };
    case "kick":
      return { t: "kick" };
  }
};

/** The environment rebuilt from its known fields only: a caller's object may carry more. */
const copyEnv = (env: CrashEnv): CrashEnv => ({
  ext: env.ext,
  browser: { family: env.browser.family, major: env.browser.major },
  os: env.os,
  skin: env.skin,
  density: env.density,
});

export const scrubCrash = (input: CrashInput): ScrubbedReport => ({
  v: CRASH_VERSION,
  where: input.where,
  errorClass: errorClassOf(input.error),
  frames: framesOf(input.error, input.extensionId),
  commands: input.commands.slice(-MAX_REPORT_COMMANDS).map((e) => ({ f: e.f, c: copyCommand(e.c) })),
  env: copyEnv(input.env),
});

/** The browser from navigator.userAgentData.brands (Chromium only reports brands; others are "other"). */
export const browserOf = (brands: readonly { brand: string; version: string }[] | undefined): CrashEnv["browser"] => {
  const find = (name: string) => brands?.find((b) => b.brand === name);
  const edge = find("Microsoft Edge");
  const chrome = find("Google Chrome") ?? find("Chromium");
  const family = edge ? "edge" : chrome ? "chrome" : "other";
  const major = Number.parseInt((edge ?? chrome)?.version ?? "", 10);
  return { family, major: family !== "other" && Number.isSafeInteger(major) && major >= 0 && major <= MAX_BROWSER_MAJOR ? major : 0 };
};

/** The OS family from navigator.userAgentData.platform. */
export const osOf = (platform: string): CrashEnv["os"] => {
  const known: Record<string, CrashEnv["os"]> = { Windows: "win", macOS: "mac", Linux: "linux", "Chrome OS": "cros", ChromeOS: "cros", Android: "android" };
  return known[platform] ?? "other";
};
