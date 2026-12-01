// Page identity: language + page ID + revision (extension doc, Section 5.3; ADR-001 layer 1).
// Primary source: the config MediaWiki writes into an inline <script> in the page
// head. The isolated world can read the script's text, not the page's variables.
// The format is undocumented, so parsing fails safely (null). The API fallback is
// spike S4's work.
import { PageRefSchema, type PageRef } from "@webwiz/protocol";

/** The wiki language from the host: "en.wikipedia.org" and "en.m.wikipedia.org" → "en". */
export const langFromHost = (host: string): string | null => {
  const match = /^([a-z][a-z0-9-]*)\.(?:m\.)?wikipedia\.org$/.exec(host);
  return match?.[1] && match[1] !== "www" ? match[1] : null;
};

const field = (text: string, name: string): number | null => {
  const match = new RegExp(`"${name}"\\s*:\\s*(\\d+)`).exec(text);
  return match?.[1] ? Number(match[1]) : null;
};

export const readPageIdentity = (doc: Document, location: URL): PageRef | null => {
  const lang = langFromHost(location.host);
  if (!lang) return null;
  // Only inline scripts in the head, where MediaWiki writes its config; never body text.
  const config = [...doc.head.querySelectorAll("script:not([src])")]
    .map((s) => s.textContent ?? "")
    .find((t) => t.includes('"wgArticleId"'));
  if (!config) return null;
  const parsed = PageRefSchema.safeParse({ lang, pageId: field(config, "wgArticleId"), rev: field(config, "wgRevisionId") });
  return parsed.success ? parsed.data : null;
};
