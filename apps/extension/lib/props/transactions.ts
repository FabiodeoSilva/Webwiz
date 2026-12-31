// The matter transaction record (P2 A1, #206): a pure projection of what each
// transaction actually did, emitted at its commit or refusal. Props report every
// grant, publication, release, restoration and layout epoch here; the host counts
// them (PropsStatus.transactions), and a Node harness may pass its own observer
// through the same option. Records carry data only: no DOM objects, no page text.
import type { ObjectId } from "@webwiz/protocol";
import type { PageBox } from "@webwiz/render";
import { matterKey, type Interval } from "../ledger";
import type { LiveWord } from "../pieces";
import type { Host, Prop } from "./host";
import type { HealReason } from "../pieces/reconcile";

/** One source a transaction touched, as the ledger, the masks and the views hold it now. */
export type TxSource = {
  key: string;
  span: Interval | null;
  /** The ledger's exclusive owner of the span (L1), or null. */
  owner: string | null;
  /** The page hides it under an open mask (ADR-023). */
  masked: boolean;
  /** How the extension draws it: its own view, the debris canvas, or not at all. */
  drawn: "view" | "body" | "baked" | "canvas" | "none";
};

export type TxRecord =
  /** The room answered a grab (ADR-011): `late` when the prop was already gone, so the grant is released unpublished. */
  | { tx: "grant"; obj: ObjectId; outcome: "granted" | "refused" | "late"; ownership: number | null; pending: ObjectId[] }
  /**
   * Matter published, or refused with everything rolled back: a granted grab (`grant`)
   * or a stroke's loose words (`fracture`). `epoch` is the layout epoch when the source
   * was witnessed and when the transaction ran; a stale witness is refused unmutated.
   */
  | {
      tx: "publish";
      via: "grant" | "fracture";
      outcome: "commit" | "refuse";
      reason?: "stale-witness" | "mask" | "ledger" | "capacity";
      objs: ObjectId[];
      epoch: { witness: number; commit: number };
      sources: TxSource[];
    }
  /** A grant given back to the room (save CAS: `stale` when its ownership moved on). */
  | { tx: "release"; obj: ObjectId; ownership: number; outcome: "ok" | "stale" | "failed" }
  /**
   * Matter going home (ADR-023, L8): `commit` closes masks and removes bodies in one
   * step; `wait` when something still occupies the spot. Occupancy is what decided it.
   */
  | {
      tx: "restore";
      via: RestoreCause;
      outcome: "commit" | "wait";
      objs: ObjectId[];
      occupancy: { jay: PageBox | null; held: PageBox[]; resting: PageBox[]; spots: PageBox[] };
      sources: TxSource[];
    }
  /** A real layout change (L7): the epoch now, and the loose pieces kept because they're held. */
  /** L7: a layout epoch. P3 A2: `shifted`, the kept pieces moved with their blocks; `reasons`, why the others were restored. */
  | { tx: "epoch"; epoch: number; kept: ObjectId[]; shifted?: ObjectId[]; reasons?: Partial<Record<HealReason, number>> };

/** Why matter went home: healed, a layout epoch, reclaimed at the cap, a dropped sheet, a source changed, or removed from the hands. */
export type RestoreCause = "heal" | "epoch" | "cap" | "dropped" | "invalidated" | "removed";

export type TxObserver = (record: TxRecord) => void;

export type TxCounts = { grants: number; late: number; commits: number; refusals: number; staleWitness: number; releases: number; restores: number; waits: number; epochs: number };

/** The host's own observer: counts for PropsStatus. */
export const countTransactions = (): { observe: TxObserver; counts: TxCounts } => {
  const counts: TxCounts = { grants: 0, late: 0, commits: 0, refusals: 0, staleWitness: 0, releases: 0, restores: 0, waits: 0, epochs: 0 };
  const observe: TxObserver = (r) => {
    if (r.tx === "grant") { if (r.outcome === "granted") counts.grants++; else if (r.outcome === "late") counts.late++; }
    else if (r.tx === "publish") {
      if (r.outcome === "commit") counts.commits++;
      else { counts.refusals++; if (r.reason === "stale-witness") counts.staleWitness++; }
    } else if (r.tx === "release") counts.releases++;
    else if (r.tx === "restore") { if (r.outcome === "commit") counts.restores++; else counts.waits++; }
    else counts.epochs++;
  };
  return { observe, counts };
};

/** The sources of these props as they stand now (after a commit, or after a rollback). */
export const sourcesOf = (host: Host, props: readonly Prop[], spans?: ReadonlyMap<Prop, Interval | undefined>): TxSource[] => {
  const masked = (hole: number | null) => hole !== null && host.holes.box(hole) !== null;
  const owner = (span: Interval | null | undefined) => (span ? host.ledger.ownerOf(span) : null);
  return props.flatMap((p): TxSource[] => {
    if (p.atoms?.length) {
      return p.atoms.map((a) => ({
        key: a.word.key,
        span: a.word.interval,
        owner: owner(a.word.interval),
        masked: masked(a.hole),
        drawn: a.view !== null ? "view" : p.bodyView ? "body" : p.body !== null && [...host.baked.values()].some((b) => b.bodies.has(p.body!)) ? "baked" : p.body !== null && host.debris !== null && host.debrisCanvas ? "canvas" : "none",
      }));
    }
    const span = spans?.get(p) ?? host.targetSpan(p.target, p.outside) ?? null;
    return [{ key: matterKey(p.obj, span), span, owner: owner(span), masked: masked(p.hole), drawn: p.view !== null ? "view" : "none" }];
  });
};

/** Who occupies the page now: the wizard, props in hand, and props at rest. */
export const occupancyOf = (host: Host, spots: readonly PageBox[]) => {
  const w = host.wizardAt;
  const held: PageBox[] = [], resting: PageBox[] = [];
  for (const p of host.props.values()) {
    if (p.body === null) continue;
    if (p.phase === "carried" || p.phase === "throwing") held.push(host.boxOf(p));
    else if (p.phase === "resting") resting.push(host.boxOf(p));
  }
  return { jay: w ? { x: w.x, y: w.y, w: w.w, h: w.h } : null, held, resting, spots: [...spots] };
};

/** Requests still waiting on the room: they reserve capacity (host.capacity). */
export const pendingOf = (host: Host): ObjectId[] =>
  [...host.props.values()].filter((p) => p.phase === "reaching").map((p) => p.obj).sort();

/** Words of a refused publication, as they stand after the rollback (no props hold them). */
export const wordSources = (host: Host, words: readonly LiveWord[]): TxSource[] =>
  words.map((w) => ({ key: w.key, span: w.interval, owner: host.ledger.ownerOf(w.interval), masked: false, drawn: "none" as const }));
