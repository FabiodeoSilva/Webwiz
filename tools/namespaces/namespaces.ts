// tools/namespaces: every Wikipedia edition's local names for the Special (-1) and
// Media (-2) namespaces, as data for link travel (ADR-024, amendment 1).
//
//   pnpm namespaces
//
// - The editions come from English Wikipedia's interwiki map (its language links):
//   one request. Then one siteinfo request per edition, one at a time, paced.
// - Requests carry a descriptive User-Agent and Api-User-Agent, plus
//   WIKIMEDIA_CONTACT when set (never added by default).
// - A refused request (429, 5xx) stops the run without retrying, and nothing is
//   written: requests to Wikipedia stay rare (CLAUDE.md).
// - Writes packages/content/src/namespaces.json: per edition, the lowercased local
//   names and aliases of each namespace, spaces for underscores, without the
//   canonical "special" and "media", which work on every edition. Nothing is
//   fetched at run time; the game only reads this file.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../../packages/content/src/namespaces.json", import.meta.url));
const USER_AGENT = `WebWizard-namespaces/0.1 (build-time data for a browser game; read-only${process.env["WIKIMEDIA_CONTACT"] ? `; ${process.env["WIKIMEDIA_CONTACT"]}` : ""})`;
/** Pause between requests, ms. */
const PACE_MS = 1100;
/** An edition's host: "de.wikipedia.org". */
const HOST = /^https:\/\/([a-z][a-z0-9-]{0,19})\.wikipedia\.org\/wiki\/\$1$/;

type Names = { special: string[]; media: string[] };
type SiteInfo = {
  query: {
    namespaces: Record<string, { id: number; name: string; canonical?: string }>;
    namespacealiases: { id: number; alias: string }[];
  };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getJson = async (url: string): Promise<unknown> => {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}; stopping, nothing written`);
  return res.json();
};

const api = (lang: string, query: string) => `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&${query}`;

/** A namespace name as titles spell it, lowercased: "Spezial" → "spezial". */
const norm = (name: string) => name.replace(/_/g, " ").trim().toLowerCase();

export const namesOf = (info: SiteInfo): Names => {
  const pick = (id: number, canonical: string): string[] => {
    const ns = Object.values(info.query.namespaces).find((n) => n.id === id);
    const all = [ns?.name ?? "", ...info.query.namespacealiases.filter((a) => a.id === id).map((a) => a.alias)].map(norm);
    return [...new Set(all)].filter((n) => n !== "" && n !== canonical).sort();
  };
  return { special: pick(-1, "special"), media: pick(-2, "media") };
};

const editions = async (): Promise<string[]> => {
  const map = (await getJson(api("en", "meta=siteinfo&siprop=interwikimap"))) as { query: { interwikimap: { prefix: string; url: string; language?: string }[] } };
  const langs = new Set(["en"]);
  for (const iw of map.query.interwikimap) {
    const m = iw.language ? HOST.exec(iw.url) : null;
    if (m?.[1]) langs.add(m[1]);
  }
  return [...langs].sort();
};

const main = async () => {
  const langs = await editions();
  console.log(`${langs.length} editions`);
  const out: Record<string, Names> = {};
  for (const lang of langs) {
    await sleep(PACE_MS);
    out[lang] = namesOf((await getJson(api(lang, "meta=siteinfo&siprop=namespaces|namespacealiases"))) as SiteInfo);
  }
  const data = { source: "each edition's siteinfo, read by tools/namespaces", generated: new Date().toISOString().slice(0, 10), editions: out };
  writeFileSync(OUT, `${JSON.stringify(data, null, 1)}\n`);
  console.log(`wrote ${OUT}`);
};

await main();
