// tools/fixture-capture: saves Wikipedia pages as test fixtures
// (CLAUDE.md "Testing notes"; extension doc, Sections 11 and 12).
//
//   pnpm capture Toaster Kettle Photosynthesis              (both engines)
//   pnpm capture --engine parsoid Toaster                    (one engine)
//   pnpm capture --content-only Water Benzene                (spike S5's page pairs)
//   pnpm capture --engine legacy --skin vector Photosynthesis (another skin, for S11)
//   pnpm capture --revisions Water Benzene                    (S11's revision pairs)
//   pnpm capture --special "Special:Search?search=kettle" Special:UserLogin  (special pages, ADR-024 amendment 1)
//
// - Each page is captured from its normal page view with the engine named
//   explicitly (owner decision D4, ratified with week 3 ruling 4): `?useparsoid=0`
//   for the legacy parser, `?useparsoid=1` for Parsoid. Fetches are spaced out:
//   requests to Wikipedia stay rare (CLAUDE.md).
// - Page views are fetched anonymously: Wikipedia refuses OAuth on anything but
//   the API ("OAuth can only be used with the API"). Requests carry a descriptive
//   User-Agent, plus WIKIMEDIA_CONTACT when set (never added by default, so no
//   personal details leave without the owner choosing to).
// - MediaWiki's inline config script is kept (the game's page identity comes from
//   it) and every other script is dropped, so the DOM can't change by itself.
// - Stylesheets are saved, so tests serve the page with Wikipedia's real CSS.
// - `--content-only` saves just the article content (`#mw-content-text`), for spike
//   S5's page pairs (ADR-018): normalization reads nothing else, and the pairs stay
//   small. They're listed apart (`pairs` in the manifest), never served as pages.
// - `--skin vector|minerva|all` captures another skin of the article, for spike
//   S11's layout test (ADR-020): legacy Vector (`?useskin=vector`) or the mobile
//   site (`?useformat=mobile`: the mobile skin, with MobileFrontend's rewrites). Listed apart (`skins` in
//   the manifest); `pages` keeps the default skin, Vector 2022. Every skin of an
//   article must show the revision its Vector 2022 page shows, captured in the same
//   run or already saved.
// - `--revisions` saves, for an article already captured in the legacy engine (full
//   page or content only), the article content of the revision before it, for S11's
//   revision test (ADR-020): a page view of `?oldid=<rev>&direction=prev`, anonymous
//   like every other capture. If that revision's text is the same (a change to
//   templates or markup only), it steps back again, up to 3 revisions. Listed apart
//   (`revisions` in the manifest), each with the newer revision it pairs with.
// - Nothing of an article is saved (pages, stylesheets, manifest) until all its
//   engines and skins show one revision; an edit between the fetches means reading
//   them all again, once. The manifest is saved after each article.
// - Everything is gzip-compressed under packages/test-fixtures, with a manifest
//   and ATTRIBUTION.md (Wikipedia text is CC BY-SA 4.0). Images are never saved.
// - `--special` saves a special page (namespace -1; English, legacy Vector 2022) as
//   it shows to an anonymous reader, for ADR-024's amendment 1. A special page has
//   no page ID or revision (both 0): listed apart (`specials` in the manifest), and
//   attributed by its address and capture date.
// Fixtures are never edited by hand: recapture instead.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { parse, serialize, serializeOuter } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";

type Node = DefaultTreeAdapterMap["childNode"] | DefaultTreeAdapterMap["document"] | DefaultTreeAdapterMap["parentNode"];
type Element = DefaultTreeAdapterMap["element"];

export const FIXTURES_DIR = fileURLToPath(new URL("../../packages/test-fixtures/", import.meta.url));
const ORIGIN = "https://en.wikipedia.org";
/** An edition's origin: "https://de.wikipedia.org". */
const originOf = (lang: string) => `https://${lang}.wikipedia.org`;
/** An edition code as Wikipedia's hosts spell it. */
const LANG = /^[a-z][a-z0-9-]{1,11}$/;
/** Pause between page captures: requests to Wikipedia stay rare (CLAUDE.md). */
const FETCH_GAP_MS = 2_000;
const USER_AGENT = `WebWizard-fixture-capture/0.1 (test fixtures for a browser game; read-only${process.env["WIKIMEDIA_CONTACT"] ? `; ${process.env["WIKIMEDIA_CONTACT"]}` : ""})`;

