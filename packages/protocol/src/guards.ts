// Hand-written runtime guards: what the game uses to check page-derived values and
// in-page authority messages, so Zod never ships in game.js (CLAUDE.md rule 7;
// extension doc, Section 4.3). Each guard accepts exactly what its Zod schema in
// schemas/ accepts; test/guards.test.ts checks that on systematic mutants.

import { FRAME_MS_BUCKETS, MAX_COUNT, MAX_SESSION_S } from "./metrics.js";
import {
  AIR_REANCHOR_LIMIT_EM,
  MAX_BLOCKS_PER_ARTICLE,
  MAX_BLOCK_UTF16_UNITS,
  MAX_HASH53,
  QUOTE_MAX_UTF16_UNITS,
  SPEED_CAP_EM_S,
} from "./limits.js";
import { MESSAGES_VERSION, RES_ERRORS, type Res } from "./messages.js";
import type {
  Anchor,
  BlockRef,
  Carry,
  Correct,
  GrabGranted,
  GrabRequest,
  Heal,
  MetricSample,
  ObjectId,
  PageRef,
  Pos,
  Push,
  Rest,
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
  hasShape(x, ["fp", "occ", "sec", "ord", "quote"], ["key"]) &&
  isInt(x["fp"], 0, MAX_HASH53) &&
  isInt(x["occ"], 0, MAX_BLOCKS_PER_ARTICLE) &&
  isInt(x["sec"], 0, MAX_HASH53) &&
  isInt(x["ord"], 0, MAX_BLOCKS_PER_ARTICLE) &&
  isString(x["quote"]) &&
  x["quote"].length <= QUOTE_MAX_UTF16_UNITS &&
  optional(x["key"], (k): k is string => isString(k) && k.length > 0);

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

export const isHeal = (x: unknown): x is Heal => hasShape(x, ["obj"]) && isObjectId(x["obj"]);

// --- Service worker → game (extension doc, Section 8) ---

export const isPush = (x: unknown): x is Push => {
  if (!isObj(x) || x["v"] !== MESSAGES_VERSION) return false;
  if (x["t"] === "game.stop") {
    return hasShape(x, ["v", "t", "reason"]) && (x["reason"] === "dismiss" || x["reason"] === "moved" || x["reason"] === "update");
  }
  return x["t"] === "game.claimRequest" && hasShape(x, ["v", "t"]);
};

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
