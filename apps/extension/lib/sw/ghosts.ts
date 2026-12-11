// Ghost runs in the service worker (spike S12; ADR-021, decision 8; Section 7.1).
//
// `ghostRuns` in local storage: the last 3 runs of each page, newest first, for
// the 10 pages recorded most recently. Page IDs are fine here: nothing is sent,
// and sharing runs is Season 1, opt-in. The record changes only through its write
// queue, which lives in this instance (CLAUDE.md rule 6). A run arrives already
// checked by the router (GhostRunSchema: shape, 64 KB, frames, block IDs).
// Runs of an older format version are dropped as the record is read, not migrated
// (M2 G1: version 2 anchors positions outside the article to their element).
import { GHOST_PAGES_KEPT, GHOST_RUNS_PER_PAGE, GHOST_VERSION, type GhostRun, type PageRef } from "@webwiz/protocol";
import { GhostRunsRecordSchema } from "@webwiz/protocol/schemas";
import type { SessionArea } from "./active-game";
import { createRecordQueue, type RecordCodec } from "./record-queue";

export const GHOST_RUNS_KEY = "ghostRuns";

type GhostPage = { lang: string; pageId: number; runs: GhostRun[] };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

/** The stored record without runs of another format version, and without pages left with none; anything else as it was. */
const currentRunsOnly = (raw: unknown): unknown => {
  if (!isObj(raw) || !Array.isArray(raw["pages"])) return raw;
  const pages = raw["pages"].map((p: unknown) => (isObj(p) && Array.isArray(p["runs"]) ? { ...p, runs: p["runs"].filter((r: unknown) => !isObj(r) || r["v"] === GHOST_VERSION) } : p));
  return { ...raw, pages: pages.filter((p) => !isObj(p) || !Array.isArray(p["runs"]) || p["runs"].length > 0) };
};

const codec: RecordCodec<GhostPage[]> = {
  key: GHOST_RUNS_KEY,
  decode: (raw) => {
    const parsed = GhostRunsRecordSchema.safeParse(currentRunsOnly(raw));
    return parsed.success ? { rev: parsed.data.rev, value: parsed.data.pages } : null;
  },
  encode: ({ rev, value }) => ({ rev, pages: value }),
  empty: [],
};

/** Same page: language and page ID. A new revision is the same page (the replay resolves anchors through ADR-001). */
const samePage = (p: { lang: string; pageId: number }, page: PageRef) => p.lang === page.lang && p.pageId === page.pageId;

export const createGhosts = (local: SessionArea) => {
  const store = createRecordQueue(local, codec);
  return {
    /** Keeps `run` first among its page's runs, and its page first among the pages; drops what falls off. */
    async save(run: GhostRun): Promise<boolean> {
      const res = await store.write((pages) => {
        const mine = pages.find((p) => samePage(p, run.page));
        const page: GhostPage = { lang: run.page.lang, pageId: run.page.pageId, runs: [run, ...(mine?.runs ?? [])].slice(0, GHOST_RUNS_PER_PAGE) };
        return [page, ...pages.filter((p) => p !== mine)].slice(0, GHOST_PAGES_KEPT);
      });
      return res.ok;
    },
    /** This page's runs, newest first. */
    async list(page: PageRef): Promise<GhostRun[]> {
      return (await store.current()).value.find((p) => samePage(p, page))?.runs ?? [];
    },
  };
};