export type PageEntry = {
  lang: string;
  title: string;
  pageName: string;
  pageId: number;
  rev: number;
  engine: Engine;
  /** Absent for the default skin, Vector 2022. */
  skin?: Exclude<Skin, "vector-2022">;
  url: string;
  file: string;
  stylesheets: string[];
  capturedAt: string;
};
export type Engine = "legacy" | "parsoid";
export type Skin = "vector-2022" | "vector" | "minerva";
/** A content-only capture for S5: the article content of one engine's rendering. */
export type PairEntry = Omit<PageEntry, "stylesheets">;
/** The revision before a captured one, content only, for S11's revision test: `newRev` is the captured revision it pairs with. */
export type RevisionEntry = PairEntry & { newRev: number };
/**
 * `others`: pages outside Season 0's English article set, for ADR-024's decision 7:
 * other editions and other namespaces (talk, category), legacy engine, Vector 2022.
 * Not in the normalization goldens, S11 or the start-up limits (their anchors resolve
 * at most medium until an edition has goldens).
 */
export type Manifest = { pages: PageEntry[]; pairs?: PairEntry[]; skins?: PageEntry[]; revisions?: RevisionEntry[]; others?: PageEntry[]; specials?: PageEntry[]; resources: Record<string, string> };

/** The page view of an article in one engine and skin, the way a reader asks for it. */
export const pageUrl = (title: string, engine: Engine, skin: Skin = "vector-2022", lang = "en"): string => {
  const origin = originOf(lang);
  const path = `/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  const parsoid = `useparsoid=${engine === "parsoid" ? 1 : 0}`;
  // The mobile site: Wikipedia retired the en.m. host (it redirects here); the main
  // host serves the mobile skin, with MobileFrontend's rewrites, on ?useformat=mobile.
  if (skin === "minerva") return `${origin}${path}?useformat=mobile&${parsoid}`;
  if (skin === "vector") return `${origin}${path}?useskin=vector&${parsoid}`;
  return `${origin}${path}?${parsoid}`;
};

const isElement = (n: Node): n is Element => "tagName" in n;
const children = (n: Node): Node[] => ("childNodes" in n ? (n.childNodes as Node[]) : []);
const attr = (el: Element, name: string) => el.attrs.find((a) => a.name === name)?.value;
const textOf = (el: Element) => children(el).map((c) => ("value" in c ? String((c as { value: string }).value) : "")).join("");

const walk = (n: Node, visit: (el: Element, parent: Node) => void): void => {
  for (const c of [...children(n)]) {
    if (isElement(c)) visit(c, n);
    walk(c, visit);
  }
};

const remove = (el: Element, parent: Node) => {
  const list = children(parent);
  list.splice(list.indexOf(el), 1);
};

const fetchText = async (url: string): Promise<string> => {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

const configField = (config: string, name: string): string | null =>
  new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|\\d+)`).exec(config)?.[1] ?? null;

/** Keeps MediaWiki's inline config script, drops every other script; returns the config text. */
export const stripScripts = (doc: Node): string | null => {
  let config: string | null = null;
  walk(doc, (el, parent) => {
    if (el.tagName !== "script") return;
    const text = textOf(el);
    if (!attr(el, "src") && config === null && text.includes('"wgArticleId"')) {
      config = text;
      return;
    }
    remove(el, parent);
  });
  return config;
};

