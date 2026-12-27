import { browser } from "wxt/browser";
import articleHtml from "virtual:lab-article";
import { CUE_STYLES, JAY_HEIGHT_PX, type CueStyle } from "@webwiz/render";
import { startGame } from "../../lib/game";
import { GAME_INSTANCE_KEY, type GameInstance } from "../../lib/game-instance";
import { createLabBridge } from "../../lib/lab-bridge";
import { CHAMBERS, JAY_START, ROOM, checksOf, renderRoom, roomNumber, roomHeight, roomWidth, type ChamberId } from "../../lib/lab-chambers";
import { mountArticle } from "../../lib/lab-article";
import { renderSky } from "../../lib/lab-sky";
import { createBoxes, type Box } from "../../lib/lab-boxes";
import { createRoomScale } from "../../lib/lab-measure";
import { JAY_HEIGHT_M, createLabSettings, pxPerMetreFor } from "../../lib/lab-settings";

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
// The lab's settings (owner, 2026-12-27): each has the value that ships, the value in use, and the
// default the owner proposes in the Defaults section; the URL carries what differs (`set=`, `defaults=`).
const settings = createLabSettings([
  { id: "cue", options: CUE_STYLES, shipped: CUE_STYLES[0]! },
  { id: "boxes", options: ["on", "off"], shipped: "on" },
  // Quiet (toward draft 1): the panel tucks away at the right edge and the room list fades to the
  // room you're in, until the mouse goes to them.
  { id: "quiet", options: ["on", "off"], shipped: "on" },
  // Jay's height sets the scale of every measure: his drawing is this tall.
  { id: "height", range: { min: 1.5, max: 2.1, step: 0.01 }, shipped: JAY_HEIGHT_M.toFixed(2) },
], params);
const pxPerMetre = () => pxPerMetreFor(JAY_HEIGHT_PX, Number(settings.value("height")));
const writeSettings = () => {
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(settings.params())) if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
  history.replaceState(null, "", url.href);
};
document.documentElement.classList.toggle("quiet", settings.value("quiet") === "on");
const here = CHAMBERS[hereIndex]!;

document.title = t("labTitle");
for (const [id, key] of [["lab-mark", "labMark"], ["article-link", "labArticleLink"], ["sec-look", "labSecLook"], ["sec-read", "labSecRead"],
  ["cue-label", "playtestCue"], ["boxes-label", "labHitboxes"], ["quiet-label", "labQuiet"], ["height-label", "labHeight"], ["sec-defaults", "labSecDefaults"], ["checks-label", "labChecks"], ["yes", "labYes"], ["no", "labNo"], ["report", "labCopyReport"]] as const) get(id).textContent = t(key);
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
  const label = get("here");
  label.append(make("i", undefined, roomNumber(hereIndex)), document.createTextNode(t(here.title)));
  // Where Jay starts (owner, 2026-12-27): on the sand, a step from the glove's hook. Outside what
  // the game reads; the game looks for it only on this page.
  const mark = make("i");
  mark.id = "lab-start";
  mark.style.left = `${ROOM.x + JAY_START.x}px`;
  mark.style.top = `${ROOM.floor - 1}px`;
  mark.style.width = `${JAY_START.w}px`;
  get("decor").append(mark);
  // The hint, in the scene (draft 1): where the room is quiet, above its specimens.
  const hint = get("scene-hint");
  hint.style.left = `${ROOM.x + 300}px`;
  hint.style.top = "196px";
}

