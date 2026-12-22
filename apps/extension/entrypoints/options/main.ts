import { browser } from "wxt/browser";
import { startGame } from "../../lib/game";
import { GAME_INSTANCE_KEY, type GameInstance } from "../../lib/game-instance";
import { createLabBridge } from "../../lib/lab-bridge";
import { CHAMBERS, renderChamber, type ChamberId } from "../../lib/lab-chambers";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t = (key: string, args?: string[]) => (browser.i18n.getMessage as (key: string, args?: string[]) => string)(key, args) || key;
const select = get<HTMLSelectElement>("chamber");
const reset = get<HTMLButtonElement>("reset");
const summon = get<HTMLButtonElement>("summon");
const stats = get<HTMLOutputElement>("lab-stats");
const registry = globalThis as unknown as Record<string, GameInstance | undefined>;
const game = () => registry[GAME_INSTANCE_KEY];
const raw = new URL(location.href).searchParams.get("chamber");
const chamber = (CHAMBERS.find((c) => c.id === raw) ?? CHAMBERS[0]!);
document.title = t("labTitle");
get("lab-title").textContent = t("labTitle");
get("lab-subtitle").textContent = t("labSubtitle");
get("chamber-label").textContent = t("labChamber");
get("instruction-title").textContent = t(chamber.title);
get("instruction").textContent = t(chamber.instruction);
get("key-help").textContent = t("labKeys");
reset.textContent = t("labReset");
for (const entry of CHAMBERS) {
  const option = document.createElement("option");
  option.value = entry.id;
  option.textContent = t(entry.title);
  option.selected = entry.id === chamber.id;
  select.append(option);
}
renderChamber(get("arena"), chamber.id, t);
const go = (id: ChamberId) => {
  // A fresh document is the reset transaction: no live bodies, claims, masks,
  // or pending Store operations survive. No test content is persisted.
  game()?.dismiss();
  const url = new URL(location.href);
  url.searchParams.set("chamber", id);
  location.assign(url.href);
};
select.addEventListener("change", () => go(select.value as ChamberId));
reset.addEventListener("click", () => go(chamber.id));
const start = () => {
  if (!game()) startGame(window, createLabBridge(crypto.randomUUID()), { lab: true });
  summon.blur();
};
summon.addEventListener("click", () => game() ? game()?.dismiss() : start());
const update = () => {
  const current = game();
  summon.textContent = t(current ? "labDismiss" : "labSummon");
  if (!current) { stats.textContent = t("labIdle"); return; }
  const s = current.status();
  stats.textContent = t("labStats", [
    String(s.props.pieces.live), String(s.props.pieces.loose), String(s.props.pieces.freed),
    String(s.props.pieces.aborted + s.props.capacityRefusals), String(s.props.holes.open),
  ]);
};
start(); // opening the private lab is the explicit summon
update();
const timer = window.setInterval(update, 500);
window.addEventListener("pagehide", () => window.clearInterval(timer), { once: true });
