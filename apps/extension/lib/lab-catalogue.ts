// The lab's Settings sheet (owner, 2026-12-27: "settings for literally everything", Jay's height one
// setting among Jay's properties, not on its own): every value by subject, in groups. The game's
// movement values come straight from its tuning (their ranges are the S1 tuning panel's); the lab's
// own settings (the cue's look, hitboxes, quiet, Jay's height as the scale) sit beside them.
import { CAMERA_TUNING, CUE_STYLES, type CameraTuning } from "@webwiz/render";
import { DEFAULT_TUNING, TUNING_RANGES, type TuningField } from "@webwiz/content";
import { JAY_HEIGHT_M, type SettingDef } from "./lab-settings";

/** How a value is shown: px/s as m/s, px as m, and so on (Jay's height sets px per metre). */
export type Unit = "speed" | "accel" | "length" | "metre" | "time" | "ratio" | "count" | "angle" | "share" | "rate" | "choice";
export type Entry = { id: string; unit: Unit; field?: TuningField; cam?: keyof CameraTuning; options?: readonly string[] };
export type Group = { id: string; entries: readonly Entry[] };
export type Tab = { id: string; groups: readonly Group[] };

const tune = (field: TuningField, unit: Unit): Entry => ({ id: field, field, unit });
/** The camera's values (owner, 2026-12-27: "the camera on the setting sheet"), with their ranges. */
const cam = (key: keyof CameraTuning, unit: Unit): Entry => ({ id: `cam_${key}`, cam: key, unit });
export const CAMERA_RANGES: Record<keyof CameraTuning, { min: number; max: number; step: number }> = {
  followAt: { min: 0.2, max: 0.7, step: 0.01 },
  springOmega: { min: 2, max: 20, step: 0.5 },
  lookAheadS: { min: 0, max: 0.8, step: 0.01 },
  lookAheadMax: { min: 0, max: 0.45, step: 0.01 },
  margin: { min: 0, max: 0.4, step: 0.01 },
};

export const SHEET: readonly Tab[] = [
  { id: "jay", groups: [
    { id: "body", entries: [{ id: "height", unit: "metre" }, tune("crouchHeight", "length")] },
    { id: "moving", entries: [tune("walkSpeed", "speed"), tune("runSpeed", "speed"), tune("runRampTime", "time"), tune("sprintSpeed", "speed"), tune("crouchSpeed", "speed"),
      tune("groundAccel", "accel"), tune("airAccel", "accel"), tune("groundFriction", "accel"), tune("slideFriction", "accel")] },
    { id: "jumping", entries: [tune("jumpSpeed", "speed"), tune("jumpCut", "ratio"), tune("airJumps", "count"), tune("coyoteTime", "time"), tune("jumpBuffer", "time")] },
    { id: "falling", entries: [tune("fallGravityMultiplier", "ratio"), tune("maxFallSpeed", "speed"), tune("fallThroughSpeed", "speed")] },
    { id: "walls", entries: [tune("wallSlideSpeed", "speed"), tune("wallJumpSpeed", "speed"), tune("wallJumpAngle", "angle"), tune("wallJumpLock", "time"), tune("ledgeReach", "length"), tune("ledgeLetGoLock", "time")] },
    { id: "health", entries: [tune("hearts", "count"), tune("hurtInvulnerable", "time"), tune("knockbackSpeed", "speed")] },
  ] },
  { id: "world", groups: [
    { id: "gravity", entries: [tune("gravity", "accel")] },
    { id: "pages", entries: [{ id: "density", unit: "choice", options: ["A", "B", "C"] }, tune("holeFeetFraction", "ratio"), tune("healAfter", "time")] },
    // Bugs and spiders (M3): off in the lab unless switched on (owner, 2026-12-27).
    { id: "foes", entries: [{ id: "bugs", unit: "choice", options: ["off", "on"] }] },
    // What fell behind the page (the Back plane) is seen only through holes; "whole" shows all of it.
    { id: "planes", entries: [{ id: "seeBehind", unit: "choice", options: ["holes", "whole"] }] },
  ] },
  { id: "look", groups: [
    { id: "cue", entries: [{ id: "cue", unit: "choice", options: CUE_STYLES }] },
    { id: "instruments", entries: [{ id: "boxes", unit: "choice", options: ["on", "off"] }, { id: "trails", unit: "choice", options: ["on", "off"] }, { id: "tag", unit: "choice", options: ["off", "on"] }] },
    { id: "camera", entries: [cam("followAt", "share"), cam("springOmega", "rate"), cam("lookAheadS", "time"), cam("lookAheadMax", "share"), cam("margin", "share")] },
  ] },
  { id: "lab", groups: [
    { id: "quiet", entries: [{ id: "quiet", unit: "choice", options: ["on", "off"] }] },
  ] },
];

export const ENTRIES: readonly Entry[] = SHEET.flatMap((t) => t.groups.flatMap((g) => g.entries));

/** The settings behind the sheet: each with its options or range and the value that ships. */
export const settingDefs = (): SettingDef[] => ENTRIES.map((e): SettingDef => {
  if (e.field) return { id: e.id, range: TUNING_RANGES[e.field], shipped: String(DEFAULT_TUNING[e.field]) };
  if (e.cam) return { id: e.id, range: CAMERA_RANGES[e.cam], shipped: String(CAMERA_TUNING[e.cam]) };
  if (e.id === "height") return { id: e.id, range: { min: 1.5, max: 2.1, step: 0.01 }, shipped: JAY_HEIGHT_M.toFixed(2) };
  if (e.id === "density") return { id: e.id, options: e.options!, shipped: DEFAULT_TUNING.density };
  return { id: e.id, options: e.options!, shipped: e.options![0]! };
});

/** A value as the sheet shows it, with its unit: m/s, m/s², m, s, ×, °. */
export const shown = (e: Entry, v: string, pxPerMetre: number, unitM: string): string => {
  const n = Number(v);
  switch (e.unit) {
    case "speed": return `${(n / pxPerMetre).toFixed(2)} ${unitM}/s`;
    case "accel": return `${(n / pxPerMetre).toFixed(1)} ${unitM}/s²`;
    case "length": return `${(n / pxPerMetre).toFixed(2)} ${unitM}`;
    case "metre": return `${n.toFixed(2)} ${unitM}`;
    case "time": return `${n.toFixed(2)} s`;
    case "ratio": return `${n.toFixed(2)}`;
    case "angle": return `${Math.round(n)}°`;
    case "share": return `${Math.round(n * 100)}%`;
    case "rate": return `${n.toFixed(1)}/s`;
    case "count": return String(Math.round(n));
    case "choice": return v;
  }
};
