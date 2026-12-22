// Hand-written runtime guards: what the game uses to check page-derived values and
// in-page authority messages, so Zod never ships in game.js (CLAUDE.md rule 7;
// extension doc, Section 4.3). Each guard accepts exactly what its Zod schema in
// schemas/ accepts; test/guards.test.ts checks that on systematic mutants.

import { MAX_LOG_FRAME, type Command, type CommandLogEntry } from "./commands.js";
import {
  BROWSER_FAMILIES,
  CRASH_SOURCES,
  CRASH_VERSION,
  ERROR_CLASSES,
  EXTENSION_VERSION,
  MAX_BROWSER_MAJOR,
  MAX_REPORT_COMMANDS,
  MAX_REPORT_FRAMES,
  MAX_STACK_LINE,
  OS_FAMILIES,
  SKINS,
  STACK_FILES,
} from "./crash.js";
import { checkGhostRun, ELEMENT_PATH, GHOST_RUNS_PER_PAGE, GHOST_VERSION, MAX_GHOST_BLOCKS, MAX_GHOST_EVENTS, MAX_GHOST_WIDTH_PX } from "./ghost.js";
import { FRAME_MS_BUCKETS, MAX_COUNT, MAX_SESSION_S } from "./metrics.js";
import {
  AIR_REANCHOR_LIMIT_EM,
  CONTEXT_UTF16_UNITS,
  MAX_BLOCKS_PER_ARTICLE,
  MAX_BLOCK_UTF16_UNITS,
  MAX_HASH53,
  QUOTE_MAX_UTF16_UNITS,
  SPEED_CAP_EM_S,
} from "./limits.js";
import { isConsistentInventory, MAX_BAG_ITEMS } from "./inventory.js";
import type { OpReply } from "./store-ops.js";
import { MESSAGES_VERSION, RES_ERRORS, SHORTCUT_MAX, type Arrival, type ConsentState, type Elsewhere, type NoticeShown, type GhostRuns, type Res, type Shortcut } from "./messages.js";
import type {
  Anchor,
  BlockRef,
  Carry,
  Correct,
  GhostEvent,
  GhostRun,
  GrabGranted,
  GrabRequest,
  Heal,
  Inventory,
  Item,
  MetricSample,
  ObjectId,
  PageRef,
  Pos,
  PropSnapshot,
  Push,
  Rest,
  SavedSource,
  ScrubbedReport,
  Settle,
  Throw,
} from "./types.js";

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

/** Like Zod's strictObject: no unknown keys; required keys present; optional keys may be absent or undefined. */
const hasShape = (x: unknown, required: readonly string[], optional: readonly string[] = []): x is Obj => {
  if (!isObj(x)) return false;
  for (const key of Object.keys(x)) if (!required.includes(key) && !optional.includes(key)) return false;
  return required.every((key) => key in x);
};

const isFiniteNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isInt = (x: unknown, min: number, max: number): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
const inRange = (x: unknown, min: number, max: number): x is number => isFiniteNumber(x) && x >= min && x <= max;
const isString = (x: unknown): x is string => typeof x === "string";
const optional = <T>(x: unknown, check: (v: unknown) => v is T): boolean => x === undefined || check(x);

const TOKEN = /^[A-Za-z0-9:_-]{1,64}$/;
const LANG = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const isToken = (x: unknown): x is string => isString(x) && TOKEN.test(x);
const isOwnership = (x: unknown): x is number => isInt(x, 1, Number.MAX_SAFE_INTEGER);
const isMs = (x: unknown): x is number => isFiniteNumber(x) && x >= 0;

export const isBlockRef = (x: unknown): x is BlockRef =>
  hasShape(x, ["fp", "occ", "sec", "ord", "quote"], ["key", "copies"]) &&
  isInt(x["fp"], 0, MAX_HASH53) &&
  isInt(x["occ"], 0, MAX_BLOCKS_PER_ARTICLE) &&
  isInt(x["sec"], 0, MAX_HASH53) &&
  isInt(x["ord"], 0, MAX_BLOCKS_PER_ARTICLE) &&
  isString(x["quote"]) &&
  x["quote"].length <= QUOTE_MAX_UTF16_UNITS &&
  optional(x["key"], (k): k is string => isString(k) && k.length > 0) &&
  optional(x["copies"], (c): c is number => isInt(c, 1, MAX_BLOCKS_PER_ARTICLE) && (x["occ"] as number) < c);

