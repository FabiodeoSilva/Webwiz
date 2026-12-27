import { browser } from "wxt/browser";
import articleHtml from "virtual:lab-article";
import { CUE_STYLES, JAY_M_PER_PX, type CueStyle } from "@webwiz/render";
import { startGame } from "../../lib/game";
import { GAME_INSTANCE_KEY, type GameInstance } from "../../lib/game-instance";
import { createLabBridge } from "../../lib/lab-bridge";
import { CHAMBERS, ROOM, checksOf, renderRoom, roomNumber, roomHeight, roomWidth, type ChamberId } from "../../lib/lab-chambers";
import { mountArticle } from "../../lib/lab-article";
import { renderSky } from "../../lib/lab-sky";
import { createBoxes, type Box } from "../../lib/lab-boxes";
import { createRoomScale } from "../../lib/lab-measure";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t = (key: string) => browser.i18n.getMessage(key as never) || key;
/** A message with numbers in it ($1, $2 in the locale file). */
const tn = (key: string, ...subs: (string | number)[]) => browser.i18n.getMessage(key as never, subs.map(String)) || key;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const registry = globalThis as unknown as Record<string, GameInstance | undefined>;
const game = () => registry[GAME_INSTANCE_KEY];
const params = new URL(location.href).searchParams;
const reading = params.has("article");
const start: ChamberId = (CHAMBERS.find((c) => c.id === params.get("chamber")) ?? CHAMBERS[0]!).id;
const hereIndex = CHAMBERS.findIndex((c) => c.id === start);
// Quiet (owner, 2026-12-27, toward draft 1): the panel tucks away at the right edge and the room
// list fades to the room you're in, until the mouse goes to them. On unless the URL says quiet=0.
let quiet = params.get("quiet") !== "0";
document.documentElement.classList.toggle("quiet", quiet);
const here = CHAMBERS[hereIndex]!;

document.title = t("labTitle");
for (const [id, key] of [["lab-mark", "labMark"], ["article-link", "labArticleLink"], ["sec-look", "labSecLook"], ["sec-read", "labSecRead"],
  ["cue-label", "playtestCue"], ["boxes-label", "labHitboxes"], ["quiet-label", "labQuiet"], ["checks-label", "labChecks"], ["yes", "labYes"], ["no", "labNo"], ["report", "labCopyReport"]] as const) get(id).textContent = t(key);
get("reset").textContent = `↺ ${t(reading ? "labResetArticle" : "labReset")}`;

// The room: one per page (owner, 2026-12-27). The night behind it, outside what the game reads.
const room = get("mw-content-text");
if (reading) {
  document.body.classList.add("reading");
  mountArticle(room, articleHtml, t("labArticleCredit"));
  get("article-link").classList.add("here");
} else {
  room.style.width = `${roomWidth()}px`;
  room.style.height = `${roomHeight()}px`;
  renderRoom(get("arena"), start, t);
  renderSky(get("decor"), { x: ROOM.x, width: ROOM.width, floor: ROOM.floor, height: Math.max(roomHeight(), window.innerHeight), pxPerMetre: 1 / JAY_M_PER_PX, unit: t("labUnitMetre") }, hereIndex + 7, t);
  const label = get("here");
  label.append(make("i", undefined, roomNumber(hereIndex)), document.createTextNode(t(here.title)));
  // The hint, in the scene (draft 1): where the room is quiet, above its specimens.
  const hint = get("scene-hint");
  hint.style.left = `${ROOM.x + 300}px`;
  hint.style.top = "196px";
}

const set = (el: HTMLElement | undefined, v: string) => { if (el && el.textContent !== v) el.textContent = v; };
const metres = (px: number) => (px * JAY_M_PER_PX).toFixed(2);

