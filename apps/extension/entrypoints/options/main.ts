import { browser } from "wxt/browser";
import articleHtml from "virtual:lab-article";
import { CUE_STYLES, type CueStyle } from "@webwiz/render";
import { startGame } from "../../lib/game";
import { GAME_INSTANCE_KEY, type GameInstance } from "../../lib/game-instance";
import { createLabBridge } from "../../lib/lab-bridge";
import { CHAMBERS, HALL, hallHeight, hallWidth, renderHall, roomAt, roomX, type ChamberId } from "../../lib/lab-chambers";
import { mountArticle } from "../../lib/lab-article";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t = (key: string) => browser.i18n.getMessage(key as never) || key;
const reset = get<HTMLButtonElement>("reset");
const summon = get<HTMLButtonElement>("summon");
const cue = get<HTMLSelectElement>("cue");
const registry = globalThis as unknown as Record<string, GameInstance | undefined>;
const game = () => registry[GAME_INSTANCE_KEY];
const params = new URL(location.href).searchParams;
const reading = params.has("article");
const start: ChamberId = (CHAMBERS.find((c) => c.id === params.get("chamber")) ?? CHAMBERS[0]!).id;

document.title = t("labTitle");
for (const [id, key] of [["lab-title", "labTitle"], ["lab-subtitle", "labSubtitle"], ["try-label", "labTry"], ["expect-label", "labExpect"],
  ["cue-label", "playtestCue"], ["target-label", "labTarget"], ["more-label", "labMore"], ["fps-label", "labStatFps"],
  ["pieces-label", "labPieces"], ["article-link", "labArticleLink"]] as const) get(id).textContent = t(key);
reset.textContent = t(reading ? "labResetArticle" : "labReset");

// Where you are: a room of the hall, or the real article.
const hall = get("mw-content-text");
if (reading) {
  mountArticle(hall, articleHtml, t("labArticleCredit"));
  get("article-link").classList.add("here");
} else {
  hall.style.width = `${hallWidth()}px`;
  hall.style.height = `${hallHeight()}px`;
  renderHall(get("arena"), get("decor"), start, t);
  // The room starts lined up against the rail, its left wall in view.
  window.scrollTo({ left: Math.max(0, roomX(CHAMBERS.findIndex((c) => c.id === start)) - get("rail").offsetWidth - HALL.wall - 12), top: 0, behavior: "instant" });
}

// A fresh document is the reset: no live bodies, claims, masks or pending Store
// operations survive, and nothing is saved. Jay starts where asked.
const go = (to: { chamber: ChamberId } | { article: true }) => {
  game()?.dismiss();
  const url = new URL(location.href);
  url.search = "chamber" in to ? `?chamber=${to.chamber}` : "?article=1";
  if (resultsParam()) url.searchParams.set("results", resultsParam());
  location.assign(url.href);
};
get("article-link").addEventListener("click", (e) => { e.preventDefault(); go({ article: true }); });

// The owner's checklist (2026-12-26): a verdict per room, carried in the lab's own URL
// (`?results=text:pass,strain:fail`) so it survives a room change, which reloads the page,
// with nothing saved anywhere (rule 6). "Copy report" puts every verdict on the clipboard.
type Verdict = "pass" | "fail";
const results: Partial<Record<ChamberId, Verdict>> = {};
for (const pair of (params.get("results") ?? "").split(",")) {
  const [id, v] = pair.split(":");
  if (CHAMBERS.some((c) => c.id === id) && (v === "pass" || v === "fail")) results[id as ChamberId] = v;
}
const resultsParam = () => Object.entries(results).map(([id, v]) => `${id}:${v}`).join(",");
const marks = new Map<ChamberId, HTMLSpanElement>();
const rows = new Map<ChamberId, HTMLLIElement>();
for (const [i, c] of CHAMBERS.entries()) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  const n = document.createElement("span");
  n.className = "n";
  n.textContent = String(i + 1).padStart(2, "0");
  const mark = document.createElement("span");
  mark.className = "mark";
  marks.set(c.id, mark);
  b.append(n, document.createTextNode(t(c.title)), mark);
  b.addEventListener("click", () => go({ chamber: c.id }));
  li.append(b);
  get("rooms").append(li);
  rows.set(c.id, li);
}

let here: ChamberId | null = null;
const show = (id: ChamberId) => {
  if (id === here) return;
  if (here) rows.get(here)?.classList.remove("here");
  here = id;
  rows.get(id)?.classList.add("here");
  const i = CHAMBERS.findIndex((x) => x.id === id), c = CHAMBERS[i]!;
  get("here-eyebrow").textContent = `${t("labRoom")} ${String(i + 1).padStart(2, "0")}`;
  get("here-title").textContent = t(c.title);
  get("here-try").textContent = t(c.tryKey);
  get("here-expect").textContent = t(c.expectKey);
};
if (reading) {
  get("here-eyebrow").textContent = t("labArticleEyebrow");
  get("here-title").textContent = t("labArticleTitle");
  get("here-try").textContent = t("labArticleTry");
  get("here-expect").textContent = t("labArticleExpect");
} else show(start);
reset.addEventListener("click", () => go(reading ? { article: true } : { chamber: here ?? start }));