const set = (el: HTMLElement | undefined, v: string) => { if (el && el.textContent !== v) el.textContent = v; };
const metres = (px: number) => (px / pxPerMetre()).toFixed(2);
// The night and its ruler, drawn again when Jay's height (the scale) changes; always first, behind the rest.
const drawSky = () => {
  if (reading) return;
  get("decor").querySelector(":scope > svg.sky")?.remove();
  const sky = renderSky(get("decor"), { x: ROOM.x, width: ROOM.width, floor: ROOM.floor, height: Math.max(roomHeight(), window.innerHeight), pxPerMetre: pxPerMetre(), unit: t("labUnitMetre") }, hereIndex + 7, t);
  get("decor").prepend(sky);
};
drawSky();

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
  .filter((e) => e.dataset.room !== "room")
  .map((e) => {
    const r = e.getBoundingClientRect();
    return { name: e.dataset.specimen!, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  });
const boxes = createBoxes(specimenRects);

const drawBoxes = (list: Box[]) => {
  if (!decor) return;
  boxLayer.style.display = settings.value("boxes") === "on" ? "" : "none";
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
const notes = (reading ? [] : [...get("arena").querySelectorAll<HTMLElement>("[data-specimen=plinth]")]).map((e) => {
  const r = e.getBoundingClientRect(), o = origin();
  const note = make("p", "furniture-note");
  note.dataset.of = "plinth";
  note.style.left = `${r.left + scrollX - o.x}px`;
  note.style.top = `${r.bottom + scrollY - o.y + 30}px`;
  decor?.append(note);
  return { note, h: r.height };
});
const drawNotes = () => { for (const { note, h } of notes) set(note, `${t("labPlinth")} · ${metres(h)} ${t("labUnitMetre")}`); };
drawNotes();

// The grid as a measure (owner, 2026-12-27): the mouse over the room reads its place in metres
// along the floor and up from it; a drag reads the distance, run and rise; Shift snaps to the
// grid's 20 cm crossings. A press on the game's own layers (the reach ring) is the game's, not ours.
const measureSvg = get("measure") as unknown as SVGSVGElement;
const measureRead = get("measure-read");
const scale = () => { const o = origin(); return createRoomScale({ left: o.x + ROOM.x, floor: o.y + ROOM.floor, pxPerMetre: pxPerMetre() }); };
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
  for (const [k, v] of Object.entries(settings.params())) if (v) url.searchParams.set(k, v);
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
  // The settings in use and the proposed defaults, so the builder can make them real.
  const inUse = settings.defs.filter((d) => settings.value(d.id) !== d.shipped).map((d) => `   ${settingName(d.id)}: ${optionName(d.id, settings.value(d.id))}`);
  const proposed = settings.changes().map((c) => `   ${settingName(c.id)}: ${optionName(c.id, c.from)} → ${optionName(c.id, c.to)}`);
  const extra = [...(inUse.length ? [t("labReportSettings"), ...inUse] : []), ...(proposed.length ? [t("labReportDefaults"), ...proposed] : [])];
  const text = [`${t("labTitle")} · ${build}`, ...lines, ...extra].join("\n");
  report.dataset.text = text; // what was copied, for the end-to-end test
  void navigator.clipboard.writeText(text).then(() => {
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
// The settings, as rows of steps (no knobs): the cue's look, hitboxes, quiet; Jay's height on a slider.
const settingName = (id: string) => t({ cue: "playtestCue", boxes: "labHitboxes", quiet: "labQuiet", height: "labHeight" }[id] ?? id);
const optionName = (id: string, v: string) => id === "cue" ? t(`playtestCue_${v}`) : id === "height" ? `${v} ${t("labUnitMetre")}` : t(v === "on" ? "labOn" : "labOff");
const apply = (id: string) => {
  if (id === "cue") game()?.setCueStyle?.(settings.value("cue") as CueStyle);
  if (id === "quiet") document.documentElement.classList.toggle("quiet", settings.value("quiet") === "on");
  if (id === "boxes") boxLayer.style.display = settings.value("boxes") === "on" && !reading ? "" : "none";
  if (id === "height") { drawSky(); drawNotes(); drawMeasure(); }
};
const stepRows: { id: string; v: string; b: HTMLButtonElement; proposal: boolean }[] = [];
const steps = (host: HTMLElement, id: string, options: readonly string[], proposal: boolean) => {
  for (const v of options) {
    const b = make("button", undefined, optionName(id, v));
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.value = v;
    b.addEventListener("click", () => {
      if (proposal) settings.propose(id, v); else { settings.set(id, v); apply(id); }
      writeSettings();
      drawSettings();
      b.blur();
    });
    host.append(b);
    stepRows.push({ id, v, b, proposal });
  }
};
steps(get("cue"), "cue", CUE_STYLES, false);
steps(get("boxes"), "boxes", ["on", "off"], false);
steps(get("quiet"), "quiet", ["on", "off"], false);
const height = get<HTMLInputElement>("height");
height.value = settings.value("height");
height.addEventListener("input", () => {
  settings.set("height", Number(height.value).toFixed(2));
  writeSettings();
  apply("height");
  drawSettings();
});
// Let go of the slider and the keys are Jay's again, as after any step button.
height.addEventListener("change", () => height.blur());
// Defaults (owner, 2026-12-27): which value each setting starts with. A proposal changes nothing
// now; the report carries it to the builder, who makes it the shipped default.
const defaultsBody = get("defaults");
for (const d of settings.defs) {
  const row = make("div", "default-row");
  row.dataset.setting = d.id;
  const head = make("p", "row-label");
  head.append(make("span", undefined, settingName(d.id)), make("small", "was"));
  const host = make("div", "steps");
  host.setAttribute("role", "radiogroup");
  row.append(head, host);
  defaultsBody.append(row);
  if ("options" in d) steps(host, d.id, d.options, true);
  else {
    const use = make("button", "use-current");
    use.type = "button";
    use.addEventListener("click", () => { settings.propose(d.id, settings.value(d.id)); writeSettings(); drawSettings(); use.blur(); });
    const back = make("button", "use-shipped", optionName(d.id, d.shipped));
    back.type = "button";
    back.addEventListener("click", () => { settings.propose(d.id, d.shipped); writeSettings(); drawSettings(); back.blur(); });
    host.append(back, use);
  }
}
const drawSettings = () => {
  for (const r of stepRows) r.b.setAttribute("aria-checked", String((r.proposal ? settings.proposed(r.id) : settings.value(r.id)) === r.v));
  set(get("height-out"), optionName("height", settings.value("height")));
  for (const row of defaultsBody.querySelectorAll<HTMLElement>(".default-row")) {
    const id = row.dataset.setting!, p = settings.proposed(id), shipped = settings.shipped(id);
    row.classList.toggle("changed", p !== shipped);
    set(row.querySelector<HTMLElement>(".was")!, p !== shipped ? tn("labDefaultWas", optionName(id, shipped)) : "");
    const use = row.querySelector<HTMLButtonElement>(".use-current");
    if (use) {
      set(use, tn("labUseCurrent", optionName(id, settings.value(id))));
      use.setAttribute("aria-checked", String(p === settings.value(id) && p !== shipped));
      row.querySelector<HTMLButtonElement>(".use-shipped")!.setAttribute("aria-checked", String(p === shipped));
    }
  }
  const changed = settings.defs.filter((d) => settings.value(d.id) !== d.shipped && d.id !== "quiet").map((d) => `${settingName(d.id)} ${optionName(d.id, settings.value(d.id))}`);
  set(get("sum-look"), changed.length ? changed.join(" · ") : t("labDefault"));
  get("sum-look").classList.toggle("def", !changed.length);
  const n = settings.changes().length;
  set(get("sum-defaults"), n ? tn("labDefaultsN", n) : t("labDefaultsNone"));
  get("sum-defaults").classList.toggle("def", !n);
};
drawSettings();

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
    game()?.setCueStyle?.(settings.value("cue") as CueStyle);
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