// Hitboxes (draft 1): dashed, round each specimen until a piece comes off it, and round each
// live piece, turned with it. Drawn in the night behind the room, in document px.
const SVG = "http://www.w3.org/2000/svg";
// The article view replaces the room, and the night with it: none of this is drawn there.
const decor = reading ? null : get("decor");
const origin = () => { const r = decor!.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; };
const boxLayer = document.createElementNS(SVG, "svg");
boxLayer.id = "hitboxes";
boxLayer.setAttribute("class", "hitboxes");
decor?.append(boxLayer);
const specimenRects = reading ? [] : [...get("arena").querySelectorAll<HTMLElement>(".specimen[data-specimen]")]
  .filter((e) => e.dataset.room !== "room" && e.dataset.specimen !== "spawn")
  .map((e) => {
    const r = e.getBoundingClientRect();
    return { name: e.dataset.specimen!, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  });
const boxes = createBoxes(specimenRects);
let boxesOn = true;
const drawBoxes = (list: Box[]) => {
  if (!decor) return;
  boxLayer.style.display = boxesOn ? "" : "none";
  const o = origin();
  const rects = [...boxLayer.children];
  for (const [i, b] of list.entries()) {
    const r = (rects[i] as SVGRectElement | undefined) ?? boxLayer.appendChild(document.createElementNS(SVG, "rect"));
    r.setAttribute("x", (b.x - o.x).toFixed(1));
    r.setAttribute("y", (b.y - o.y).toFixed(1));
    r.setAttribute("width", b.w.toFixed(1));
    r.setAttribute("height", b.h.toFixed(1));
    r.setAttribute("class", b.live ? "live" : "");
    const cx = b.x - o.x + b.w / 2, cy = b.y - o.y + b.h / 2;
    r.setAttribute("transform", b.angle ? `rotate(${(b.angle * 180 / Math.PI).toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)})` : "");
  }
  for (const r of rects.slice(list.length)) r.remove();
};
drawBoxes(boxes.draw([]));
// The plinth's height, on the floor under it (draft 1: "plinth · 1.0 m").
for (const e of reading ? [] : get("arena").querySelectorAll<HTMLElement>("[data-specimen=plinth]")) {
  const r = e.getBoundingClientRect(), o = origin();
  const note = make("p", "furniture-note", `${t("labPlinth")} · ${metres(r.height)} ${t("labUnitMetre")}`);
  note.dataset.of = "plinth";
  note.style.left = `${r.left + scrollX - o.x}px`;
  note.style.top = `${r.bottom + scrollY - o.y + 30}px`;
  decor?.append(note);
}

// The grid as a measure (owner, 2026-12-27): the mouse over the room reads its place in metres
// along the floor and up from it; a drag reads the distance, run and rise; Shift snaps to the
// grid's 20 cm crossings. A press on the game's own layers (the reach ring) is the game's, not ours.
const measureSvg = get("measure") as unknown as SVGSVGElement;
const measureRead = get("measure-read");
const scale = () => { const o = origin(); return createRoomScale({ left: o.x + ROOM.x, floor: o.y + ROOM.floor, pxPerMetre: 1 / JAY_M_PER_PX }); };
type DocPoint = { x: number; y: number };
let pointer: DocPoint | null = null, from: DocPoint | null = null, to: DocPoint | null = null, dragging = false;
const inRoom = (e: PointerEvent) => !reading && e.target instanceof Element && !!e.target.closest("#mw-content-text");
const docPoint = (e: PointerEvent): DocPoint => { const p = { x: e.clientX + scrollX, y: e.clientY + scrollY }; return e.shiftKey ? scale().snap(p) : p; };
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, a: Record<string, string | number>) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
  measureSvg.append(e);
  return e;
};
const drawMeasure = () => {
  measureSvg.replaceChildren();
  measureRead.hidden = true;
  if (reading) return;
  const s = scale();
  const c = (p: DocPoint) => ({ x: p.x - scrollX, y: p.y - scrollY });
  if (from && to) {
    const a = c(from), b = c(to);
    svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "tape" });
    svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: a.y, class: "leg" });
    svgEl("line", { x1: b.x, y1: a.y, x2: b.x, y2: b.y, class: "leg" });
    for (const p of [a, b]) svgEl("circle", { cx: p.x, cy: p.y, r: 3, class: "end" });
    const m = s.between(from, to);
    measureRead.hidden = false;
    measureRead.querySelector("b")!.textContent = `${s.metres(m.distance)} ${t("labUnitMetre")}`;
    measureRead.querySelector("span")!.textContent = tn("labMeasureRun", s.metres(m.run), s.metres(m.rise), s.px(m.distancePx));
    measureRead.style.left = `${(a.x + b.x) / 2 + 12}px`;
    measureRead.style.top = `${(a.y + b.y) / 2 - 12}px`;
    if (!dragging || !pointer) return;
  }
  if (!pointer) return;
  const p = c(pointer);
  svgEl("line", { x1: p.x, y1: 0, x2: p.x, y2: innerHeight, class: "cross" });
  svgEl("line", { x1: 0, y1: p.y, x2: innerWidth, y2: p.y, class: "cross" });
  if (from && to) return; // the tape's readout wins while dragging
  const at = s.at(pointer.x, pointer.y);
  measureRead.hidden = false;
  measureRead.querySelector("b")!.textContent = tn("labMeasurePoint", s.metres(at.x), s.metres(at.h));
  measureRead.querySelector("span")!.textContent = tn("labMeasurePointPx", s.px(at.xPx), s.px(at.hPx));
  measureRead.style.left = `${p.x + 14}px`;
  measureRead.style.top = `${p.y + 14}px`;
};
window.addEventListener("pointermove", (e) => {
  pointer = inRoom(e) || dragging ? docPoint(e) : null;
  if (dragging && pointer) to = pointer;
  drawMeasure();
}, { passive: true });
window.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !inRoom(e)) return;
  e.preventDefault(); // no text selection while measuring
  from = to = docPoint(e);
  dragging = true;
  drawMeasure();
});
window.addEventListener("pointerup", () => {
  if (!dragging) return;
  dragging = false;
  // A click without a drag clears the tape.
  if (from && to && Math.hypot(to.x - from.x, to.y - from.y) < 4) from = to = null;
  drawMeasure();
});
window.addEventListener("scroll", drawMeasure, { passive: true });