const loadManifest = (): Manifest => {
  const path = join(FIXTURES_DIR, "manifest.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Manifest) : { pages: [], resources: {} };
};

const writeGz = (relative: string, text: string) => {
  const path = join(FIXTURES_DIR, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, gzipSync(text, { level: 9, mtime: 0 } as never));
};

export const attribution = (m: Manifest): string =>
  [
    "# Fixture attribution",
    "",
    "The pages in `pages/` are copies of Wikipedia articles, saved by `tools/fixture-capture` as test fixtures.",
    "Their text is by Wikipedia's contributors and licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/);",
    "the history of each revision lists its authors. Scripts were removed; images were not saved. The pages in `pairs/` keep only the article content; those in `skins/` are other skins of the same revisions (legacy Vector, and the mobile site); those in `revisions/` are the article content of an earlier revision; those in `others/` are pages of other editions and namespaces; those in `specials/` are special pages (listings and forms with no revision of their own), as they showed on the date given. Wikipedia is a trademark of the Wikimedia Foundation.",
    "",
    "| Page | Revision | Engines | Captured |",
    "| --- | --- | --- | --- |",
    // One row per article and revision; both engines' captures share it.
    ...[
      ...[...m.pages, ...(m.pairs ?? []), ...(m.skins ?? []), ...(m.revisions ?? []), ...(m.others ?? [])]
        .reduce((rows, p) => {
          const key = `${p.lang}\u0000${p.pageName}\u0000${p.rev}`;
          rows.set(key, [...(rows.get(key) ?? []), p]);
          return rows;
        }, new Map<string, PairEntry[]>())
        .values(),
    ]
      .map((group) => ({ p: group[0] as PairEntry, engines: [...new Set(group.map((g) => g.engine))].sort().join(", ") }))
      .sort((a, b) => a.p.pageName.localeCompare(b.p.pageName))
      .map(
        ({ p, engines }) =>
          `| [${p.title}](${originOf(p.lang)}/wiki/${encodeURIComponent(p.pageName)}) | [${p.rev}](${originOf(p.lang)}/w/index.php?oldid=${p.rev}) (page ${p.pageId}) | ${engines} | ${p.capturedAt.slice(0, 10)} |`,
      ),
    ...(m.specials ?? []).map((p) => `| [${p.title}](${originOf(p.lang)}/wiki/${encodeURIComponent(p.pageName)}) | special page, no revision | ${p.engine} | ${p.capturedAt.slice(0, 10)} |`),
    "",
  ].join("\n");

/**
 * A capture read but not saved yet: `commit` writes its file and its manifest entry.
 * Nothing of a title is saved until all its engines and skins show one revision, so
 * an edit between the fetches never leaves the files and the manifest disagreeing.
 */
export type Staged<E> = { entry: E; commit: () => void };

export const capture = async (title: string, manifest: Manifest, engine: Engine = "legacy", skin: Skin = "vector-2022", lang = "en", other = false): Promise<Staged<PageEntry>> => {
  const url = pageUrl(title, engine, skin, lang);
  const doc = parse(await fetchText(url));
  const config = stripScripts(doc);
  if (!config) throw new Error(`${title}: no inline MediaWiki config script (is this an article page?)`);
  const pageId = Number(configField(config, "wgArticleId"));
  const rev = Number(configField(config, "wgCurRevisionId"));
  const pageName = JSON.parse(configField(config, "wgPageName") ?? '""') as string;
  const displayTitle = JSON.parse(configField(config, "wgTitle") ?? '""') as string;
  if (!pageId || !rev || !pageName) throw new Error(`${title}: incomplete config (page ${pageId}, revision ${rev})`);

  const stylesheets: string[] = [];
  walk(doc, (el) => {
    if (el.tagName === "link" && attr(el, "rel") === "stylesheet" && attr(el, "href")) stylesheets.push(new URL(attr(el, "href")!, url).href);
  });
  const resources: { css: string; file: string; text: string }[] = [];
  for (const css of stylesheets) {
    if (manifest.resources[css]) continue;
    resources.push({ css, file: `resources/${createHash("sha1").update(css).digest("hex").slice(0, 16)}.css.gz`, text: await fetchText(css) });
  }
  const saveResources = () => {
    for (const r of resources) {
      writeGz(r.file, r.text);
      manifest.resources[r.css] = r.file;
    }
  };

  // Page names that need sanitizing get a short hash, so two names can't share a file ("C++" and "C__").
  const safeName = pageName.replace(/[^A-Za-z0-9_().-]/g, "_");
  const fileName = safeName === pageName ? safeName : `${safeName}-${createHash("sha1").update(pageName).digest("hex").slice(0, 8)}`;
  const html = serialize(doc);
  if (other) {
    // Another edition or namespace (ADR-024, decision 7): a list of its own.
    const file = `others/${lang}/${fileName}.html.gz`;
    const entry: PageEntry = { lang, title: displayTitle, pageName, pageId, rev, engine, url, file, stylesheets, capturedAt: new Date().toISOString() };
    return {
      entry,
      commit: () => {
        saveResources();
        writeGz(file, html);
        manifest.others = [...(manifest.others ?? []).filter((p) => !(p.lang === lang && p.pageName === pageName)), entry];
      },
    };
  }
  if (lang !== "en") throw new Error(`${title}: pages of other editions are captured with --other`);
  if (skin !== "vector-2022") {
    // Another skin: main checks it's at its Vector 2022 page's revision before saving.
    const file = `skins/en/${fileName}.${skin}${engine === "parsoid" ? ".parsoid" : ""}.html.gz`;
    const entry: PageEntry = { lang: "en", title: displayTitle, pageName, pageId, rev, engine, skin, url, file, stylesheets, capturedAt: new Date().toISOString() };
    return {
      entry,
      commit: () => {
        saveResources();
        writeGz(file, html);
        manifest.skins = [...(manifest.skins ?? []).filter((p) => !(p.pageName === pageName && p.engine === engine && p.skin === skin)), entry];
      },
    };
  }
  const file = `pages/en/${fileName}${engine === "parsoid" ? ".parsoid" : ""}.html.gz`;
  const entry: PageEntry = {
    lang: "en",
    title: displayTitle,
    pageName,
    pageId,
    rev,
    engine,
    url,
    file,
    stylesheets,
    capturedAt: new Date().toISOString(),
  };
  return {
    entry,
    commit: () => {
      saveResources();
      writeGz(file, html);
      manifest.pages = [...manifest.pages.filter((p) => !(p.pageName === pageName && p.engine === entry.engine)), entry];
      // A full page replaces a content-only capture of the same article and engine.
      for (const stale of (manifest.pairs ?? []).filter((p) => p.pageName === pageName && p.engine === engine)) rmSync(join(FIXTURES_DIR, stale.file), { force: true });
      manifest.pairs = (manifest.pairs ?? []).filter((p) => !(p.pageName === pageName && p.engine === engine));
    },
  };
};

const findById = (n: Node, id: string): Element | null => {
  if (isElement(n) && attr(n, "id") === id) return n;
  for (const c of children(n)) {
    const found = findById(c, id);
    if (found) return found;
  }
  return null;
};

/** A special page (ADR-024, amendment 1): page ID and revision 0, its canonical name in the config. */
export const captureSpecial = async (title: string, manifest: Manifest): Promise<Staged<PageEntry>> => {
  // "Special:Search?search=kettle": a query a reader would send (a search's results), kept in the URL.
  const [name = "", query] = title.split("?", 2);
  const url = `${pageUrl(name, "legacy")}${query ? `&${new URLSearchParams(query).toString()}` : ""}`;
  const doc = parse(await fetchText(url));
  const config = stripScripts(doc);
  if (!config) throw new Error(`${title}: no inline MediaWiki config script`);
  // configField reads unsigned numbers only; the special namespace is -1.
  const namespace = Number(/"wgNamespaceNumber"\s*:\s*(-?\d+)/.exec(config)?.[1] ?? NaN);
  const pageId = Number(configField(config, "wgArticleId"));
  const pageName = JSON.parse(configField(config, "wgPageName") ?? '""') as string;
  const displayTitle = JSON.parse(configField(config, "wgTitle") ?? '""') as string;
  const special = JSON.parse(configField(config, "wgCanonicalSpecialPageName") ?? '""') as string;
  if (namespace !== -1 || pageId !== 0 || !pageName || !special) throw new Error(`${title}: not a special page (namespace ${namespace}, page ${pageId}, name "${special}")`);
  const stylesheets: string[] = [];
  walk(doc, (el) => {
    if (el.tagName === "link" && attr(el, "rel") === "stylesheet" && attr(el, "href")) stylesheets.push(new URL(attr(el, "href")!, url).href);
  });
  const resources: { css: string; file: string; text: string }[] = [];
  for (const css of stylesheets) {
    if (manifest.resources[css]) continue;
    resources.push({ css, file: `resources/${createHash("sha1").update(css).digest("hex").slice(0, 16)}.css.gz`, text: await fetchText(css) });
  }
  const file = `specials/en/${pageName.replace(/[^A-Za-z0-9_().-]/g, "_")}.html.gz`;
  const html = serialize(doc);
  const entry: PageEntry = { lang: "en", title: displayTitle, pageName, pageId: 0, rev: 0, engine: "legacy", url, file, stylesheets, capturedAt: new Date().toISOString() };
  return {
    entry,
    commit: () => {
      for (const r of resources) {
        writeGz(r.file, r.text);
        manifest.resources[r.css] = r.file;
      }
      writeGz(file, html);
      manifest.specials = [...(manifest.specials ?? []).filter((p) => p.pageName !== pageName), entry];
    },
  };
};

/** The article content only (`#mw-content-text`, scripts dropped), for S5's page pairs. */
export const captureContent = async (title: string, manifest: Manifest, engine: Engine): Promise<Staged<PairEntry>> => {
  const url = pageUrl(title, engine);
  const doc = parse(await fetchText(url));
  const config = stripScripts(doc);
  if (!config) throw new Error(`${title}: no inline MediaWiki config script (is this an article page?)`);
  const pageId = Number(configField(config, "wgArticleId"));
  const rev = Number(configField(config, "wgCurRevisionId"));
  const pageName = JSON.parse(configField(config, "wgPageName") ?? '""') as string;
  const displayTitle = JSON.parse(configField(config, "wgTitle") ?? '""') as string;
  const namespace = Number(configField(config, "wgNamespaceNumber"));
  if (!pageId || !rev || !pageName || namespace !== 0) throw new Error(`${title}: not a main-namespace article (page ${pageId}, revision ${rev}, namespace ${namespace})`);
  // A full page already holds the content; two copies could drift to different revisions.
  if (manifest.pages.some((p) => p.pageName === pageName && p.engine === engine)) throw new Error(`${title}: already a full page in ${engine}; recapture it with pnpm capture --engine ${engine}`);
  const content = findById(doc, "mw-content-text");
  if (!content) throw new Error(`${title}: no #mw-content-text`);
  // The content alone, in a document of its own: the same elements, attributes and text.
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${displayTitle.replace(/[<&]/g, "")}</title></head><body>${serializeOuter(content)}</body></html>`;
  const safeName = pageName.replace(/[^A-Za-z0-9_().-]/g, "_");
  const fileName = safeName === pageName ? safeName : `${safeName}-${createHash("sha1").update(pageName).digest("hex").slice(0, 8)}`;
  const file = `pairs/en/${fileName}${engine === "parsoid" ? ".parsoid" : ""}.html.gz`;
  const entry: PairEntry = { lang: "en", title: displayTitle, pageName, pageId, rev, engine, url, file, capturedAt: new Date().toISOString() };
  return {
    entry,
    commit: () => {
      writeGz(file, html);
      manifest.pairs = [...(manifest.pairs ?? []).filter((p) => !(p.pageName === pageName && p.engine === engine)), entry];
    },
  };
};

/** The article content of an HTML page, and its plain text with whitespace dropped (to tell whether two revisions' text differs). */
const contentOf = (doc: Node): { content: Element; text: string } | null => {
  const content = findById(doc, "mw-content-text");
  if (!content) return null;
  const parts: string[] = [];
  const collect = (n: Node) => {
    if ("value" in n && !isElement(n)) parts.push(String((n as { value: string }).value));
    for (const c of children(n)) collect(c);
  };
  collect(content);
  return { content, text: parts.join("").replace(/\s+/g, "") };
};

/**
 * The revision before an article's captured legacy revision, content only, for S11's
 * revision test. Steps back past revisions whose text is unchanged, up to `MAX_BACK`.
 */
const MAX_BACK = 3;
export const captureRevision = async (title: string, manifest: Manifest, pause: () => Promise<unknown>): Promise<Staged<RevisionEntry>> => {
  const base = [...manifest.pages, ...(manifest.pairs ?? [])].find((p) => (p.pageName === title || p.title === title) && p.engine === "legacy");
  if (!base) throw new Error(`${title}: no legacy capture to pair with; capture it first (pnpm capture --content-only --engine both ${title})`);
  const baseText = contentOf(parse(gunzipSync(readFileSync(join(FIXTURES_DIR, base.file))).toString("utf8")));
  if (!baseText) throw new Error(`${title}: the saved capture has no #mw-content-text`);
  let from = base.rev;
  for (let back = 1; back <= MAX_BACK; back++) {
    const url = `${ORIGIN}/w/index.php?title=${encodeURIComponent(base.pageName)}&oldid=${from}&direction=prev&useparsoid=0`;
    const doc = parse(await fetchText(url));
    await pause();
    const config = stripScripts(doc);
    if (!config) throw new Error(`${title}: no inline MediaWiki config script at ${url}`);
    const rev = Number(configField(config, "wgRevisionId"));
    const pageId = Number(configField(config, "wgArticleId"));
    if (!rev || rev >= from || pageId !== base.pageId) throw new Error(`${title}: ${url} showed revision ${rev} of page ${pageId}, not one before ${from} of page ${base.pageId}`);
    const old = contentOf(doc);
    if (!old) throw new Error(`${title}: revision ${rev} has no #mw-content-text`);
    if (old.text === baseText.text) {
      console.log(`${title}: revision ${rev} has the same text as ${base.rev}, stepping back`);
      from = rev;
      continue;
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${base.title.replace(/[<&]/g, "")}</title></head><body>${serializeOuter(old.content)}</body></html>`;
    const file = `revisions/en/${base.file.split("/").pop()!.replace(/(\.parsoid)?\.html\.gz$/, "")}.${rev}.html.gz`;
    const entry: RevisionEntry = { lang: "en", title: base.title, pageName: base.pageName, pageId, rev, newRev: base.rev, engine: "legacy", url, file, capturedAt: new Date().toISOString() };
    return {
      entry,
      commit: () => {
        for (const stale of (manifest.revisions ?? []).filter((r) => r.pageName === base.pageName)) rmSync(join(FIXTURES_DIR, stale.file), { force: true });
        writeGz(file, html);
        manifest.revisions = [...(manifest.revisions ?? []).filter((r) => r.pageName !== base.pageName), entry];
      },
    };
  }
  throw new Error(`${title}: the ${MAX_BACK} revisions before ${base.rev} have its text; nothing saved`);
};

const main = async () => {
  const args = process.argv.slice(2);
  const at = args.indexOf("--engine");
  const choice = at >= 0 ? args.splice(at, 2)[1] : "both";
  const skinAt = args.indexOf("--skin");
  const skinChoice = skinAt >= 0 ? args.splice(skinAt, 2)[1] : "vector-2022";
  const contentOnly = args.includes("--content-only");
  if (contentOnly) args.splice(args.indexOf("--content-only"), 1);
  const revisions = args.includes("--revisions");
  if (revisions) args.splice(args.indexOf("--revisions"), 1);
  const other = args.includes("--other");
  if (other) args.splice(args.indexOf("--other"), 1);
  const specials = args.includes("--special");
  if (specials) args.splice(args.indexOf("--special"), 1);
  const langAt = args.indexOf("--lang");
  const lang = langAt >= 0 ? args.splice(langAt, 2)[1] ?? "" : "en";
  const engines: Engine[] = choice === "both" ? ["legacy", "parsoid"] : choice === "legacy" || choice === "parsoid" ? [choice] : [];
  const skins: Skin[] =
    skinChoice === "all" ? ["vector-2022", "vector", "minerva"] : skinChoice === "vector-2022" || skinChoice === "vector" || skinChoice === "minerva" ? [skinChoice] : [];
  // `--revisions` pairs with the saved legacy capture: an engine, a skin or `--content-only` beside it would be ignored.
  const revisionsAlone = !revisions || (at < 0 && skinAt < 0 && !contentOnly);
  // `--other` (another edition or namespace) is legacy Vector 2022 only, full pages.
  const otherAlone = !other || (choice === "legacy" && skinChoice === "vector-2022" && !contentOnly && !revisions);
  if (args.length === 0 || engines.length === 0 || skins.length === 0 || (contentOnly && skinChoice !== "vector-2022") || !revisionsAlone || !otherAlone || !LANG.test(lang) || (lang !== "en" && !other)) {
    throw new Error("Usage: pnpm capture [--content-only] [--engine legacy|parsoid|both] [--skin vector-2022|vector|minerva|all] <Title> [<Title>...], or pnpm capture --revisions <Title> [<Title>...], or pnpm capture --other --engine legacy [--lang <edition>] <Title> [<Title>...]");
  }
  const manifest = loadManifest();
  const pause = () => new Promise((r) => setTimeout(r, FETCH_GAP_MS));
  const save = () => {
    manifest.revisions?.sort((a, b) => a.pageName.localeCompare(b.pageName));
    manifest.pages.sort((a, b) => a.pageName.localeCompare(b.pageName));
    manifest.pairs?.sort((a, b) => a.pageName.localeCompare(b.pageName) || a.engine.localeCompare(b.engine));
    manifest.others?.sort((a, b) => a.lang.localeCompare(b.lang) || a.pageName.localeCompare(b.pageName));
    manifest.specials?.sort((a, b) => a.pageName.localeCompare(b.pageName));
    manifest.skins?.sort((a, b) => a.pageName.localeCompare(b.pageName) || (a.skin ?? "").localeCompare(b.skin ?? "") || a.engine.localeCompare(b.engine));
    writeFileSync(join(FIXTURES_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    writeFileSync(join(FIXTURES_DIR, "ATTRIBUTION.md"), attribution(manifest));
  };
  if (specials) {
    if (args.length === 0 || at >= 0 || skinAt >= 0 || contentOnly || revisions || other || langAt >= 0) throw new Error("Usage: pnpm capture --special <Special:Title> [<Special:Title>...]");
    for (const title of args) {
      const item = await captureSpecial(title, manifest);
      item.commit();
      save();
      console.log(`saved ${item.entry.pageName}`);
      await pause();
    }
    return;
  }
  if (revisions) {
    for (const title of args) {
      const item = await captureRevision(title, manifest, pause);
      item.commit();
      save();
      console.log(`saved ${item.entry.pageName}: revision ${item.entry.rev}, before ${item.entry.newRev}`);
    }
    return;
  }
  for (const title of args) {
    // Every engine and skin must show the same revision (spikes S5 and S11 compare
    // them): an edit between the fetches means capturing them all again, once.
    // Nothing of this title is saved until they agree.
    let staged: { skin: Skin; item: Staged<PairEntry & { skin?: Skin }> }[] = [];
    for (let attempt = 1; ; attempt++) {
      staged = [];
      for (const skin of skins) {
        for (const engine of engines) {
          const item = contentOnly ? await captureContent(title, manifest, engine) : await capture(title, manifest, engine, skin, lang, other);
          staged.push({ skin, item });
          console.log(`read ${item.entry.pageName} (${engine}, ${skin}${contentOnly ? ", content only" : ""}): page ${item.entry.pageId}, revision ${item.entry.rev}`);
          await pause();
        }
      }
      if (new Set(staged.map((s) => s.item.entry.rev)).size <= 1) break;
      if (attempt === 2) throw new Error(`${title}: the captures showed different revisions twice (${staged.map((s) => `${s.skin} ${s.item.entry.engine} ${s.item.entry.rev}`).join(", ")}); nothing saved, try again later`);
      console.log(`${title}: edited between captures, capturing again`);
    }
    // Another skin must match its Vector 2022 page: captured now, or already saved.
    for (const { skin, item } of staged) {
      if (skin === "vector-2022") continue;
      const { pageName, engine, rev } = item.entry;
      if (staged.some((s) => s.skin === "vector-2022" && s.item.entry.engine === engine)) continue;
      const base = manifest.pages.find((p) => p.pageName === pageName && p.engine === engine);
      if (!base) throw new Error(`${title}: no Vector 2022 page in ${engine} to match; capture it too (--skin all). Nothing saved`);
      if (base.rev !== rev) throw new Error(`${title}: ${skin} shows revision ${rev}, the saved Vector 2022 page ${base.rev}; capture both again with --skin all. Nothing saved`);
    }
    for (const { item } of staged) item.commit();
    save(); // after each title: one that fails later doesn't undo this one
    console.log(`saved ${title}`);
  }
};

// pathToFileURL, not `file://${path}`: a path with spaces or other escaped characters must still match.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