const pass = get<HTMLButtonElement>("pass"), fail = get<HTMLButtonElement>("fail"), report = get<HTMLButtonElement>("report");
pass.textContent = t("labPass");
fail.textContent = t("labFail");
report.textContent = t("labCopyReport");
const drawVerdicts = () => {
  for (const [id, mark] of marks) {
    const v = results[id];
    mark.className = `mark${v ? ` ${v}` : ""}`;
    mark.textContent = v === "pass" ? "✓" : v === "fail" ? "✗" : "";
  }
  const v = here ? results[here] : undefined;
  pass.setAttribute("aria-pressed", String(v === "pass"));
  fail.setAttribute("aria-pressed", String(v === "fail"));
  pass.disabled = fail.disabled = reading;
};
const judge = (v: Verdict) => {
  if (!here) return;
  if (results[here] === v) delete results[here]; else results[here] = v;
  const url = new URL(location.href);
  if (resultsParam()) url.searchParams.set("results", resultsParam()); else url.searchParams.delete("results");
  history.replaceState(null, "", url.href);
  drawVerdicts();
};
pass.addEventListener("click", () => { judge("pass"); pass.blur(); });
fail.addEventListener("click", () => { judge("fail"); fail.blur(); });
report.addEventListener("click", () => {
  const build = browser.runtime.getManifest().version_name ?? browser.runtime.getManifest().version;
  const lines = CHAMBERS.map((c, i) => `${String(i + 1).padStart(2, "0")} ${t(c.title)}: ${t(results[c.id] === "pass" ? "labPass" : results[c.id] === "fail" ? "labFail" : "labNotTried")}`);
  void navigator.clipboard.writeText([`${t("labTitle")} · ${build}`, ...lines].join("\n")).then(() => {
    report.textContent = t("labCopied");
    window.setTimeout(() => { report.textContent = t("labCopyReport"); }, 1500);
  });
  report.blur();
});
drawVerdicts();

for (const s of CUE_STYLES) {
  const o = document.createElement("option");
  o.value = s;
  o.textContent = t(`playtestCue_${s}`);
  cue.append(o);
}
cue.addEventListener("keydown", (e) => e.stopPropagation()); // keys here pick a look, not move Jay
cue.addEventListener("change", () => { game()?.setCueStyle?.(cue.value as CueStyle); cue.blur(); });

// The keys, as key caps.
for (const [cap, key] of [["A D", "labKeyMove"], ["W", "labKeyJump"], ["S", "labKeyDrop"], ["X", "labKeyKick"], ["E", "labKeyGrab"],
  ["R", "labKeyLetGo"], ["K", "labKeyAll"], ["`", "labKeyTuning"]] as const) {
  const li = document.createElement("li");
  const k = document.createElement("kbd");
  k.textContent = cap;
  li.append(k, document.createTextNode(t(key)));
  get("keys").append(li);
}

// The details, folded away: each value written in place.
const cells = new Map<string, HTMLElement>();
for (const key of ["labStatLive", "labStatLoose", "labStatFreed", "labStatRefused", "labStatMasks"]) {
  const dt = document.createElement("dt");
  dt.textContent = t(key);
  const dd = document.createElement("dd");
  dd.textContent = "–";
  get("lab-stats").append(dt, dd);
  cells.set(key, dd);
}
const set = (el: HTMLElement | undefined, v: string) => { if (el && el.textContent !== v) el.textContent = v; };

const begin = () => {
  if (!game()) {
    startGame(window, createLabBridge(crypto.randomUUID()), { lab: true });
    game()?.setCueStyle?.(cue.value as CueStyle);
    // The game draws in layers at the top of the page; the rail goes after them, so it
    // stays on top of what is under it (debris, Jay, the game's corner labels).
    document.documentElement.append(get("rail"));
  }
  summon.blur();
};
summon.addEventListener("click", () => game() ? game()?.dismiss() : begin());

let frames = 0, since = performance.now(), fps = 0;
const count = (now: number) => {
  frames++;
  if (now - since >= 500) { fps = Math.round(frames * 1000 / (now - since)); frames = 0; since = now; }
  raf = requestAnimationFrame(count);
};
let raf = requestAnimationFrame(count);
const update = () => {
  const current = game();
  summon.textContent = t(current ? "labDismiss" : "labSummon");
  if (!current) {
    for (const id of ["fps", "pieces", "target"]) set(get(id), "–");
    for (const c of cells.values()) set(c, "–");
    return;
  }
  const s = current.status();
  if (!reading) {
    const was = here;
    show(roomAt(s.wizard.x));
    if (here !== was) drawVerdicts();
  }
  const p = s.props.pieces;
  set(get("fps"), String(fps));
  set(get("pieces"), String(p.live + p.loose));
  set(get("target"), s.targeting.selected?.name ?? "–");
  set(cells.get("labStatLive"), String(p.live));
  set(cells.get("labStatLoose"), String(p.loose));
  set(cells.get("labStatFreed"), String(p.freed));
  set(cells.get("labStatRefused"), String(p.aborted + s.props.capacityRefusals));
  set(cells.get("labStatMasks"), String(s.props.holes.open));
};
begin(); // opening the private lab is the explicit summon
update();
const timer = window.setInterval(update, 250);
window.addEventListener("pagehide", () => { window.clearInterval(timer); cancelAnimationFrame(raf); }, { once: true });