// The owner's checks (2026-12-27): two or three named checks per room, each judged yes or no,
// carried in the lab's own URL (`?results=words.1:y,words.2:n`) so they survive a room change,
// which reloads the page, with nothing saved anywhere (rule 6). "Copy report" puts them all on the clipboard.
type Verdict = "y" | "n";
const results = new Map<string, Verdict>();
for (const pair of (params.get("results") ?? "").split(",")) {
  const [id, v] = pair.split(":");
  const [roomId, n] = (id ?? "").split(".");
  const c = CHAMBERS.find((x) => x.id === roomId);
  if (c && Number(n) >= 1 && Number(n) <= c.checks && (v === "y" || v === "n")) results.set(`${roomId}.${Number(n)}`, v);
}
const resultsParam = () => [...results].map(([k, v]) => `${k}:${v}`).join(",");
const roomVerdict = (c: typeof CHAMBERS[number]): "pass" | "fail" | null => {
  const vs = checksOf(c).map((_, i) => results.get(`${c.id}.${i + 1}`));
  return vs.includes("n") ? "fail" : vs.every((v) => v === "y") ? "pass" : null;
};
const judged = (c: typeof CHAMBERS[number]) => checksOf(c).filter((_, i) => results.has(`${c.id}.${i + 1}`)).length;

// A fresh document is the reset: no live bodies, claims, masks or pending Store operations
// survive, and nothing is saved. Jay starts where asked.
const go = (to: { chamber: ChamberId } | { article: true }) => {
  game()?.dismiss();
  const url = new URL(location.href);
  url.search = "chamber" in to ? `?chamber=${to.chamber}` : "?article=1";
  if (resultsParam()) url.searchParams.set("results", resultsParam());
  if (!quiet) url.searchParams.set("quiet", "0");
  location.assign(url.href);
};
get("article-link").addEventListener("click", (e) => { e.preventDefault(); go({ article: true }); });
get("reset").addEventListener("click", () => go(reading ? { article: true } : { chamber: start }));

