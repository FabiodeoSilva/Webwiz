import { browser } from "wxt/browser";
import { CUE_STYLES, type CueStyle } from "@webwiz/render";
import { startGame } from "../../lib/game";
import { GAME_INSTANCE_KEY, type GameInstance } from "../../lib/game-instance";
import { createLabBridge } from "../../lib/lab-bridge";
import { CHAMBERS, HALL, hallHeight, hallWidth, renderHall, roomAt, roomX, type ChamberId } from "../../lib/lab-chambers";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t = (key: string) => browser.i18n.getMessage(key as never) || key;
const reset = get<HTMLButtonElement>("reset");
const summon = get<HTMLButtonElement>("summon");
const cue = get<HTMLSelectElement>("cue");
const stats = get<HTMLElement>("lab-stats");
const registry = globalThis as unknown as Record<string, GameInstance | undefined>;
const game = () => registry[GAME_INSTANCE_KEY];
const raw = new URL(location.href).searchParams.get("chamber");
const start: ChamberId = (CHAMBERS.find((c) => c.id === raw) ?? CHAMBERS[0]!).id;

document.title = t("labTitle");
get("lab-title").textContent = t("labTitle");
get("lab-subtitle").textContent = t("labSubtitle");
get("rooms-label").textContent = t("labRooms");
get("cue-label").textContent = t("playtestCue");
get("key-help").textContent = t("labKeys");
get("target-label").textContent = t("labTarget");
reset.textContent = t("labReset");

const hall = get("mw-content-text");
hall.style.width = `${hallWidth()}px`;
hall.style.height = `${hallHeight()}px`;
renderHall(get("arena"), get("decor"), start, t);
// The room starts lined up against the rail, its left wall in view.
window.scrollTo({ left: Math.max(0, roomX(CHAMBERS.findIndex((c) => c.id === start)) - get("rail").offsetWidth - HALL.wall - 8), top: 0, behavior: "instant" });

// A fresh document is the reset: no live bodies, claims, masks or pending Store
// operations survive, and nothing is saved. Jay starts in the room asked for.
const go = (id: ChamberId) => {
  game()?.dismiss();
  const url = new URL(location.href);
  url.searchParams.set("chamber", id);
  location.assign(url.href);
};

const rooms = get("rooms");
const rows = new Map<ChamberId, HTMLLIElement>();
for (const [i, c] of CHAMBERS.entries()) {
  const li = document.createElement("li");
  const b = document.createElement("button");
  b.type = "button";
  const n = document.createElement("span");
  n.className = "n";
  n.textContent = String(i + 1).padStart(2, "0");
  const name = document.createElement("span");
  name.textContent = t(c.title);
  const dot = document.createElement("span");
  dot.className = "dot";
  b.append(n, name, dot);
  b.addEventListener("click", () => go(c.id));
  li.append(b);
  rooms.append(li);
  rows.set(c.id, li);
}

for (const s of CUE_STYLES) {
  const o = document.createElement("option");
  o.value = s;
  o.textContent = t(`playtestCue_${s}`);
  cue.append(o);
}
cue.addEventListener("keydown", (e) => e.stopPropagation()); // keys here pick a look, not move Jay
cue.addEventListener("change", () => { game()?.setCueStyle?.(cue.value as CueStyle); cue.blur(); });

// Stats: a fixed grid, each value written in place.
const cells = new Map<string, HTMLElement>();
for (const key of ["labStatFps", "labStatLive", "labStatLoose", "labStatFreed", "labStatRefused", "labStatMasks"]) {
  const box = document.createElement("div");
  const dt = document.createElement("dt");
  dt.textContent = t(key);
  const dd = document.createElement("dd");
  dd.textContent = "–";
  box.append(dt, dd);
  stats.append(box);
  cells.set(key, dd);
}
const set = (key: string, v: string) => { const c = cells.get(key); if (c && c.textContent !== v) c.textContent = v; };

let here: ChamberId | null = null;
const show = (id: ChamberId) => {
  if (id === here) return;
  if (here) rows.get(here)?.classList.remove("here");
  here = id;
  rows.get(id)?.classList.add("here");
  const c = CHAMBERS.find((x) => x.id === id)!;
  get("here-title").textContent = t(c.title);
  get("here-text").textContent = t(c.instruction);
};
show(start);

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
reset.addEventListener("click", () => go(here ?? start));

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
  const target = get("target");
  if (!current) { for (const k of cells.keys()) set(k, "–"); target.textContent = "–"; return; }
  const s = current.status();
  const aim = s.targeting.selected?.name ?? "–";
  if (target.textContent !== aim) target.textContent = aim;
  show(roomAt(s.wizard.x));
  set("labStatFps", String(fps));
  set("labStatLive", String(s.props.pieces.live));
  set("labStatLoose", String(s.props.pieces.loose));
  set("labStatFreed", String(s.props.pieces.freed));
  set("labStatRefused", String(s.props.pieces.aborted + s.props.capacityRefusals));
  set("labStatMasks", String(s.props.holes.open));
};
begin(); // opening the private lab is the explicit summon
update();
const timer = window.setInterval(update, 250);
window.addEventListener("pagehide", () => { window.clearInterval(timer); cancelAnimationFrame(raf); }, { once: true });
