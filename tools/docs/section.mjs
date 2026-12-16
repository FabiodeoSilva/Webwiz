#!/usr/bin/env node
// Print one section of the architecture docs, so a session reads what it needs
// instead of a whole doc (ADR-022, decision 5).
//
//   pnpm doc --index            every section: doc, heading, size
//   pnpm doc "ADR-016"          the section whose heading starts with that text
//   pnpm doc "5.8"              a numbered section or subsection
//   pnpm doc "Glossary"         headings are matched case-insensitively
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DOCS = [
  ["extension", "docs/architecture/WebWizard_Extension_Architecture.md"],
  ["adrs", "docs/architecture/WebWizard_Architecture_ADRs.md"],
  ["adr-023", "docs/architecture/ADR-023-holes-and-tangible-props.md"],
  ["adr-024", "docs/architecture/ADR-024-everything-is-playable.md"],
  ["adr-025", "docs/architecture/ADR-025-movement-2.md"],
  ["adr-026", "docs/architecture/ADR-026-the-open-web.md"],
  ["adr-027", "docs/architecture/ADR-027-visible-ledges.md"],
];

function sections(path) {
  const lines = readFileSync(join(root, path), "utf8").split("\n");
  const out = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (line.startsWith("```")) inFence = !inFence;
    const m = !inFence && /^(#{2,4}) (.*)$/.exec(line);
    if (m) out.push({ level: m[1].length, title: m[2], start: i });
  });
  return out.map((s, k) => {
    let end = lines.length;
    for (let j = k + 1; j < out.length; j++) {
      if (out[j].level <= s.level) { end = out[j].start; break; }
    }
    return { ...s, end, text: lines.slice(s.start, end).join("\n") };
  });
}

const arg = process.argv.slice(2).join(" ").trim();
if (!arg || arg === "--help") {
  console.log('Usage: pnpm doc --index | pnpm doc "<heading start>"  (e.g. "ADR-016", "5.8", "Glossary")');
  process.exit(arg ? 0 : 1);
}

if (arg === "--index") {
  for (const [name, path] of DOCS) {
    for (const s of sections(path)) {
      if (s.level > 3) continue;
      const kb = (Buffer.byteLength(s.text) / 1024).toFixed(1).padStart(5);
      console.log(`${name.padEnd(9)} ${kb} KB  ${"  ".repeat(s.level - 2)}${s.title}`);
    }
  }
  process.exit(0);
}

const want = arg.toLowerCase();
const norm = (t) => t.toLowerCase().replace(/^\d+(\.\d+)*\.?\s+/, (n) => n.trim().replace(/\.$/, "") + " ");
const hits = [];
for (const [name, path] of DOCS) {
  for (const s of sections(path)) {
    const t = norm(s.title);
    const bare = s.title.toLowerCase().replace(/^\d+(\.\d+)*\.?\s+/, "");
    if (t === want || t.startsWith(want + " ") || t.startsWith(want + ":") || s.title.toLowerCase().startsWith(want) || bare.startsWith(want)) {
      hits.push({ name, ...s });
    }
  }
}
if (hits.length === 0) {
  console.error(`No section starts with "${arg}". Try: pnpm doc --index`);
  process.exit(1);
}
// A number ("5", "5.8") means that numbered section: the shallowest match. Words
// mean the most specific match: a subsection beats the section that contains it.
const numeric = /^\d+(\.\d+)*$/.test(want);
hits.sort((a, b) => (numeric ? a.level - b.level : b.level - a.level) || a.text.length - b.text.length);
const best = hits[0];
console.log(`<!-- ${best.name}, lines ${best.start + 1}-${best.end} -->`);
console.log(best.text);
if (hits.length > 1) {
  console.error(`(${hits.length - 1} other match${hits.length > 2 ? "es" : ""}: ${hits.slice(1, 4).map((h) => h.title).join(" | ")})`);
}