// The room list (draft 1): every room by name, with its verdict once its checks are judged.
const marks = new Map<ChamberId, HTMLSpanElement>();
for (const [i, c] of CHAMBERS.entries()) {
  const li = make("li", !reading && c.id === start ? "here" : "");
  const b = make("button");
  b.type = "button";
  const v = make("span", "v");
  marks.set(c.id, v);
  b.append(make("span", "n", roomNumber(i)), make("span", "name", t(c.title)), v);
  b.addEventListener("click", () => go({ chamber: c.id }));
  li.append(b);
  get("rooms").append(li);
}

// The checks line: the next check to judge; ▴ opens the room's whole list.
const checks = reading ? [] : checksOf(here);
let current = 0;
const firstOpen = () => { const i = checks.findIndex((_, n) => !results.has(`${start}.${n + 1}`)); return i < 0 ? checks.length - 1 : i; };
const rowButtons: { y: HTMLButtonElement; n: HTMLButtonElement }[] = [];
for (const [i, c] of checks.entries()) {
  const li = make("li", "check-row");
  const p = make("p", undefined, t(c.key));
  p.append(make("small", undefined, t(c.hint)));
  const yn = make("span", "yn");
  const y = make("button", "pill y", t("labYes")), n = make("button", "pill n", t("labNo"));
  y.type = n.type = "button";
  y.addEventListener("click", () => judge(i, "y"));
  n.addEventListener("click", () => judge(i, "n"));
  yn.append(y, n);
  li.append(p, yn);
  get("checks-all").append(li);
  rowButtons.push({ y, n });
}
const more = get<HTMLButtonElement>("checks-more");
more.addEventListener("click", () => {
  const list = get("checks-list");
  list.hidden = !list.hidden;
  more.setAttribute("aria-expanded", String(!list.hidden));
  more.textContent = list.hidden ? "▴" : "▾";
});
const drawChecks = () => {
  for (const c of CHAMBERS) {
    const v = roomVerdict(c), mark = marks.get(c.id)!;
    mark.className = `v${v ? ` ${v}` : ""}`;
    mark.textContent = v === "pass" ? "✓" : v === "fail" ? "✗" : judged(c) ? "·" : "";
    mark.title = judged(c) ? `${judged(c)} / ${c.checks}` : "";
  }
  const done = CHAMBERS.filter((c) => roomVerdict(c)).length;
  const doneText = tn("labRoomsDone", done, CHAMBERS.length);
  get("rooms-done").textContent = doneText;
  get("checks-progress").textContent = doneText;
  get("checks").hidden = reading;
  if (reading) return;
  get("checks-count").textContent = `${current + 1} / ${checks.length}`;
  get("check-now").textContent = t(checks[current]!.key);
  get("check-now").title = t(checks[current]!.hint);
  set(get("scene-hint"), t(checks[current]!.hint));
  const dotsEl = get("checks-dots");
  dotsEl.replaceChildren(...checks.map((_, i) => make("i", i === current ? "now" : results.get(`${start}.${i + 1}`) ?? "")));
  const v = results.get(`${start}.${current + 1}`);
  get("yes").setAttribute("aria-pressed", String(v === "y"));
  get("no").setAttribute("aria-pressed", String(v === "n"));
  for (const [i, b] of rowButtons.entries()) {
    const r = results.get(`${start}.${i + 1}`);
    b.y.setAttribute("aria-pressed", String(r === "y"));
    b.n.setAttribute("aria-pressed", String(r === "n"));
  }
};
const judge = (i: number, v: Verdict) => {
  const key = `${start}.${i + 1}`;
  if (results.get(key) === v) results.delete(key); else results.set(key, v);
  const url = new URL(location.href);
  if (resultsParam()) url.searchParams.set("results", resultsParam()); else url.searchParams.delete("results");
  history.replaceState(null, "", url.href);
  // Move on to the next unjudged check once this one is answered.
  current = results.has(key) ? firstOpen() : i;
  drawChecks();
};
get("yes").addEventListener("click", () => judge(current, "y"));
get("no").addEventListener("click", () => judge(current, "n"));
current = firstOpen();
const report = get<HTMLButtonElement>("report");
report.addEventListener("click", () => {
  const build = browser.runtime.getManifest().version_name ?? browser.runtime.getManifest().version;
  const lines = CHAMBERS.flatMap((c, i) => [`${roomNumber(i)} ${t(c.title)}`, ...checksOf(c).map((k, n) => {
    const v = results.get(`${c.id}.${n + 1}`);
    return `   ${v === "y" ? "✓" : v === "n" ? "✗" : "·"} ${t(k.key)}${v ? "" : ` (${t("labNotTried")})`}`;
  })]);
  void navigator.clipboard.writeText([`${t("labTitle")} · ${build}`, ...lines].join("\n")).then(() => {
    report.textContent = t("labCopied");
    window.setTimeout(() => { report.textContent = t("labCopyReport"); }, 1500);
  });
});
drawChecks();