export const isAnchor = (x: unknown): x is Anchor => {
  if (!isObj(x)) return false;
  if (x["kind"] === "text") {
    return hasShape(x, ["kind", "block", "offset"]) && isBlockRef(x["block"]) && isInt(x["offset"], 0, MAX_BLOCK_UTF16_UNITS);
  }
  if (x["kind"] === "box") {
    return hasShape(x, ["kind", "block", "u", "v"]) && isBlockRef(x["block"]) && inRange(x["u"], 0, 1) && inRange(x["v"], 0, 1);
  }
  return false;
};

const isAirOffset = (x: unknown): boolean => isFiniteNumber(x) && x > -AIR_REANCHOR_LIMIT_EM && x < AIR_REANCHOR_LIMIT_EM;
const isAirSpeed = (x: unknown): boolean => inRange(x, -SPEED_CAP_EM_S, SPEED_CAP_EM_S);

const isAirPos = (x: unknown): boolean =>
  hasShape(x, ["mode", "ref", "dx", "dy", "vx", "vy"]) &&
  x["mode"] === "air" &&
  isAnchor(x["ref"]) &&
  isAirOffset(x["dx"]) &&
  isAirOffset(x["dy"]) &&
  isAirSpeed(x["vx"]) &&
  isAirSpeed(x["vy"]);

export const isPos = (x: unknown): x is Pos => {
  if (!isObj(x)) return false;
  if (x["mode"] === "ground") {
    return hasShape(x, ["mode", "at", "facing"]) && isAnchor(x["at"]) && (x["facing"] === 1 || x["facing"] === -1);
  }
  return isAirPos(x);
};

export const isObjectId = (x: unknown): x is ObjectId => isToken(x);

export const isRest = (x: unknown): x is Rest =>
  (hasShape(x, ["on"]) && isAnchor(x["on"])) ||
  (hasShape(x, ["onObject", "dx", "dy"]) && isObjectId(x["onObject"]) && isFiniteNumber(x["dx"]) && isFiniteNumber(x["dy"])) ||
  (hasShape(x, ["margin", "near", "dy"]) &&
    (x["margin"] === "left" || x["margin"] === "right") &&
    isBlockRef(x["near"]) &&
    isFiniteNumber(x["dy"]));

export const isPageRef = (x: unknown): x is PageRef =>
  hasShape(x, ["lang", "pageId", "rev"]) &&
  isString(x["lang"]) &&
  x["lang"].length <= 32 &&
  LANG.test(x["lang"]) &&
  isInt(x["pageId"], 1, Number.MAX_SAFE_INTEGER) &&
  isInt(x["rev"], 1, Number.MAX_SAFE_INTEGER);

// --- Saved shapes (Section 7.1; M1 PR H carries one item through a link) ---

