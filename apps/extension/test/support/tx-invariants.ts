// Invariants over the matter transaction record (#206), for any harness that passes an
// observer to createProps (the fuzzer included). Each returns the violations it found.
import type { TxRecord, TxSource } from "../../lib/props/transactions";

const clean = (s: TxSource) => s.owner === null && !s.masked && s.drawn === "none";

/**
 * 2a: a committed publication's sources are owned by exactly that transaction's objects
 * and drawn by the extension, and a page source is masked (never drawn twice); a
 * refused one leaves nothing owned, masked or drawn.
 */
export const sourceAgreement = (records: readonly TxRecord[]): string[] => {
  const out: string[] = [];
  records.forEach((r, i) => {
    if (r.tx !== "publish") return;
    for (const s of r.sources) {
      if (r.outcome === "refuse") {
        if (!clean(s)) out.push(`#${i} refused ${r.via} left ${s.key} owner=${s.owner} masked=${s.masked} drawn=${s.drawn}`);
        continue;
      }
      if (s.drawn === "none") out.push(`#${i} committed ${s.key} is not drawn`);
      if (s.span && s.owner === null) out.push(`#${i} committed ${s.key} has a span but no owner`);
      if (s.span && s.owner !== null && !r.objs.includes(s.owner)) out.push(`#${i} committed ${s.key} owned by ${s.owner}, not ${r.objs.join(",")}`);
      if (s.span && !s.masked) out.push(`#${i} committed ${s.key} left its page source showing`);
    }
  });
  return out;
};

/**
 * 5/7: every granted ownership is released at most once, never released unless granted,
 * and a late grant (its prop gone) is released and never published.
 */
export const grantLifecycle = (records: readonly TxRecord[], stillHeld: readonly string[] = []): string[] => {
  const out: string[] = [];
  const granted = new Map<string, number>();
  const late = new Set<string>();
  const released = new Map<string, number>();
  records.forEach((r, i) => {
    if (r.tx === "grant" && r.ownership !== null && r.outcome !== "refused") {
      const key = `${r.obj}@${r.ownership}`;
      if (granted.has(key)) out.push(`#${i} ${key} granted twice`);
      granted.set(key, i);
      if (r.outcome === "late") late.add(r.obj);
    }
    if (r.tx === "release") {
      const key = `${r.obj}@${r.ownership}`;
      if (!granted.has(key)) out.push(`#${i} ${key} released but never granted`);
      if (released.has(key)) out.push(`#${i} ${key} released twice`);
      released.set(key, i);
    }
    if (r.tx === "publish" && r.via === "grant" && r.objs.some((o) => late.has(o))) out.push(`#${i} a late grant was published`);
  });
  for (const [key, i] of granted) {
    const obj = key.slice(0, key.lastIndexOf("@"));
    if (!released.has(key) && !stillHeld.includes(obj)) out.push(`#${i} ${key} never released`);
  }
  return out;
};

/** 6: a restoration commits only with its spots clear of the wizard and other props, and leaves its sources clean. */
export const restoreDecision = (records: readonly TxRecord[]): string[] => {
  const out: string[] = [];
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  records.forEach((r, i) => {
    if (r.tx !== "restore") return;
    if (r.outcome === "commit") {
      for (const s of r.sources) if (!clean(s)) out.push(`#${i} restored ${s.key} still owner=${s.owner} masked=${s.masked} drawn=${s.drawn}`);
      // Only a heal waits for clear spots; epoch, cap, dropped and removal go home at once (L7, L8, finding 1).
      if (r.via === "heal" && r.occupancy.jay && r.occupancy.spots.some((s) => overlap(s, r.occupancy.jay!))) out.push(`#${i} healed over the wizard`);
    } else if (!r.occupancy.spots.some((s) => [r.occupancy.jay, ...r.occupancy.held, ...r.occupancy.resting].some((b) => b && overlap(s, b)))) {
      out.push(`#${i} waited with a clear spot`);
    }
  });
  return out;
};

/** 8: a publication never commits against a witness from an older layout epoch; a stale witness is refused. */
export const epochWitness = (records: readonly TxRecord[]): string[] => {
  const out: string[] = [];
  records.forEach((r, i) => {
    if (r.tx !== "publish") return;
    if (r.epoch.witness > r.epoch.commit) out.push(`#${i} witness from the future`);
    if (r.reason === "stale-witness" && r.outcome === "commit") out.push(`#${i} committed a stale witness`);
  });
  return out;
};

export const allInvariants = (records: readonly TxRecord[], stillHeld: readonly string[] = []): string[] => [
  ...sourceAgreement(records), ...grantLifecycle(records, stillHeld), ...restoreDecision(records), ...epochWitness(records),
];