// The panel's sections fold; a folded one says what it holds.
for (const sec of document.querySelectorAll<HTMLElement>(".sec")) {
  const head = sec.querySelector<HTMLButtonElement>(".sec-head")!;
  head.addEventListener("click", () => {
    sec.classList.toggle("open");
    head.setAttribute("aria-expanded", String(sec.classList.contains("open")));
  });
}
// The grab cue's look, as a row of steps.
let cueNow: CueStyle = CUE_STYLES[0]!;
const cueButtons = CUE_STYLES.map((s) => {
  const b = make("button", undefined, t(`playtestCue_${s}`));
  b.type = "button";
  b.setAttribute("role", "radio");
  b.addEventListener("click", () => { cueNow = s; game()?.setCueStyle?.(s); drawCue(); b.blur(); });
  get("cue").append(b);
  return b;
});
const drawCue = () => {
  for (const [i, b] of cueButtons.entries()) b.setAttribute("aria-checked", String(CUE_STYLES[i] === cueNow));
  const sum = get("sum-look");
  const changed = [...(cueNow === CUE_STYLES[0] ? [] : [t(`playtestCue_${cueNow}`)]), ...(boxesOn ? [] : [`${t("labHitboxes")} ${t("labOff")}`])];
  sum.textContent = changed.length ? changed.join(" · ") : t("labDefault");
  sum.classList.toggle("def", !changed.length);
};
drawCue();
// Hitboxes on or off: a row of two steps, like the cue's.
const boxButtons = ([true, false] as const).map((on) => {
  const b = make("button", undefined, t(on ? "labOn" : "labOff"));
  b.type = "button";
  b.setAttribute("role", "radio");
  b.addEventListener("click", () => { boxesOn = on; drawBoxSwitch(); boxLayer.style.display = on && !reading ? "" : "none"; b.blur(); });
  get("boxes").append(b);
  return { b, on };
});
const drawBoxSwitch = () => {
  for (const { b, on } of boxButtons) b.setAttribute("aria-checked", String(on === boxesOn));
  drawCue();
};
drawBoxSwitch();
// Quiet on or off, kept in the URL so it lasts through a room change.
const quietButtons = ([true, false] as const).map((on) => {
  const b = make("button", undefined, t(on ? "labOn" : "labOff"));
  b.type = "button";
  b.setAttribute("role", "radio");
  b.addEventListener("click", () => {
    quiet = on;
    document.documentElement.classList.toggle("quiet", on);
    const url = new URL(location.href);
    if (on) url.searchParams.delete("quiet"); else url.searchParams.set("quiet", "0");
    history.replaceState(null, "", url.href);
    drawQuiet();
    b.blur();
  });
  get("quiet").append(b);
  return { b, on };
});
const drawQuiet = () => { for (const { b, on } of quietButtons) b.setAttribute("aria-checked", String(on === quiet)); };
drawQuiet();