const CSS_COLOR = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/;
const FILE_NAME = /^[^/\\#<>[\]|{}\u0000-\u001f]{1,255}$/;
const ARTICLE_PATH = /^\/wiki\/[^\s?#<>"'\\]+$/;
const IMAGE_SRC = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/[^\s"'<>\\]+$/;
/** An image prop's picture source (ADR-024, decision 5): https, from Wikimedia's two media hosts only. */
export const isImageSrc = (x: unknown): x is string => isUtf16Max(x, 2048) && IMAGE_SRC.test(x as string);
const isImg = (x: unknown): boolean =>
  hasShape(x, ["src", "w", "h"]) && isImageSrc(x["src"]) && isInt(x["w"], 1, 100_000) && isInt(x["h"], 1, 100_000);
const FONT_FAMILY = /^[A-Za-z0-9 ,"'_-]{1,200}$/;
const SNAPSHOT_KINDS = ["heading", "image", "link", "word", "crate"];
const SNAPSHOT_ROLES = ["h2", "h3", "body", "link", "crate"];
const TEXT_KINDS = ["heading", "link", "word"];
const SNAPSHOT_TEXT_MAX = 200;
const CRATE_LABEL_MAX = 80;

const isUtf16Max = (x: unknown, max: number): x is string => isString(x) && x.length <= max;
const isCssColor = (x: unknown): boolean => isString(x) && CSS_COLOR.test(x);
const isPositive = (x: unknown): boolean => isFiniteNumber(x) && x > 0;

const isPropStyle = (x: unknown): boolean =>
  hasShape(x, ["family", "sizePx", "weight", "italic", "color"], ["dir"]) &&
  (x["dir"] === undefined || x["dir"] === "rtl") &&
  isString(x["family"]) &&
  FONT_FAMILY.test(x["family"]) &&
  inRange(x["sizePx"], 1, 200) &&
  isInt(x["weight"], 1, 1000) &&
  typeof x["italic"] === "boolean" &&
  isCssColor(x["color"]);

export const isPropSnapshot = (x: unknown): x is PropSnapshot => {
  if (!hasShape(x, ["kind", "role", "w", "h"], ["text", "imageFile", "label", "colors", "href", "style", "img"])) return false;
  const { kind, role } = x;
  const fields =
    SNAPSHOT_KINDS.includes(kind as string) &&
    SNAPSHOT_ROLES.includes(role as string) &&
    optional(x["text"], (t): t is string => isUtf16Max(t, SNAPSHOT_TEXT_MAX)) &&
    optional(x["imageFile"], (f): f is string => isString(f) && FILE_NAME.test(f)) &&
    optional(x["label"], (l): l is string => isUtf16Max(l, CRATE_LABEL_MAX)) &&
    optional(x["colors"], (c): c is object => hasShape(c, ["fg", "bg"]) && isCssColor(c["fg"]) && isCssColor(c["bg"])) &&
    optional(x["href"], (h): h is string => isUtf16Max(h, 512) && ARTICLE_PATH.test(h)) &&
    optional(x["style"], (s): s is object => isPropStyle(s)) &&
    optional(x["img"], (i): i is object => isImg(i)) &&
    isPositive(x["w"]) &&
    isPositive(x["h"]);
  if (!fields) return false;
  const crate = kind === "crate";
  if (crate !== (role === "crate")) return false;
  if (!crate && (x["label"] !== undefined || x["colors"] !== undefined)) return false;
  if (x["href"] !== undefined && kind !== "link") return false;
  if (x["style"] !== undefined && !TEXT_KINDS.includes(kind as string)) return false;
  if (x["img"] !== undefined && kind !== "image") return false;
  return !(kind === "image" && x["imageFile"] === undefined);
};

export const isSavedSource = (x: unknown): x is SavedSource => {
  if (!hasShape(x, ["lang", "pageId", "rev", "normVersion", "anchor"], ["context"])) return false;
  const { normVersion, anchor, context, ...page } = x;
  if (!isPageRef(page) || !isInt(normVersion, 1, 0xffff) || !isAnchor(anchor)) return false;
  if (!optional(context, (c): c is object => hasShape(c, ["before", "after"]) && isUtf16Max(c["before"], CONTEXT_UTF16_UNITS) && isUtf16Max(c["after"], CONTEXT_UTF16_UNITS))) return false;
  return (anchor.kind === "text") === (context !== undefined) && anchor.block.copies !== undefined;
};

export const isItem = (x: unknown): x is Item =>
  hasShape(x, ["id", "snapshot", "held", "acquiredAt", "origin", "season"], ["source", "resting"]) &&
  isToken(x["id"]) &&
  isPropSnapshot(x["snapshot"]) &&
  optional(x["source"], isSavedSource) &&
  typeof x["held"] === "boolean" &&
  optional(x["resting"], (r): r is true => r === true) &&
  isInt(x["acquiredAt"], 0, Number.MAX_SAFE_INTEGER) &&
  x["origin"] === "local" &&
  x["season"] === "s0";

// --- Room messages (ADR-002) ---

const isKeyframe = (x: unknown): boolean =>
  hasShape(x, ["at", "t", "kind"]) && isAnchor(x["at"]) && isMs(x["t"]) && (x["kind"] === "bounce" || x["kind"] === "hit");
const isKeyframes = (x: unknown): boolean => Array.isArray(x) && x.every(isKeyframe);

export const isGrabRequest = (x: unknown): x is GrabRequest =>
  hasShape(x, ["obj", "t"]) && isObjectId(x["obj"]) && isMs(x["t"]);

export const isGrabGranted = (x: unknown): x is GrabGranted =>
  hasShape(x, ["obj", "owner", "ownership"]) && isObjectId(x["obj"]) && isToken(x["owner"]) && isOwnership(x["ownership"]);

export const isCarry = (x: unknown): x is Carry =>
  hasShape(x, ["obj", "ownership", "pos"]) && isObjectId(x["obj"]) && isOwnership(x["ownership"]) && isAirPos(x["pos"]);

export const isThrow = (x: unknown): x is Throw =>
  hasShape(x, ["obj", "ownership", "from", "launch", "keyframes", "rest", "flightMs"]) &&
  isObjectId(x["obj"]) &&
  isOwnership(x["ownership"]) &&
  isPos(x["from"]) &&
  hasShape(x["launch"], ["vx", "vy"]) &&
  isFiniteNumber(x["launch"]["vx"]) &&
  isFiniteNumber(x["launch"]["vy"]) &&
  isKeyframes(x["keyframes"]) &&
  isRest(x["rest"]) &&
  isMs(x["flightMs"]);

export const isCorrect = (x: unknown): x is Correct =>
  hasShape(x, ["obj", "ownership", "keyframes", "rest"]) &&
  isObjectId(x["obj"]) &&
  isOwnership(x["ownership"]) &&
  isKeyframes(x["keyframes"]) &&
  isRest(x["rest"]);

export const isSettle = (x: unknown): x is Settle =>
  hasShape(x, ["obj", "ownership", "rest"]) && isObjectId(x["obj"]) && isOwnership(x["ownership"]) && isRest(x["rest"]);

export const isRelease = (x: unknown): x is Pick<Settle, "obj" | "ownership"> =>
  hasShape(x, ["obj", "ownership"]) && isObjectId(x["obj"]) && isOwnership(x["ownership"]);

export const isHeal = (x: unknown): x is Heal => hasShape(x, ["obj"]) && isObjectId(x["obj"]);

// --- Service worker → game (extension doc, Section 8) ---

export const isPush = (x: unknown): x is Push => {
  if (!isObj(x) || x["v"] !== MESSAGES_VERSION) return false;
  if (x["t"] === "game.stop") {
    return hasShape(x, ["v", "t", "reason"]) && (x["reason"] === "dismiss" || x["reason"] === "moved" || x["reason"] === "update");
  }
  return x["t"] === "game.claimRequest" && hasShape(x, ["v", "t"]);
};

/** Reply to game.ready (M1): the item carried in through a link, or null. */
const isGhostEvent = (x: unknown): x is GhostEvent => {
  if (!isObj(x) || !isMs(x["t"])) return false;
  switch (x["kind"]) {
    case "grab":
      return hasShape(x, ["t", "kind", "grab", "snapshot"]) && isGrabGranted(x["grab"]) && isPropSnapshot(x["snapshot"]);
    case "throw":
      return hasShape(x, ["t", "kind", "throw"]) && isThrow(x["throw"]);
    case "settle":
      return hasShape(x, ["t", "kind", "settle"]) && isSettle(x["settle"]);
    case "heal":
      return hasShape(x, ["t", "kind", "heal"]) && isHeal(x["heal"]);
    default:
      return false;
  }
};

/** An element entry of a run's table: its structural path from `body`. */
const isElementEntry = (x: unknown): boolean => hasShape(x, ["el"]) && isString(x["el"]) && ELEMENT_PATH.test(x["el"]);

/** A ghost run (S12): each field's shape, then the format's own rules (size, frames, block IDs). */
export const isGhostRun = (x: unknown): x is GhostRun =>
  hasShape(x, ["v", "page", "recordedAt", "widthPx", "blocks", "frames", "events"]) &&
  x["v"] === GHOST_VERSION &&
  isPageRef(x["page"]) &&
  isInt(x["recordedAt"], 0, Number.MAX_SAFE_INTEGER) &&
  isInt(x["widthPx"], 1, MAX_GHOST_WIDTH_PX) &&
  Array.isArray(x["blocks"]) &&
  x["blocks"].length <= MAX_GHOST_BLOCKS &&
  x["blocks"].every((b) => isBlockRef(b) || isElementEntry(b)) &&
  isString(x["frames"]) &&
  Array.isArray(x["events"]) &&
  x["events"].length <= MAX_GHOST_EVENTS &&
  x["events"].every(isGhostEvent) &&
  checkGhostRun(x as GhostRun) === null;

/** Reply to ghost.list. */
export const isGhostRuns = (x: unknown): x is GhostRuns =>
  hasShape(x, ["runs"]) && Array.isArray(x["runs"]) && x["runs"].length <= GHOST_RUNS_PER_PAGE && x["runs"].every(isGhostRun);

export const isConsentState = (x: unknown): x is ConsentState =>
  hasShape(x, ["telemetry", "crashReports", "asked"]) && typeof x["telemetry"] === "boolean" && typeof x["crashReports"] === "boolean" && typeof x["asked"] === "boolean";
/** A namespace (H1): what `crypto.randomUUID()` mints, as Zod's `uuid()` accepts it. */
export const isNamespace = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
export const isArrival = (x: unknown): x is Arrival =>
  hasShape(x, ["held", "consent", "ns", "keptInHand"]) &&
  (x["held"] === null || isItem(x["held"])) &&
  isConsentState(x["consent"]) &&
  isNamespace(x["ns"]) &&
  typeof x["keptInHand"] === "boolean";

/** Reply to game.ready while the game runs in another tab (M2 N3). */
export const isElsewhere = (x: unknown): x is Elsewhere => hasShape(x, ["elsewhere"]) && x["elsewhere"] === true;
/** Reply to notice.once (M2 N3). */
export const isNoticeShown = (x: unknown): x is NoticeShown => hasShape(x, ["show"]) && typeof x["show"] === "boolean";

/** Reply to inventory.get (M2 S2): the Store's record, held to the same rules as in storage. */
export const isInventory = (x: unknown): x is Inventory =>
  hasShape(x, ["rev", "items"]) &&
  isInt(x["rev"], 0, Number.MAX_SAFE_INTEGER) &&
  Array.isArray(x["items"]) &&
  x["items"].length <= MAX_BAG_ITEMS + 1 &&
  x["items"].every(isItem) &&
  isConsistentInventory(x["items"]);

const OP_STATUSES: readonly string[] = ["ok", "invalid", "full", "stale", "conflict", "expired", "gap"];
/** Reply to store.op (H1, "Operations"): the decision and the state at currentRev. */
export const isOpReply = (x: unknown): x is OpReply =>
  hasShape(x, ["seq", "status", "committedRev", "currentRev", "state"]) &&
  isInt(x["seq"], 1, Number.MAX_SAFE_INTEGER) &&
  typeof x["status"] === "string" &&
  OP_STATUSES.includes(x["status"]) &&
  (x["committedRev"] === null || isInt(x["committedRev"], 0, Number.MAX_SAFE_INTEGER)) &&
  isInt(x["currentRev"], 0, Number.MAX_SAFE_INTEGER) &&
  isInventory(x["state"]) &&
  x["state"].rev === x["currentRev"];

/** Reply to the Store's writes (inventory.add, remove, take, stow): the new rev. */
export const isRev = (x: unknown): x is { rev: number } => hasShape(x, ["rev"]) && isInt(x["rev"], 0, Number.MAX_SAFE_INTEGER);

export const isShortcut = (x: unknown): x is Shortcut =>
  hasShape(x, ["shortcut"]) && typeof x["shortcut"] === "string" && x["shortcut"].length <= SHORTCUT_MAX;

/** A reply whose data passes `isData`, or a reply carrying one of the known errors. */
export const isRes = <T>(x: unknown, isData: (d: unknown) => d is T): x is Res<T> => {
  if (!isObj(x)) return false;
  if (x["ok"] === true) return hasShape(x, ["ok", "data"]) && isData(x["data"]);
  if (x["ok"] === false) return hasShape(x, ["ok", "error"]) && (RES_ERRORS as readonly unknown[]).includes(x["error"]);
  return false;
};

// --- Telemetry (ADR-009) ---

export const isMetricSample = (x: unknown): x is MetricSample => {
  if (!hasShape(x, ["metric", "value"])) return false;
  const value = x["value"];
  switch (x["metric"]) {
    case "session_length_s":
      return isInt(value, 0, MAX_SESSION_S);
    case "summons":
    case "items_carried":
      return isInt(value, 0, MAX_COUNT);
    case "frame_ms_bucket":
      return (FRAME_MS_BUCKETS as readonly unknown[]).includes(value);
    default:
      return false;
  }
};

const oneOf = <T extends string>(list: readonly T[]) => (x: unknown): x is T => isString(x) && (list as readonly string[]).includes(x);
const isArrayOf = <T>(x: unknown, max: number, check: (v: unknown) => v is T): x is T[] => Array.isArray(x) && x.length <= max && x.every(check);

export const isCommand = (x: unknown): x is Command => {
  if (!isObj(x)) return false;
  switch (x["t"]) {
    case "move":
      return hasShape(x, ["t", "x"]) && (x["x"] === -1 || x["x"] === 0 || x["x"] === 1);
    case "jump":
    case "crouch":
    case "sprint":
    case "low":
      return hasShape(x, ["t", "down"]) && typeof x["down"] === "boolean";
    case "grab":
    case "kick":
      return hasShape(x, ["t"]);
    default:
      return false;
  }
};

export const isCommandLogEntry = (x: unknown): x is CommandLogEntry => hasShape(x, ["f", "c"]) && isInt(x["f"], 0, MAX_LOG_FRAME) && isCommand(x["c"]);

const isFrame = (x: unknown): boolean =>
  hasShape(x, ["file", "line", "col"]) && oneOf(STACK_FILES)(x["file"]) && isInt(x["line"], 1, MAX_STACK_LINE) && isInt(x["col"], 0, MAX_STACK_LINE);

const isCrashEnv = (x: unknown): boolean =>
  hasShape(x, ["ext", "browser", "os", "skin", "density"]) &&
  isString(x["ext"]) &&
  EXTENSION_VERSION.test(x["ext"]) &&
  hasShape(x["browser"], ["family", "major"]) &&
  oneOf(BROWSER_FAMILIES)(x["browser"]["family"]) &&
  isInt(x["browser"]["major"], 0, MAX_BROWSER_MAJOR) &&
  oneOf(OS_FAMILIES)(x["os"]) &&
  oneOf(SKINS)(x["skin"]) &&
  oneOf(["A", "B", "C"])(x["density"]);

export const isScrubbedReport = (x: unknown): x is ScrubbedReport =>
  hasShape(x, ["v", "where", "errorClass", "frames", "commands", "env"]) &&
  x["v"] === CRASH_VERSION &&
  oneOf(CRASH_SOURCES)(x["where"]) &&
  oneOf(ERROR_CLASSES)(x["errorClass"]) &&
  isArrayOf(x["frames"], MAX_REPORT_FRAMES, (f): f is unknown => isFrame(f)) &&
  isArrayOf(x["commands"], MAX_REPORT_COMMANDS, isCommandLogEntry) &&
  isCrashEnv(x["env"]);
