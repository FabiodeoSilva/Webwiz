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
  location.assign(url.href);
};
get("article-link").addEventListener("click", (e) => { e.preventDefault(); go({ article: true }); });

const rows = new Map<ChamberId, HTMLLIElement>();
for (const [i, c] of CHAMBERS.entries()) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  const n = document.createElement("span");
  n.className = "n";
  n.textContent = String(i + 1).padStart(2, "0");
  b.append(n, document.createTextNode(t(c.title)));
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
  if (!reading) show(roomAt(s.wizard.x));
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