// Help: the keys, behind the "?".
for (const [cap, key] of [["A D", "labKeyMove"], ["W", "labKeyJump"], ["S", "labKeyDrop"], ["X", "labKeyKick"], ["E", "labKeyGrab"],
  ["R", "labKeyLetGo"], ["K", "labKeyAll"], ["`", "labKeyTuning"]] as const) {
  const li = make("li");
  li.append(make("kbd", undefined, cap), document.createTextNode(t(key)));
  get("keys").append(li);
}
{
  const li = make("li");
  li.append(make("kbd", undefined, t("labCapDrag")), document.createTextNode(t("labKeyMeasure")));
  get("keys").append(li);
}
const help = get<HTMLButtonElement>("help");
help.addEventListener("click", () => {
  const card = get("keys-card");
  card.hidden = !card.hidden;
  help.setAttribute("aria-expanded", String(!card.hidden));
});
// Clicks on the instruments never leave focus there: the game's keys keep working.
for (const b of document.querySelectorAll<HTMLButtonElement>(".ui button")) b.addEventListener("click", () => b.blur());

// The readout, written in place.
const cells = new Map<string, HTMLElement>();
for (const key of ["labStatFps", "labPieces", "labTarget", "labStatLive", "labStatLoose", "labStatFreed", "labStatRefused", "labStatMasks"]) {
  const dd = make("dd", undefined, "–");
  get("lab-stats").append(make("dt", undefined, t(key)), dd);
  cells.set(key, dd);
}

// The tag (draft 1): what Jay is aiming at, with its size, on a small card beside it.
const tag = get("tag");
const tagStats = new Map<string, HTMLElement>();
for (const key of ["labTagSize", "labTagBox"]) {
  const dd = make("dd");
  get("tag-stats").append(make("dt", undefined, t(key)), dd);
  tagStats.set(key, dd);
}
const drawTag = (s: ReturnType<GameInstance["status"]> | null) => {
  const box = s?.targeting.outline?.box, name = s?.targeting.selected?.name;
  tag.hidden = !box || !name || reading;
  if (tag.hidden || !box || !name) return;
  set(get("tag-name"), name);
  set(tagStats.get("labTagSize")!, `${metres(box.w)} × ${metres(box.h)} ${t("labUnitMetre")}`);
  set(tagStats.get("labTagBox")!, `${Math.round(box.w)} × ${Math.round(box.h)} px`);
  // Under the target, where Jay isn't (he stands on it); above it when the screen ends; never over the room list.
  const x = Math.max(210, box.x - scrollX), below = box.y - scrollY + box.h + 14;
  tag.style.left = `${Math.min(x, innerWidth - tag.offsetWidth - 16)}px`;
  tag.style.top = `${below + tag.offsetHeight < innerHeight - 80 ? below : box.y - scrollY - tag.offsetHeight - 14}px`;
};

const summon = get<HTMLButtonElement>("summon");
const begin = () => {
  if (!game()) {
    startGame(window, createLabBridge(crypto.randomUUID()), { lab: true });
    game()?.setCueStyle?.(cueNow);
    // The game draws in layers at the top of the page; the instruments go after them, so they
    // stay on top of what is under them (debris, Jay, the game's corner labels).
    document.documentElement.append(get("ui"));
  }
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
    for (const c of cells.values()) set(c, "–");
    drawTag(null);
    drawBoxes(boxes.draw([]));
    set(get("sum-read"), "–");
    return;
  }
  const s = current.status();
  const p = s.props.pieces;
  set(cells.get("labStatFps"), String(fps));
  set(cells.get("labPieces"), String(p.live + p.loose));
  set(cells.get("labTarget"), s.targeting.selected?.name ?? "–");
  set(cells.get("labStatLive"), String(p.live));
  set(cells.get("labStatLoose"), String(p.loose));
  set(cells.get("labStatFreed"), String(p.freed));
  set(cells.get("labStatRefused"), String(p.aborted + s.props.capacityRefusals));
  set(cells.get("labStatMasks"), String(s.props.holes.open));
  set(get("sum-read"), `${fps} ${t("labStatFps")} · ${p.live + p.loose} ${t("labPieces")}`);
  drawTag(s);
  drawBoxes(boxes.draw(s.props.props.map((q) => ({ obj: String(q.obj), at: q.at, angle: q.angle, size: q.size }))));
};
begin(); // opening the private lab is the explicit summon
update();
const timer = window.setInterval(update, 100); // the tag keeps up with the target
window.addEventListener("pagehide", () => { window.clearInterval(timer); cancelAnimationFrame(raf); }, { once: true });
