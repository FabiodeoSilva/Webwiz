import { browser } from "wxt/browser";
import articleHtml from "virtual:lab-article";
import { JAY_HEIGHT_PX, type CameraTuning, type CueStyle } from "@webwiz/render";
import { DEFAULT_PIECE_PHYSICS, DEFAULT_TUNING, type PlatformDensity, type Tuning } from "@webwiz/content";
/** The game's cap on live (attached) words: the stats say whether it held. */
const MAX_LIVE = DEFAULT_PIECE_PHYSICS.maxPieces;
import { startGame } from "../../lib/game";
import { GAME_INSTANCE_KEY, type GameInstance } from "../../lib/game-instance";
import { mountGlove } from "./glove";
import { createLabBridge } from "../../lib/lab-bridge";
import { groupOf, suggest, type Group } from "../../lib/lab-verdict";
import { CHAMBERS, JAY_START, ROOM, checksOf, expected, expectedPx, hypothesisOf, renderWalk, roomHeight, roomNumber, sectionAt, sectionX, walkWidth, type ChamberId, type ReadingId } from "../../lib/lab-chambers";
import { mountArticle } from "../../lib/lab-article";
import { renderMoon, renderSky } from "../../lib/lab-sky";
import { createBoxes, type Box } from "../../lib/lab-boxes";
import { createTrails, headingDeg } from "../../lib/lab-trails";
import { mountPlanesStack } from "./planes-stack";
import { runSpeedTest, speedReport, speedVerdict } from "./speed-test";
import { createRoomScale } from "../../lib/lab-measure";
import { createLabSettings, pxPerMetreFor } from "../../lib/lab-settings";
import { ENTRIES, SHEET, settingDefs, shown, type Entry } from "../../lib/lab-catalogue";
import { archive, createReadings, decodeEarlier, frameCensus, decodeReadings, decodeTargets, decodeTries, encodeEarlier, encodeReadings, encodeTargets, encodeTries, type Box as ReadingBox, type Earlier, type Readings } from "../../lib/lab-readings";
import { wordsByScript } from "../../lib/script";
import { buildStampParts } from "../../lib/build-stamp";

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
const button = (cls: string, text: string, onClick: () => void) => {
  const b = make("button", cls, text);
  b.type = "button";
  // Clicks on the instruments never leave focus there: the game's keys keep working.
  b.addEventListener("click", () => { onClick(); b.blur(); });
  return b;
};
const set = (el: HTMLElement | null | undefined, v: string) => { if (el && el.textContent !== v) el.textContent = v; };
const registry = globalThis as unknown as Record<string, GameInstance | undefined>;
const game = () => registry[GAME_INSTANCE_KEY];
const params = new URL(location.href).searchParams;
const reading = params.has("article");
const startIndex = Math.max(0, CHAMBERS.findIndex((c) => c.id === params.get("chamber")));
type Section = typeof CHAMBERS[number];

// Every setting (owner, 2026-12-27): the value that ships, the value in use, and the default the
// owner proposes with ◆; the URL carries only what differs (`set=`, `defaults=`), nothing is saved.
const settings = createLabSettings(settingDefs(), params);
const pxPerMetre = () => pxPerMetreFor(JAY_HEIGHT_PX, Number(settings.value("height")));
const unitM = t("labUnitMetre");
const metres = (px: number) => (px / pxPerMetre()).toFixed(2);
/** The movement values in use: what ships, with the sheet's changes. */
/** Bugs and spiders: none in the lab unless World's switch is on (owner, 2026-12-27); on, the game's own numbers. */
const foes = (): Pick<Tuning, "bugMax" | "spiderMax"> => settings.value("bugs") === "on"
  ? { bugMax: DEFAULT_TUNING.bugMax, spiderMax: DEFAULT_TUNING.spiderMax } : { bugMax: 0, spiderMax: 0 };
/** The camera's values in use (the sheet's Camera group). */
const cameraNow = (): Partial<CameraTuning> => Object.fromEntries(ENTRIES.flatMap((e) => (e.cam ? [[e.cam, Number(settings.value(e.id))]] : [])));
const tuningNow = (): Tuning => {
  const out: Record<string, unknown> = { ...DEFAULT_TUNING, ...foes(), density: settings.value("density") };
  for (const e of ENTRIES) if (e.field) out[e.field] = Number(settings.value(e.id));
  return out as Tuning;
};
const writeUrl = () => {
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(settings.params())) if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
  if (resultsParam()) url.searchParams.set("results", resultsParam()); else url.searchParams.delete("results");
  const flagged = glove?.param() ?? params.get("flags") ?? "";
  if (flagged) url.searchParams.set("flags", flagged); else url.searchParams.delete("flags");
  const reads = readsParam();
  if (reads) url.searchParams.set("reads", reads); else url.searchParams.delete("reads");
  if (earlierParam()) url.searchParams.set("earlier", earlierParam()); else url.searchParams.delete("earlier");
  if (triesParam()) url.searchParams.set("tries", triesParam()); else url.searchParams.delete("tries");
  if (targetsParam()) url.searchParams.set("targets", targetsParam()); else url.searchParams.delete("targets");
  history.replaceState(null, "", url.href);
};
document.documentElement.classList.toggle("quiet", settings.value("quiet") === "on");

document.title = t("labTitle");
// The build's stamp under the lab's name (lib/build-stamp.ts): version, preset, commit.
get("lab-build").textContent = tn("buildStamp", ...buildStampParts(browser.runtime.getManifest().version));
for (const [id, key] of [["lab-mark", "labMark"], ["article-link", "labArticleLink"], ["report", "labCopyReport"], ["tab-tests", "labTestSheet"], ["tab-settings", "labSettingsTab"],
  ["view-here", "labThisSection"], ["view-all", "labAllTests"], ["hyp-label", "labHypothesis"], ["method-label", "labMethod"], ["checks-head", "labCheckHead"], ["obs-label", "labObservation"],
  ["pass-label", "labPass"], ["fail-label", "labFail"], ["readings-label", "labReadings"], ["tray-close", "labPutAway"], ["set-legend", "labSetLegend"], ["flags-label", "labFlags"]] as const) get(id).textContent = t(key);

// The walk (owner, 2026-12-27): every section side by side toward the horizon, one floor, no walls.
const room = get("mw-content-text");
const decor = reading ? null : get("decor");
if (reading) {
  document.body.classList.add("reading");
  mountArticle(room, articleHtml, t("labArticleCredit"));
  get("article-link").classList.add("here");
} else {
  room.style.width = `${walkWidth(CHAMBERS.length)}px`;
  room.style.height = `${roomHeight()}px`;
  // The night, the beacons and the hitboxes are decor (ADR-031: decor has no bodies). The game
  // scans the page's body around the article (ADR-024, decision 6), where an svg is a solid: the
  // sky there was a wall the size of the walk, and Jay, inside it, could never stand up from a
  // crouch (owner, 2026-12-27). So decor sits before the body, where the scan doesn't look, the
  // room's size and at its place, and first, behind everything.
  decor!.style.width = room.style.width;
  decor!.style.height = room.style.height;
  document.body.before(decor!);
  renderWalk(get("arena"), CHAMBERS, t);
  // Where Jay starts: on the sand at the chosen section's beacon. Outside what the game reads;
  // the game looks for it only on this page.
  const mark = make("i");
  mark.id = "lab-start";
  mark.style.left = `${sectionX(startIndex) + JAY_START.x}px`;
  mark.style.top = `${ROOM.floor - 1}px`;
  mark.style.width = `${JAY_START.w}px`;
  decor!.append(mark);
}
const pageHeight = () => Math.max(roomHeight(), window.innerHeight);
// The night and its ruler, drawn again when Jay's height (the scale) changes; always first, behind the rest.
// The moon stays where it is as he walks: it's far away.
const drawSky = () => {
  if (!decor) return;
  decor.querySelector(":scope > svg.sky")?.remove();
  decor.querySelector(":scope > svg.sky-live")?.remove();
  const width = CHAMBERS.length * ROOM.width + ROOM.tail - 200;
  const sky = renderSky(decor, { x: ROOM.x, width, floor: ROOM.floor, height: pageHeight(), pxPerMetre: pxPerMetre(), unit: unitM, sections: CHAMBERS.length }, 7, t);
  decor.prepend(sky);
  sky.after(decor.querySelector(":scope > svg.sky-live")!); // its moving layer, just over it
};
drawSky();
if (decor) decor.querySelector(":scope > svg.sky-live")!.after(renderMoon(document));
const SVG = "http://www.w3.org/2000/svg";
// The beacons (owner, 2026-12-27): a faint cream line at each section's start, rising from the
// foot of the page (under the sand) into the night, with the section's number and name at its
// foot, in the sand. They are decor, so they live on the Back plane (ADR-031: decor has no bodies),
// drawn with the sky behind the page. The game scans the page around the article too (ADR-024,
// decision 6): a painted box in the page would be a wall in his way.
if (decor) {
  const w = walkWidth(CHAMBERS.length), h = pageHeight();
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "beacons-svg");
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const defs = document.createElementNS(SVG, "defs");
  const grad = document.createElementNS(SVG, "linearGradient");
  for (const [k, v] of [["id", "lab-beacon"], ["x1", "0"], ["y1", "1"], ["x2", "0"], ["y2", "0"]]) grad.setAttribute(k!, v!);
  for (const [o, a] of [[0, 0.34], [0.42, 0.16], [1, 0]] as const) {
    const stop = document.createElementNS(SVG, "stop");
    stop.setAttribute("offset", String(o));
    stop.setAttribute("stop-color", "#f1ece2");
    stop.setAttribute("stop-opacity", String(a));
    grad.append(stop);
  }
  defs.append(grad);
  svg.append(defs);
  for (const [i, c] of CHAMBERS.entries()) {
    const x = sectionX(i) + 0.5;
    const line = document.createElementNS(SVG, "rect");
    for (const [k, v] of [["class", "beacon"], ["x", String(x - 0.5)], ["y", "36"], ["width", "1"], ["height", String(h - 36)], ["fill", "url(#lab-beacon)"]]) line.setAttribute(k!, v!);
    line.dataset.section = c.id;
    const name = document.createElementNS(SVG, "text");
    name.setAttribute("class", "beacon-name");
    name.setAttribute("x", String(sectionX(i) + 10));
    name.setAttribute("y", String(ROOM.floor + ROOM.floorThickness + 40));
    const num = document.createElementNS(SVG, "tspan");
    num.setAttribute("class", "beacon-num");
    num.textContent = `${roomNumber(i)}  `;
    name.append(num, document.createTextNode(t(c.title)));
    svg.append(line, name);
  }
  decor.querySelector(":scope > svg.sky-live")!.after(svg);
}

// Hitboxes (draft 1): dashed, round each specimen until a piece comes off it, and round each
// live piece, turned with it. Drawn in the night behind the walk, in document px.
// Where the arena sits on the page, measured once and again only when its layout can change:
// measured every frame, by the trails and the hitboxes, it made the browser lay the page out
// again each frame after the game moved it (owner, 2026-12-27: "something's slowing down";
// 14% of a slowed lab's time).
let originAt: { x: number; y: number } | null = null;
const origin = () => {
  if (!originAt) { const r = decor!.getBoundingClientRect(); originAt = { x: r.left + scrollX, y: r.top + scrollY }; }
  return originAt;
};
const remeasure = () => { originAt = null; };
window.addEventListener("resize", remeasure, { passive: true });
if (decor) new ResizeObserver(remeasure).observe(document.body);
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
// Trails and vectors (owner, 2026-12-27: "a small trace, a tail ... direction, vectors, velocity,
// acceleration ... subtle, not overwhelming"): a faint tail behind each moving piece, a short arrow
// for its velocity, and, for the few fastest, its speed, heading and acceleration in small type.
// On the game's clock, so slow motion slows them and a stopped game holds them.
const TRAIL_LABELS = 3, TRAIL_DRAWN = 12, ARROW_S = 0.06, ARROW_MAX = 46;
const trailLayer = document.createElementNS(SVG, "svg");
trailLayer.id = "trails";
trailLayer.setAttribute("class", "trails");
decor?.append(trailLayer);
const trails = createTrails();
let gameClock = 0, lastSample: number | null = null;
const drawTrails = () => {
  const on = settings.value("trails") === "on" && !reading;
  trailLayer.style.display = on ? "" : "none";
  if (!on) return;
  const o = origin(), list = trails.moving().slice(0, TRAIL_DRAWN);
  trailLayer.replaceChildren(...list.flatMap((m, i) => {
    const last = m.points.at(-1)!, x = last.x - o.x, y = last.y - o.y;
    const tail = svgEl("polyline", { class: "tail", points: m.points.map((p) => `${(p.x - o.x).toFixed(1)},${(p.y - o.y).toFixed(1)}`).join(" ") });
    const len = Math.min(ARROW_MAX, m.speed * ARROW_S), ux = m.vx / m.speed, uy = m.vy / m.speed;
    const tx = x + ux * len, ty = y + uy * len;
    const head = `${(tx - ux * 5 - uy * 3).toFixed(1)},${(ty - uy * 5 + ux * 3).toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)} ${(tx - ux * 5 + uy * 3).toFixed(1)},${(ty - uy * 5 - ux * 3).toFixed(1)}`;
    const arrow = [svgEl("line", { class: "vel", x1: x.toFixed(1), y1: y.toFixed(1), x2: tx.toFixed(1), y2: ty.toFixed(1) }), svgEl("polyline", { class: "vel", points: head })];
    if (i >= TRAIL_LABELS) return [tail, ...arrow];
    const words = svgEl("text", { class: "vec", x: (tx + 6).toFixed(1), y: (ty - 6).toFixed(1) });
    words.textContent = `${metres(m.speed)} ${unitM}/s · ${headingDeg(m.vx, m.vy)}° · a ${(m.accel / pxPerMetre()).toFixed(1)} ${unitM}/s²`;
    return [tail, ...arrow, words];
  }));
};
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
const drawNotes = () => { for (const { note, h } of notes) set(note, `${t("labPlinth")} · ${metres(h)} ${unitM}`); };
drawNotes();

// The grid as a measure (owner, 2026-12-27): the mouse over the walk reads its place in metres
// along the floor and up from it; a drag reads the distance, run and rise; Shift snaps to the
// grid's 20 cm crossings. A press on the game's own layers (the reach ring) is the game's, not ours.
const measureSvg = get("measure") as unknown as SVGSVGElement;
const measureRead = get("measure-read");
const scale = () => { const o = origin(); return createRoomScale({ left: o.x + ROOM.x, floor: o.y + ROOM.floor, pxPerMetre: pxPerMetre() }); };
type DocPoint = { x: number; y: number };
let pointer: DocPoint | null = null, from: DocPoint | null = null, to: DocPoint | null = null, dragging = false;
const inRoom = (e: Event) => !reading && e.target instanceof Element && !!e.target.closest("#mw-content-text");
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
    measureRead.querySelector("b")!.textContent = `${s.metres(m.distance)} ${unitM}`;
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
  // With the glove on, the mouse is the glove's (its own readout, below).
  pointer = !glove?.worn() && (inRoom(e) || dragging) ? docPoint(e) : null;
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

// The owner's verdicts (2026-12-27): each check passed or failed, each question answered yes or
// no, by a click; carried in the lab's own URL (`results=words.1:y`), with nothing saved (rule 6).
type Verdict = "y" | "n";
const results = new Map<string, Verdict>();
for (const pair of (params.get("results") ?? "").split(",")) {
  const [id, v] = pair.split(":");
  const [sectionId, n] = (id ?? "").split(".");
  const c = CHAMBERS.find((x) => x.id === sectionId);
  if (c && Number(n) >= 1 && Number(n) <= c.checks.length && (v === "y" || v === "n")) results.set(`${sectionId}.${Number(n)}`, v);
}
const resultsParam = () => [...results].map(([k, v]) => `${k}:${v}`).join(",");
const verdictOf = (c: Section, i: number) => results.get(`${c.id}.${i + 1}`);
const sectionVerdict = (c: Section): "pass" | "fail" | null => {
  const ks = checksOf(c), vs = ks.map((_, i) => verdictOf(c, i));
  if (ks.some((k, i) => !k.question && vs[i] === "n")) return "fail";
  return vs.every((v) => v !== undefined) ? "pass" : null;
};
const judgedIn = (c: Section) => checksOf(c).filter((_, i) => verdictOf(c, i) !== undefined).length;

// The readings (owner, 2026-12-27: "the report writes itself"): each section keeps its own, from
// what the game reports every frame while Jay is in it.
// Each section knows its specimens' boxes (what a piece first seen inside one came from) and its
// words per script before anything breaks (owner, 2026-12-29: each check reads its own target).
const sectionOf = (id: ChamberId) => {
  const els = reading ? [] : [...get("arena").querySelectorAll<HTMLElement>(`.specimen[data-specimen][data-room="${id}"]`)];
  const boxes: Record<string, ReadingBox> = {};
  for (const e of els) {
    const r = e.getBoundingClientRect();
    boxes[e.dataset.specimen!] = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  }
  const i = CHAMBERS.findIndex((c) => c.id === id);
  // Its stretch of the walk, as sectionAt reads it: the first and last rooms run on to the page's ends.
  const span = { left: i === 0 ? -Infinity : sectionX(i), right: i === CHAMBERS.length - 1 ? Infinity : sectionX(i + 1) };
  return { boxes, span, words: wordsByScript(els.map((e) => e.textContent ?? ""), document.documentElement.lang) };
};
/** Where the lab first saw each prop, document x: the room it belongs to (owner, 2026-12-29: readings reset per room). */
const origins = new Map<string, number>();
const originOf = (obj: string, x: number) => { let o = origins.get(obj); if (o === undefined) { o = x; origins.set(obj, o); } return o; };
const recorders = new Map<ChamberId, ReturnType<typeof createReadings>>(CHAMBERS.map((c) => [c.id, createReadings(sectionOf(c.id))]));
for (const [id, r] of decodeReadings(params.get("reads") ?? "")) recorders.get(id as ChamberId)?.seed(r);
// Each specimen's own readings ride beside them (`targets=`).
for (const [id, targets] of decodeTargets(params.get("targets") ?? "")) {
  const rec = recorders.get(id as ChamberId);
  if (rec) rec.seed({ ...rec.value(), targets });
}
// The last five tries and the last jump's trace ride beside them (`tries=`), across a reset too.
for (const [id, k] of decodeTries(params.get("tries") ?? "")) {
  const rec = recorders.get(id as ChamberId);
  if (rec) { const { trace, ...tries } = k; rec.seed({ ...rec.value(), tries, jumpTrace: trace }); }
}
const readsParam = () => encodeReadings(new Map([...recorders].map(([id, r]) => [id, r.value()])));
const triesParam = () => encodeTries(new Map([...recorders].map(([id, r]) => [id, r.value()])));
const targetsParam = () => encodeTargets(new Map([...recorders].map(([id, r]) => [id, r.value()])));
// What sections measured under other settings: kept as their own sets, in the URL too (`earlier=`).
let earlier: Earlier[] = decodeEarlier(params.get("earlier") ?? "");
const earlierParam = () => encodeEarlier(earlier);
/** The lab's own clock: one step of the game, s (its readings count game time, not the screen's). */
const STEP_S = 1 / 60;
const readingsOf = (c: Section): Readings => recorders.get(c.id)!.value();
const ms = (px: number) => `${metres(px)} ${t("labUnitSpeed")}`;
/** A blow, kg·px/s, in the lab's metre: kg·m/s (so blow ÷ mass reads as the speed beside it). */
const blowText = (j: number) => `${(j / pxPerMetre()).toFixed(3)} ${t("labUnitImpulse")}`;
/** What the fastest piece weighed and the blow that freed it (physics preview), after its speed. */
const pieceText = (r: Readings) => {
  const parts = [...(r.pieceMass !== null ? [`${r.pieceMass.toPrecision(2)} kg`] : []), ...(r.pieceStruck !== null ? [`${t("labReadStruck")} ${blowText(r.pieceStruck)}`] : [])];
  return parts.length ? ` (${parts.join(", ")})` : "";
};
/** A check's reading; with `of`, of those specimens only (owner, 2026-12-29: its own target). */
const readingText = (id: ReadingId, r: Readings, of: Group | null = null): string | null => {
  const g = of ? groupOf(r, of) : null;
  switch (id) {
    case "topSpeed": return r.topSpeed > 0 ? ms(r.topSpeed) : null;
    case "pushSpeed": return r.pushSpeed === null ? null : ms(r.pushSpeed);
    case "pushJitter": return r.pushJitter === null ? null : ms(r.pushJitter);
    case "jump": return r.jump === null ? null : `${metres(r.jump)} ${unitM}`;
    case "airJump": return r.airJump === null ? (r.airEarly > 0 ? tn("labAirEarly", r.airEarly) : null) : `${metres(r.airJump)} ${unitM}${r.airEarly > 0 ? ` (${tn("labAirEarly", r.airEarly)})` : ""}`;
    case "fall": return r.fall === null ? null : `${metres(r.fall)} ${unitM}`;
    case "landing": return r.landing === null ? null : ms(r.landing);
    case "pieceSpeed": return g ? (g.speed > 0 ? ms(g.speed) : null) : r.pieceSpeed > 0 ? `${ms(r.pieceSpeed)}${pieceText(r)}` : null;
    case "freed": return String(r.freed);
    case "refused": return String(r.refused);
    case "fpsLow": return r.fpsLow === null ? null : `${r.fpsLow} fps`;
    case "crouchH": return r.crouchH === null ? null : `${metres(r.crouchH)} ${unitM}`;
    case "wallSlide": return r.wallSlide > 0 ? ms(r.wallSlide) : null;
    case "wallKick": return r.wallKick === null ? null : `${metres(r.wallKick)} ${unitM}`;
    case "hang": return r.hang === null ? null : `${r.hang.toFixed(2)} s`;
    case "swing": return r.swing > 0 ? `${Math.round((r.swing * 180) / Math.PI)}°` : null;
    case "settle": return r.settle === null ? null : `${r.settle.toFixed(1)} s`;
    case "unhooked": return String(r.unhooked);
    case "hangDormant": return r.hangBodiesAfter === null ? null : tn("labHangBodies", r.hangBodiesBefore ?? "?", r.hangBodiesAfter);
    case "hangWake": return r.hangAngle === null ? null : tn("labHangWake", r.hangPivot === null ? "?" : r.hangPivot.toFixed(1), ((r.hangAngle * 180) / Math.PI).toFixed(1));
    case "landingFreed": return r.landingFreed === null ? null : String(r.landingFreed);
    case "dropFreed": return r.dropFreed === null ? null : `${r.dropFreed}${r.tries.drop.length > 1 ? ` (${t("labTries")} ${r.tries.drop.join(", ")})` : ""}`;
    case "moved": return `${metres(g ? g.moved : r.moved)} ${unitM}`;
    case "strained": return String(r.strained);
    case "pieces": return g ? (g.touched || g.pieces > 0 ? String(g.pieces) : null) : null;
    case "carrySpeed": return r.carrySpeed > 0 ? `${ms(r.carrySpeed)}${r.carryKg === null ? "" : ` (${tn("labCarryKg", Math.round(r.carryKg))})`}` : null;
    case "carryJump": return r.carryJump === null ? null : `${metres(r.carryJump)} ${unitM}`;
    case "hitFreed": return g && g.hitFreed !== null ? String(g.hitFreed) : null;
    case "split": {
      const sp = g?.split;
      return sp ? tn("labSplitAt", Math.round(sp.at * 100), Math.round(Math.min(1, Math.max(0, sp.boot)) * 100)) : null;
    }
    case "scripts": {
      const sc = r.scripts;
      if (sc.latin.n + sc.arabic.n + sc.cjk.n === 0) return null;
      const words = (k: "latin" | "arabic" | "cjk") => k !== "latin" && r.words ? `, ${tn("labScriptWords", r.words[k])}` : "";
      return (["latin", "arabic", "cjk"] as const).map((k) => `${t(`labScript_${k}`)} ${sc[k].n}${sc[k].min === null ? "" : ` (${tn("labScriptSmallest", sc[k].min)}${words(k)})`}`).join(", ");
    }
  }
};
/** Everything a section measured, its checks' readings or not: the report's stats line, when there is one. */
const ALL_READINGS: ReadingId[] = ["topSpeed", "jump", "airJump", "fall", "landing", "pieceSpeed", "freed", "refused", "fpsLow",
  "crouchH", "wallSlide", "wallKick", "hang", "swing", "settle", "unhooked", "hangDormant", "hangWake", "landingFreed", "dropFreed", "moved", "strained", "scripts", "pushSpeed", "pushJitter"];
/** Where the lowest frame rate's time went, per frame (P2 exit 3): the solver, the rest of the game, and the browser and the page. */
const worstTime = (w: { solver?: number; game?: number; lab?: number; interval?: number }) => {
  if (w.solver === undefined || w.game === undefined || w.lab === undefined || w.interval === undefined) return null;
  const ms = (n: number) => n.toFixed(1);
  return tn("labReportWorstTime", ms(w.interval), ms(w.solver), ms(Math.max(0, w.game - w.solver)), ms(w.lab), ms(Math.max(0, w.interval - w.game - w.lab)));
};
const readingParts = (r: Readings): string[] => {
  const parts = ALL_READINGS.flatMap((id) => {
    const v = readingText(id, r);
    return v === null || (id === "freed" && r.freed === 0) || (id === "refused" && r.refused === 0) || (id === "unhooked" && r.unhooked === 0) || (id === "moved" && r.moved === 0) || (id === "strained" && r.strained === 0) ? [] : [`${t(`labRead_${id}`)} ${v}`];
  });
  if (r.jumps > 1) parts.push(tn("labReportJumps", r.jumps));
  // The instruments behind the stats (owner, 2026-12-29: the same counters the rooms use).
  if (r.peakBodies > 0) parts.push(`${t("labReportPeakBodies")} ${r.peakBodies} (${r.peakAsleep} ${t("labMeter_asleep")})`);
  if (r.peakLive > 0) parts.push(tn("labReportLive", r.peakLive, MAX_LIVE));
  if (r.dormantN > 0) parts.push(tn("labReportDormant", r.dormantN, (r.dormantMean ?? 0).toFixed(1), (r.dormantMax ?? 0).toFixed(1)));
  if (r.worst) parts.push(tn("labReportWorst", r.fpsLow ?? 0, r.worst.bodies, r.worst.awake, r.worst.asleep, r.worst.touching, r.worst.contacts, r.worst.joints));
  if (r.worst) { const w = worstTime(r.worst); if (w) parts.push(w); }
  return parts;
};
const measuredLine = (c: Section): string[] => {
  const parts = readingParts(readingsOf(c));
  const head = `   ${t("labReportMeasured")}${withText(measuredWith)}`;
  const trace = traceLine(readingsOf(c));
  return [parts.length ? `${head}: ${parts.join(" · ")}` : `${head}: ${t("labReportNothing")}`, ...(trace ? [trace] : []),
    ...earlier.filter((e) => e.section === c.id).map((e) => `   ${t("labReportEarlier")}${withText(e.with) || ` (${t("labReportShippedAll")})`}: ${readingParts(e.r).join(" · ")}`)];
};
/** " (with Jump speed 700 px/s, Height 2.00 m)", or nothing with every setting as shipped. */
const withText = (wth: readonly [string, string][]) => wth.length ? ` (${t("labReportWith")} ${wth.map(([id, v]) => `${settingName(id)} ${valueName(id, v)}`).join(", ")})` : "";
const readingsLine = (c: Section, i: number) => {
  const k = checksOf(c)[i]!, r = readingsOf(c);
  const label = (id: ReadingId) => `${t(`labRead_${id}`)}${k.of ? ` (${t(k.of.label)})` : ""}`;
  const parts = k.readings.map((id) => `${label(id)} ${readingText(id, r, k.of) ?? t("labNoReading")}`);
  // A comparison shows both sides.
  if (k.rule?.kind === "less") parts.push(`${t("labRead_pieceSpeed")} (${t(k.rule.than.label)}) ${readingText("pieceSpeed", r, k.rule.than) ?? t("labNoReading")}`);
  // Every try, not only the last (part 3): one lucky jump doesn't hide four short ones.
  if (k.readings.includes("jump") && r.tries.jump.length > 1) parts.push(`${t("labTries")} ${r.tries.jump.map((n) => metres(n)).join(", ")} ${unitM}`);
  if (k.readings.includes("airJump") && r.tries.airJump.length > 1) parts.push(`${t("labTries")} ${r.tries.airJump.map((n) => metres(n)).join(", ")} ${unitM}`);
  const s = suggestionText(c, i);
  return [...parts, ...(s ? [s] : [])].join(" · ");
};
/** What the lab suggests for a check, from its reading: "suggests ✓ (1.84 m of 1.87 m, −2%)". The owner still judges. */
const suggestionOf = (c: Section, i: number) => {
  const rule = checksOf(c)[i]!.rule;
  return rule ? suggest(rule, readingsOf(c), expectedPx(tuningNow())) : null;
};
const suggestionText = (c: Section, i: number): string | null => {
  const rule = checksOf(c)[i]!.rule, s = suggestionOf(c, i);
  if (!rule || !s) return null;
  // A reading that can't decide says so (owner, 2026-12-29: never a pass on 0 or on two the same).
  if (s.verdict === null) return s.inconclusive ? `${t("labSuggests")} ? (${t(s.inconclusive === "zero" ? "labInconclusiveZero" : "labInconclusiveSame")})` : null;
  const mark = s.verdict === "y" ? "✓" : "✗";
  let how = "";
  if (rule.kind === "near" && s.measured !== undefined && s.expected !== undefined && s.delta !== undefined) {
    const v = rule.reading === "jump" ? (n: number) => `${metres(n)} ${unitM}` : ms;
    const pct = Math.round(s.delta * 100);
    how = ` (${tn("labSuggestOf", v(s.measured), v(s.expected))}, ${pct > 0 ? "+" : pct < 0 ? "−" : "±"}${Math.abs(pct)}%)`;
  }
  if (rule.kind === "atMost" && s.measured !== undefined && s.expected !== undefined) {
    const deg = (n: number) => `${Math.round((n * 180) / Math.PI)}°`;
    how = ` (${tn("labSuggestOf", deg(s.measured), deg(s.expected))})`;
  }
  return `${t("labSuggests")} ${mark}${how}`;
};
/** The last jump's trace: his height every 0.1 s, in metres. */
const traceLine = (r: Readings): string | null =>
  r.jumpTrace.length < 2 ? null : `   ${t("labReportTrace")}: ${r.jumpTrace.map((n) => metres(Math.max(0, n))).join(" ")} ${unitM}`;
/** A check's text, with the values the settings in use say it should read. */
const checkText = (c: Section, i: number) => {
  const k = checksOf(c)[i]!;
  return k.quotes.length ? tn(k.key, ...k.quotes.map((q) => expected(q, tuningNow(), pxPerMetre()))) : t(k.key);
};

// A fresh document is the reset: no live bodies, claims, masks or pending Store operations
// survive, and nothing is saved. Jay starts at the section asked for.
const go = (to: { chamber: ChamberId } | { article: true }) => {
  game()?.dismiss();
  const url = new URL(location.href);
  url.search = "chamber" in to ? `?chamber=${to.chamber}` : "?article=1";
  if (resultsParam()) url.searchParams.set("results", resultsParam());
  for (const [k, v] of Object.entries(settings.params())) if (v) url.searchParams.set(k, v);
  // The flags and what each section measured go along (the report keeps them): a reset is a fresh
  // document, not a fresh sheet.
  const flagged = glove?.param() ?? params.get("flags") ?? "";
  if (flagged) url.searchParams.set("flags", flagged);
  if (readsParam()) url.searchParams.set("reads", readsParam());
  if (earlierParam()) url.searchParams.set("earlier", earlierParam());
  if (triesParam()) url.searchParams.set("tries", triesParam());
  if (targetsParam()) url.searchParams.set("targets", targetsParam());
  location.assign(url.href);
};
let here = startIndex;
const hereSection = () => CHAMBERS[here]!;
get("article-link").addEventListener("click", (e) => { e.preventDefault(); go({ article: true }); });
const reset = get<HTMLButtonElement>("reset");
reset.textContent = `↺ ${t(reading ? "labResetArticle" : "labReset")}`;
reset.addEventListener("click", () => go(reading ? { article: true } : { chamber: hereSection().id }));

// The section list (draft 1): every section by name, with its verdict once its checks are judged.
const marks = new Map<ChamberId, { li: HTMLLIElement; v: HTMLSpanElement }>();
for (const [i, c] of CHAMBERS.entries()) {
  const li = make("li");
  const b = make("button");
  b.type = "button";
  const v = make("span", "v");
  b.append(make("span", "n", roomNumber(i)), make("span", "name", t(c.title)), v);
  b.addEventListener("click", () => go({ chamber: c.id }));
  li.append(b);
  get("rooms").append(li);
  marks.set(c.id, { li, v });
}

// The checks, written on each section's sky (owner, 2026-12-27): the next thing to do, then each
// check with its reading and two words to click. The same verdicts fill the test sheet.
type Row = { pass: HTMLButtonElement; fail: HTMLButtonElement; reading: HTMLElement; text: HTMLElement; li: HTMLElement };
const skyRows = new Map<ChamberId, { method: HTMLElement; tally: HTMLElement; rows: Row[] }>();
const verdictButtons = (c: Section, i: number) => {
  const q = checksOf(c)[i]!.question;
  const pass = button("j pass", t(q ? "labYes" : "labPass"), () => judge(c, i, "y"));
  const fail = button("j fail", t(q ? "labNo" : "labFail"), () => judge(c, i, "n"));
  return { pass, fail };
};
if (!reading) {
  for (const [i, c] of CHAMBERS.entries()) {
    const note = make("div", "skylist");
    note.dataset.section = c.id;
    // Its left edge: placeSkyNotes, below.
    note.style.top = "104px";
    const method = make("p", "sky-method");
    const head = make("h4");
    const tally = make("small");
    head.append(make("span", undefined, `${roomNumber(i)} · ${t(c.title)}`), tally);
    const ol = make("ol");
    const rows: Row[] = checksOf(c).map((k, n) => {
      const li = make("li");
      if (k.question) li.classList.add("question");
      const text = make("span", "t");
      const r = make("span", "r");
      const { pass, fail } = verdictButtons(c, n);
      li.append(make("span", "n", `${i + 1}.${n + 1}`), text, r, pass, fail);
      ol.append(li);
      return { pass, fail, reading: r, text, li };
    });
    note.append(method, head, ol);
    get("sky-notes").append(note);
    skyRows.set(c.id, { method, tally, rows });
  }
}
// The clip starts where the section list ends (lab.css: .sky-clip).
const SKY_CLIP_LEFT = 210;
// Each list follows the camera across its section (owner, 2026-12-27): it starts just past its
// beacon, then keeps its place on screen as he walks on, and stops at the next beacon.
const SKY_LIST_W = 400, SKY_PAST_BEACON = 110, SKY_FROM_SCREEN_LEFT = 140, SKY_BEFORE_NEXT = 60;
const skyListLeft = (i: number, scroll: number): number => {
  const start = sectionX(i) + SKY_PAST_BEACON;
  const end = (i + 1 < CHAMBERS.length ? sectionX(i + 1) : walkWidth(CHAMBERS.length)) - SKY_BEFORE_NEXT - SKY_LIST_W;
  return Math.max(start, Math.min(end, scroll + SKY_CLIP_LEFT + SKY_FROM_SCREEN_LEFT));
};
const placeSkyNotes = () => {
  get("sky-notes").style.transform = `translate(${-scrollX - SKY_CLIP_LEFT}px, ${-scrollY}px)`;
  for (const [i, el] of [...get("sky-notes").children].entries()) (el as HTMLElement).style.left = `${skyListLeft(i, scrollX)}px`;
};
window.addEventListener("scroll", () => { placeSkyNotes(); drawMeasure(); }, { passive: true });
placeSkyNotes();

// The glass pocket (owner, 2026-12-27): collapsed to its lip while he walks, or open on the test
// sheet for the section he's in. Its Settings tab slides that sheet out onto the tray.
const pocket = get("pocket");
const toggle = get<HTMLButtonElement>("pocket-toggle");
// Pulled out, the glass unrolls down from its lip; put away, it rolls back up into it (owner,
// 2026-12-27: "animation when the pull down and pull away"). Not with reduced motion.
const SLIDE_MS = 260;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const LIP = "inset(0px 0px calc(100% - 76px) calc(100% - 250px) round 12px)", WHOLE = "inset(0px 0px 0px 0px round 18px)";
let pocketSlide: Animation | null = null;
const setPocket = (open: boolean, animate = true) => {
  pocketSlide?.cancel();
  pocketSlide = null;
  const was = pocket.dataset.state === "open";
  const apply = () => {
    pocket.dataset.state = open ? "open" : "collapsed";
    toggle.setAttribute("aria-expanded", String(open));
    set(toggle, `${t(open ? "labPutAway" : "labPullOut")} ${open ? "⌃" : "⌄"}`);
  };
  if (!animate || calm() || was === open || pocket.hidden) { apply(); return; }
  if (open) {
    apply();
    pocketSlide = pocket.animate([{ clipPath: LIP }, { clipPath: WHOLE }], { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.2,1)" });
  } else {
    // Rolled up while still open, then folded to the lip.
    const slide = pocket.animate([{ clipPath: WHOLE }, { clipPath: LIP }], { duration: SLIDE_MS * 0.85, easing: "cubic-bezier(.5,0,.8,.4)" });
    pocketSlide = slide;
    slide.onfinish = () => { if (pocketSlide === slide) { pocketSlide = null; apply(); } };
  }
};
toggle.addEventListener("click", () => { setPocket(pocket.dataset.state !== "open"); toggle.blur(); });
get("tab-tests").addEventListener("click", () => { openTray(false); setPocket(true); get("tab-tests").blur(); });
pocket.hidden = reading;
setPocket(false, false);
const viewHere = get<HTMLButtonElement>("view-here"), viewAll = get<HTMLButtonElement>("view-all");
const setView = (all: boolean) => {
  get("sheet-here").hidden = all;
  get("sheet-all").hidden = !all;
  viewHere.setAttribute("aria-pressed", String(!all));
  viewAll.setAttribute("aria-pressed", String(all));
  drawChecks();
};
viewHere.addEventListener("click", () => { setView(false); viewHere.blur(); });
viewAll.addEventListener("click", () => { setView(true); viewAll.blur(); });

const sheetRows: Row[] = [];
const drawSheet = () => {
  const c = hereSection(), i = here;
  set(get("sheet-no"), tn("labSheetNo", roomNumber(i), CHAMBERS.length));
  set(get("sheet-title"), t(c.title));
  set(get("sheet-num"), roomNumber(i));
  const build = browser.runtime.getManifest().version_name ?? browser.runtime.getManifest().version;
  set(get("sheet-meta"), `${build} · ${__PHYSICS_PREVIEW__ ? "preview" : "p1"} · ${settings.value("height")} ${unitM}`);
  set(get("sheet-hyp"), t(hypothesisOf(c)));
  const ks = checksOf(c);
  const method = get("sheet-method");
  if (method.dataset.section !== c.id) {
    method.dataset.section = c.id;
    method.replaceChildren(...ks.map((k) => make("li", undefined, t(k.hint))));
    const body = get("sheet-checks");
    body.replaceChildren();
    sheetRows.length = 0;
    for (const [n, k] of ks.entries()) {
      const tr = make("tr");
      if (k.question) tr.classList.add("question");
      const text = make("span", "t"), r = make("small", "r");
      const td = make("td");
      td.append(text, r);
      const { pass, fail } = verdictButtons(c, n);
      const a = make("td"), b = make("td");
      a.append(pass);
      b.append(fail);
      tr.append(make("td", "n", `${i + 1}.${n + 1}`), td, a, b);
      body.append(tr);
      sheetRows.push({ pass, fail, reading: r, text, li: tr });
    }
  }
  // Every reading the section's checks take, live.
  // Each reading once, of the specimens its check names (part 4): the paragraph's fastest piece isn't the lone words'.
  const seen = new Map<string, { id: ReadingId; of: Group | null }>();
  for (const k of ks) for (const id of k.readings) seen.set(`${id}|${k.of?.label ?? ""}`, { id, of: k.of });
  const shown = seen.size ? [...seen.values()] : (["topSpeed", "freed", "fpsLow"] as const).map((id) => ({ id, of: null }));
  const dl = get("sheet-readings");
  const r = readingsOf(c);
  if (dl.dataset.section !== c.id) {
    dl.dataset.section = c.id;
    dl.replaceChildren(...shown.flatMap(({ id, of }) => [make("dt", undefined, `${t(`labRead_${id}`)}${of ? ` (${t(of.label)})` : ""}`), make("dd")]));
  }
  for (const [n, { id, of }] of shown.entries()) set(dl.children[n * 2 + 1] as HTMLElement, readingText(id, r, of) ?? t("labNoReading"));
  // The glove's flags in this section (owner, 2026-12-27), each with its note.
  // Red: a bug; yellow: not happy. Each with its scene, and × to take it away.
  const items = glove?.items(c.id) ?? [];
  const ol = get("sheet-flags"), key = `${c.id}|${items.map((f) => `${f.i}${f.level}${f.text}${f.scene}`).join("\n")}`;
  if (ol.dataset.key !== key) {
    ol.dataset.key = key;
    ol.replaceChildren(...(items.length ? items.map((f) => {
      const li = make("li", `flag ${f.level}`);
      const x = button("x", "×", () => glove?.remove(f.i));
      x.title = t("labFlagRemove");
      li.append(make("i", "dot"), make("span", "line", f.text), x);
      if (f.scene) li.append(make("small", "scene", f.scene));
      return li;
    }) : [make("li", "none", t("labNoFlags"))]));
  }
};
const drawAll = () => {
  const list = get("all-tests");
  list.replaceChildren(...CHAMBERS.map((c, i) => {
    const li = make("li");
    const v = sectionVerdict(c);
    li.append(make("b", undefined, `${roomNumber(i)} · ${t(c.title)}`), make("span", `v${v ? ` ${v}` : ""}`, `${judgedIn(c)} / ${c.checks.length}`));
    return li;
  }));
};
const paint = (row: Row, c: Section, n: number) => {
  const v = verdictOf(c, n);
  row.pass.setAttribute("aria-pressed", String(v === "y"));
  row.fail.setAttribute("aria-pressed", String(v === "n"));
  row.li.classList.toggle("done", v !== undefined);
  set(row.text, checkText(c, n));
  const line = readingsLine(c, n);
  set(row.reading, line);
};
/**
 * Windows cut in the pocket's glass over each check box (owner, 2026-12-27): the paper
 * shows through untinted. A mask on the glass (the lip's notch kept), and a lit edge
 * round each cut; redrawn when the sheet scrolls, the pocket opens or the page resizes.
 */
const CUT_PAD = 3, CUT_R = 4;
const glassFront = pocket.querySelector<HTMLElement>(".front")!;
let cutQueued = false;
// Rewritten only when the cut changes: the checks redraw ten times a second, and each new mask
// repainted the glass; closed, the pocket isn't measured at all (owner, 2026-12-27: a slow lab).
let cutNow = "";
const cutGlass = () => {
  cutQueued = false;
  const g = pocket.dataset.state === "open" ? glassFront.getBoundingClientRect() : null;
  if (!g || g.width < 1 || g.height < 1) {
    if (cutNow) { pocket.style.removeProperty("--cut"); pocket.style.removeProperty("--rims"); cutNow = ""; }
    return;
  }
  const W = Math.round(g.width), H = Math.round(g.height);
  const holes: string[] = [], rims: string[] = [];
  for (const box of pocket.querySelectorAll<HTMLElement>(".checks-table .j")) {
    const b = box.getBoundingClientRect();
    const x = b.left - g.left - CUT_PAD, y = b.top - g.top - CUT_PAD, w = b.width + 2 * CUT_PAD, h = b.height + 2 * CUT_PAD;
    if (b.width < 1 || y + h < 0 || y > H || x + w < 0 || x > W) continue;
    const r = (n: number) => n.toFixed(1);
    // A rounded rectangle as a sub-path, drawn the other way round so it punches out of the glass.
    holes.push(`M${r(x + CUT_R)} ${r(y)}h${r(w - 2 * CUT_R)}a${CUT_R} ${CUT_R} 0 0 1 ${CUT_R} ${CUT_R}v${r(h - 2 * CUT_R)}a${CUT_R} ${CUT_R} 0 0 1 -${CUT_R} ${CUT_R}h-${r(w - 2 * CUT_R)}a${CUT_R} ${CUT_R} 0 0 1 -${CUT_R} -${CUT_R}v-${r(h - 2 * CUT_R)}a${CUT_R} ${CUT_R} 0 0 1 ${CUT_R} -${CUT_R}z`);
    rims.push(`<rect x='${r(x - 0.5)}' y='${r(y - 0.5)}' width='${r(w + 1)}' height='${r(h + 1)}' rx='${CUT_R + 0.5}' fill='none' stroke='url(%23e)' stroke-width='1.2'/>`);
  }
  const svg = (body: string) => `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'>${body}</svg>") 0 0/100% 100% no-repeat`;
  const notch = `M${W / 2 - 29.5} 0a29.5 29.5 0 0 0 59 0z`;
  const key = `${W}x${H}${holes.join("")}`;
  if (key === cutNow) return;
  cutNow = key;
  pocket.style.setProperty("--cut", svg(`<path fill-rule='evenodd' fill='%23000' d='M0 0H${W}V${H}H0z${notch}${holes.join("")}'/>`));
  // The cut edge: lit along the bottom, where the moon would catch it; dark along the top.
  pocket.style.setProperty("--rims", svg(`<defs><linearGradient id='e' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='%23141c28' stop-opacity='.55'/><stop offset='1' stop-color='%23f2f8ff' stop-opacity='.8'/></linearGradient></defs>${rims.join("")}`));
};
const queueCut = () => {
  if (cutQueued) return;
  cutQueued = true;
  requestAnimationFrame(cutGlass);
};
window.addEventListener("resize", queueCut);
pocket.addEventListener("scroll", queueCut, { capture: true, passive: true });
pocket.addEventListener("transitionend", queueCut);
new ResizeObserver(queueCut).observe(glassFront);
new MutationObserver(queueCut).observe(pocket, { attributes: true, attributeFilter: ["data-state"] });

const drawChecks = () => {
  queueCut();
  for (const c of CHAMBERS) {
    const v = sectionVerdict(c), m = marks.get(c.id)!;
    m.v.className = `v${v ? ` ${v}` : ""}`;
    m.v.textContent = v === "pass" ? "✓" : v === "fail" ? "✗" : judgedIn(c) ? "·" : "";
    m.li.classList.toggle("here", !reading && c === hereSection());
    const sky = skyRows.get(c.id);
    if (!sky) continue;
    const ks = checksOf(c);
    const next = ks.findIndex((_, n) => verdictOf(c, n) === undefined);
    set(sky.method, t(ks[next < 0 ? ks.length - 1 : next]!.hint));
    const pass = ks.filter((k, n) => !k.question && verdictOf(c, n) === "y").length;
    set(sky.tally, `${judgedIn(c)} / ${ks.length}${pass ? ` · ${pass} ${t("labPass").toLowerCase()}` : ""}`);
    for (const [n, row] of sky.rows.entries()) { paint(row, c, n); row.li.classList.toggle("now", n === next); }
  }
  const done = CHAMBERS.filter((c) => sectionVerdict(c)).length;
  set(get("rooms-done"), tn("labRoomsDone", done, CHAMBERS.length));
  if (reading) return;
  drawSheet();
  for (const [n, row] of sheetRows.entries()) paint(row, hereSection(), n);
  if (!get("sheet-all").hidden) drawAll();
  const c = hereSection(), ks = checksOf(c);
  const passN = ks.filter((k, n) => !k.question && verdictOf(c, n) === "y").length;
  const failN = ks.filter((k, n) => !k.question && verdictOf(c, n) === "n").length;
  set(get("tally"), tn("labTally", judgedIn(c), ks.length, passN, failN));
  // The paper's head, all that shows above the lip when the pocket is collapsed.
  (document.querySelector(".sheet-top") as HTMLElement).dataset.tally = tn("labJudged", judgedIn(c), ks.length);
};
const judge = (c: Section, i: number, v: Verdict) => {
  const key = `${c.id}.${i + 1}`;
  if (results.get(key) === v) results.delete(key); else results.set(key, v);
  writeUrl();
  drawChecks();
};

/** Every section's counters together: sums, peaks, the lowest frame rate and the solver then. */
const statsOf = (rs: readonly Readings[]) => {
  let worst: (NonNullable<Readings["worst"]> & { fps: number }) | null = null, fpsLow: number | null = null, dormantSum = 0;
  for (const r of rs) if (r.fpsLow !== null && (fpsLow === null || r.fpsLow < fpsLow)) { fpsLow = r.fpsLow; worst = r.worst ? { ...r.worst, fps: r.fpsLow } : null; }
  for (const r of rs) dormantSum += (r.dormantMean ?? 0) * r.dormantN;
  const dormantN = rs.reduce((n, r) => n + r.dormantN, 0);
  return {
    freed: rs.reduce((n, r) => n + r.freed, 0), fpsLow, worst,
    frameMs: Math.max(0, ...rs.map((r) => r.frameMs)),
    bodies: Math.max(0, ...rs.map((r) => r.peakBodies)), asleep: Math.max(0, ...rs.map((r) => r.peakAsleep)), live: Math.max(0, ...rs.map((r) => r.peakLive)),
    dormantN, dormantMean: dormantN ? dormantSum / dormantN : 0, dormantMax: Math.max(0, ...rs.map((r) => r.dormantMax ?? 0)),
  };
};
// The report: every verdict with its readings, the settings in use and the proposed defaults.
const report = get<HTMLButtonElement>("report");
report.addEventListener("click", () => {
  const build = browser.runtime.getManifest().version_name ?? browser.runtime.getManifest().version;
  const lines = CHAMBERS.flatMap((c, i) => [`${roomNumber(i)} ${t(c.title)}`, ...checksOf(c).map((k, n) => {
    const v = verdictOf(c, n);
    const mark = k.question ? "?" : v === "y" ? "✓" : v === "n" ? "✗" : "·";
    const answer = k.question ? (v ? `: ${t(v === "y" ? "labYes" : "labNo").toLowerCase()} ${t("labReportQuestion")}` : ` (${t("labNotTried")})`) : v ? "" : ` (${t("labNotTried")})`;
    const reads = k.readings.length ? ` — ${readingsLine(c, n)}` : "";
    return `   ${mark} ${checkText(c, n)}${answer}${reads}`;
  }), ...measuredLine(c), ...(glove?.lines(c.id) ?? []).map((l) => `   ${l}`)]);
  // Settings: every one, the value in use, and what ships where it differs.
  const inUse = settings.defs.map((d) => {
    const now = settings.value(d.id), ship = settings.shipped(d.id);
    return `   ${settingName(d.id)}: ${valueName(d.id, now)}${now !== ship ? ` (${t("labReportShipped")} ${valueName(d.id, ship)})` : ""}`;
  });
  const proposed = settings.changes().map((c) => `   ${settingName(c.id)}: ${valueName(c.id, c.from)} → ${valueName(c.id, c.to)}`);
  const extra = [...(inUse.length ? [t("labReportSettings"), ...inUse] : []), ...(proposed.length ? [t("labReportDefaults"), ...proposed] : [])];
  const flagCount = glove?.count() ?? 0;
  const all = statsOf([...recorders.values()].map((r) => r.value()));
  const stats = [
    t("labReportStats"),
    `   ${tn("labReportFlagCount", flagCount)}`,
    // The same counters the sections use (owner, 2026-12-29: "0 bodies" beside 214 freed pieces):
    // summed or the worst over every section, carried in the URL across a reset like them. The
    // meter's own peaks, since this document opened, follow.
    `   ${t("labRead_freed")} ${all.freed} · ${t("labRead_fpsLow")} ${all.fpsLow ?? t("labNoReading")} · ${t("labMeter_frame")} ${all.frameMs.toFixed(1)} ms`,
    `   ${t("labReportPeak")}: ${all.bodies} ${t("labMeter_bodies")} · ${all.asleep} ${t("labMeter_asleep")} · ${tn("labReportLive", all.live, MAX_LIVE)}${all.live > MAX_LIVE ? ` ${t("labReportOverCap")}` : ""}`,
    ...(all.dormantN > 0 ? [`   ${tn("labReportDormant", all.dormantN, all.dormantMean.toFixed(1), all.dormantMax.toFixed(1))}`] : []),
    ...(all.worst ? [`   ${tn("labReportWorst", all.worst.fps, all.worst.bodies, all.worst.awake, all.worst.asleep, all.worst.touching, all.worst.contacts, all.worst.joints)}`] : []),
    ...(all.worst && worstTime(all.worst) ? [`   ${worstTime(all.worst)}`] : []),
    `   ${t("labReportSinceOpen")}: ${peak.bodies} ${t("labMeter_bodies")} · ${peak.asleep} ${t("labMeter_asleep")} · ${peak.moving} ${t("labMeter_moving")} · ${peak.words} ${t("labMeter_words")} · ${peak.drawn} ${t("labMeter_drawn")}`,
    `   ${t("labReportScreen")}: ${innerWidth}×${innerHeight} @${devicePixelRatio}×`,
    ...(speedText ? [t("labReportSpeedTest"), ...speedText.split("\n").map((l) => `   ${l}`)] : []),
  ];
  const text = [`${t("labTitle")} · ${build}`, ...lines, ...stats, ...extra].join("\n");
  report.dataset.text = text; // what was copied, for the end-to-end test
  void navigator.clipboard.writeText(text).then(() => {
    report.textContent = t("labCopied");
    window.setTimeout(() => { report.textContent = t("labCopyReport"); }, 1500);
  });
});

// The settings sheet on its tray (owner, 2026-12-27): every value by subject, in groups, the
// shipped value notched on each rail, ◆ to propose the value in use as the new default.
const entryOf = (id: string) => ENTRIES.find((e) => e.id === id)!;
const settingName = (id: string) => t(`labSet_${id}`);
const valueName = (id: string, v: string) => {
  const e = entryOf(id);
  if (id === "cue") return t(`playtestCue_${v}`);
  if (id === "seeBehind") return t(v === "whole" ? "labBehindWhole" : "labBehindHoles");
  if (id === "boxes" || id === "quiet" || id === "bugs" || id === "trails" || id === "tag") return t(v === "on" ? "labOn" : "labOff");
  return shown(e, v, pxPerMetre(), unitM);
};
/** Settings that change what the readings measure: movement, the world, the density, the foes. (Not Jay's height:
 * it only sets the lab's metre, and the readings, kept in px, are shown in the metre in use.) */
const moves = (id: string) => entryOf(id).field !== undefined || id === "density" || id === "bugs";
const measuringWith = (): [string, string][] => settings.defs.flatMap((d) => moves(d.id) && settings.value(d.id) !== settings.shipped(d.id) ? [[d.id, settings.value(d.id)] as [string, string]] : []);
let measuredWith = measuringWith();
const apply = (id: string) => {
  const e = entryOf(id);
  // A setting that moves things changed: what was measured so far becomes its own set, and the readings start again.
  const nowWith = measuringWith();
  if (JSON.stringify(nowWith) !== JSON.stringify(measuredWith)) {
    for (const [section, rec] of recorders) { earlier = archive(earlier, section, measuredWith, rec.value()); rec.reset(); }
    measuredWith = nowWith;
    writeUrl();
  }
  if (e.field) game()?.setTuning?.({ [e.field]: Number(settings.value(id)) });
  if (e.cam) game()?.setCamera?.({ [e.cam]: Number(settings.value(id)) });
  if (id === "density") game()?.setDensity(settings.value(id) as PlatformDensity);
  if (id === "cue") game()?.setCueStyle?.(settings.value("cue") as CueStyle);
  if (id === "quiet") document.documentElement.classList.toggle("quiet", settings.value("quiet") === "on");
  if (id === "bugs") game()?.setTuning?.(foes());
  if (id === "seeBehind") game()?.seeBehind?.(settings.value("seeBehind") === "whole");
  if (id === "trails") drawTrails();
  if (id === "boxes") boxLayer.style.display = settings.value("boxes") === "on" && !reading ? "" : "none";
  if (id === "height") { drawSky(); drawNotes(); drawMeasure(); }
  drawChecks(); // the checks quote the settings in use
};
const tray = get("tray");
let tab = SHEET[0]!.id;
type SetRow = { e: Entry; row: HTMLElement; value: HTMLElement; ship: HTMLElement; mark: HTMLButtonElement; input?: HTMLInputElement; steps?: HTMLButtonElement[]; notch?: HTMLElement };
const setRows: SetRow[] = [];
const tabButtons = SHEET.map((s) => {
  const b = button("itab", t(`labTab_${s.id}`), () => { tab = s.id; drawTray(); });
  b.setAttribute("role", "tab");
  b.dataset.tab = s.id;
  get("set-tabs").append(b);
  return b;
});
const buildTray = () => {
  const s = SHEET.find((x) => x.id === tab)!;
  set(get("set-title"), t(`labTab_${s.id}`));
  set(get("set-groups"), s.groups.map((g) => t(`labGroup_${g.id}`)).join(" · "));
  const cols = get("set-cols");
  cols.replaceChildren();
  setRows.length = 0;
  // Three columns, the groups filled in order.
  const columns = [make("div"), make("div"), make("div")];
  const weight = (g: typeof s.groups[number]) => g.entries.length + 2;
  const total = s.groups.reduce((a, g) => a + weight(g), 0);
  let acc = 0;
  for (const g of s.groups) {
    const col = columns[Math.min(2, Math.floor(acc / (total / 3)))]!;
    acc += weight(g);
    const box = make("div", "grp");
    const h = make("h3");
    h.append(document.createTextNode(t(`labGroup_${g.id}`)), make("small", undefined, String(g.entries.length)));
    box.append(h);
    for (const e of g.entries) {
      const row = make("div", "set");
      row.dataset.setting = e.id;
      const value = make("span", "val"), ship = make("small", "ship"), mark = make("button", "dflt");
      mark.type = "button";
      mark.title = t("labProposeDefault");
      mark.addEventListener("click", () => {
        const now = settings.value(e.id);
        settings.propose(e.id, settings.proposed(e.id) === now ? settings.shipped(e.id) : now);
        writeUrl();
        drawTray();
        mark.blur();
      });
      const control = make("span", "control");
      const r: SetRow = { e, row, value, ship, mark };
      const def = settings.defs.find((d) => d.id === e.id)!;
      if ("range" in def && !(e.unit === "count" && def.range.max - def.range.min <= 5)) {
        const input = make("input", "slide");
        input.type = "range";
        input.min = String(def.range.min);
        input.max = String(def.range.max);
        input.step = String(def.range.step);
        input.setAttribute("aria-label", settingName(e.id));
        input.addEventListener("input", () => { settings.set(e.id, input.value); writeUrl(); apply(e.id); drawTray(); });
        // Let go of the rail and the keys are Jay's again.
        input.addEventListener("change", () => input.blur());
        const notch = make("i", "notch");
        const pct = (Number(settings.shipped(e.id)) - def.range.min) / (def.range.max - def.range.min);
        notch.style.left = `${(pct * 100).toFixed(2)}%`;
        control.append(input, notch);
        r.input = input;
        r.notch = notch;
      } else {
        const options = "options" in def ? def.options : Array.from({ length: def.range.max - def.range.min + 1 }, (_, n) => String(def.range.min + n));
        const wrap = make("span", "steps");
        wrap.setAttribute("role", "radiogroup");
        // Many options (the grab cue's eight), or worded ones ("Through holes"), get a line of their
        // own and wrap in the column: side by side with the value they overlapped it (owner, 2026-12-27).
        const names = options.map((o) => ("options" in def ? valueName(e.id, o) : o));
        if (options.length > 4 || names.join("").length > 12) row.classList.add("long");
        r.steps = options.map((o) => {
          const b = button("", names[options.indexOf(o)]!, () => { settings.set(e.id, o); writeUrl(); apply(e.id); drawTray(); });
          b.setAttribute("role", "radio");
          b.dataset.value = o;
          wrap.append(b);
          return b;
        });
        control.append(wrap);
      }
      const name = make("span", "name", settingName(e.id));
      const vbox = make("span", "vbox");
      vbox.append(value, ship);
      row.append(name, control, vbox, mark);
      box.append(row);
      setRows.push(r);
    }
    col.append(box);
  }
  cols.append(...columns);
};
const drawTray = () => {
  if (tray.dataset.tab !== tab) { tray.dataset.tab = tab; buildTray(); }
  for (const b of tabButtons) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  for (const r of setRows) {
    const v = settings.value(r.e.id), shippedV = settings.shipped(r.e.id), p = settings.proposed(r.e.id);
    if (r.input && r.input.value !== v && document.activeElement !== r.input) r.input.value = v;
    for (const b of r.steps ?? []) b.setAttribute("aria-checked", String(b.dataset.value === v));
    set(r.value, valueName(r.e.id, v));
    set(r.ship, v !== shippedV ? tn("labDefaultWas", valueName(r.e.id, shippedV)) : "");
    r.row.classList.toggle("changed", v !== shippedV);
    // ◆ on: this value is proposed as the new default. It can only propose a change.
    r.mark.setAttribute("aria-pressed", String(p !== shippedV && p === v));
    r.mark.disabled = v === shippedV && p === shippedV;
    r.row.classList.toggle("proposed", p !== shippedV);
  }
  const changed = settings.defs.filter((d) => settings.value(d.id) !== settings.shipped(d.id)).length;
  set(get("set-count"), tn("labSetCount", ENTRIES.length, changed, settings.changes().length));
  set(get("set-tally"), tn("labDefaultsN", settings.changes().length));
};
// One glass at a time (owner, 2026-12-27: "it doesn't know if it's open"): the tray out, the pocket
// folds to its lip; put away, the pocket is as it was.
let pocketWasOpen = false;
// The tray rises onto the bench when it slides out, and sinks back as it's put away.
let trayOut = false, traySlide: Animation | null = null;
const openTray = (open: boolean) => {
  open = open && !reading;
  if (open === trayOut) return;
  if (open) { pocketWasOpen = pocket.dataset.state === "open"; setPocket(false); }
  else setPocket(pocketWasOpen);
  trayOut = open;
  traySlide?.cancel();
  traySlide = null;
  document.documentElement.classList.toggle("tray-out", open);
  get("tab-settings").setAttribute("aria-pressed", String(open));
  const down = { transform: "translateY(36px)", opacity: 0 }, up = { transform: "none", opacity: 1 };
  // Sinking, it's already put away: a click goes through to what's under it.
  tray.style.pointerEvents = open ? "" : "none";
  tray.inert = !open;
  if (open) {
    tray.hidden = false;
    drawTray();
    if (!calm()) traySlide = tray.animate([down, up], { duration: SLIDE_MS, easing: "cubic-bezier(.2,.8,.2,1)" });
  } else if (calm()) tray.hidden = true;
  else {
    const slide = tray.animate([up, down], { duration: SLIDE_MS * 0.8, easing: "cubic-bezier(.5,0,.8,.4)", fill: "forwards" });
    traySlide = slide;
    slide.onfinish = () => { if (traySlide === slide) { traySlide = null; tray.hidden = true; slide.cancel(); } };
  }
};
get("tab-settings").addEventListener("click", () => { openTray(!trayOut); get("tab-settings").blur(); });
get("tray-close").addEventListener("click", () => { openTray(false); get("tray-close").blur(); });
get("tab-settings").setAttribute("aria-pressed", "false");
openTray(params.has("settings"));

// Help: the keys, behind the "?".
for (const [cap, key] of [["A D", "labKeyMove"], ["Shift", "labKeySprint"], ["C", "labKeyCrouch"], ["W", "labKeyJump"], ["S", "labKeyDrop"], ["X", "labKeyKick"], ["E", "labKeyGrab"],
  ["R", "labKeyLetGo"], ["K", "labKeyAll"], ["`", "labKeyTuning"], ["G", "labKeyGlove"], ["Z", "labKeyTime"], [".", "labKeyStep"]] as const) {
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
  help.blur();
});

// The tag (draft 1): what Jay is aiming at, with its size, beside it.
const tag = get("tag");
const tagStats = new Map<string, HTMLElement>();
for (const key of ["labTagSize", "labTagBox"]) {
  const dd = make("dd");
  get("tag-stats").append(make("dt", undefined, t(key)), dd);
  tagStats.set(key, dd);
}
const drawTag = (s: ReturnType<GameInstance["status"]> | null) => {
  const box = s?.targeting.outline?.box, name = s?.targeting.selected?.name;
  tag.hidden = !box || !name || reading || settings.value("tag") !== "on"; // off unless asked for (owner, 2026-12-27: "over everything")
  if (tag.hidden || !box || !name) return;
  set(get("tag-name"), name);
  set(tagStats.get("labTagSize")!, `${metres(box.w)} × ${metres(box.h)} ${unitM}`);
  set(tagStats.get("labTagBox")!, `${Math.round(box.w)} × ${Math.round(box.h)} px`);
  // Under the target, where Jay isn't (he stands on it); above it when the screen ends; never over the section list.
  const x = Math.max(210, box.x - scrollX), below = box.y - scrollY + box.h + 14;
  tag.style.left = `${Math.min(x, innerWidth - tag.offsetWidth - 16)}px`;
  tag.style.top = `${below + tag.offsetHeight < innerHeight - 80 ? below : box.y - scrollY - tag.offsetHeight - 14}px`;
};

// The glove and the lab's time (owner, 2026-12-27): mounted before the game starts, so its
// presses on the walk come before the game's own (both listen on the window, in order).
const glove = reading ? null : mountGlove(get("ui"), {
  t, tn, game,
  sectionAt: (x) => CHAMBERS[sectionAt(x, CHAMBERS.length)]!.id,
  metresAt: (x, y) => { const s = scale(), a = s.at(x, y); return { along: s.metres(a.x), up: s.metres(a.h) }; },
  mps: (v) => (v / pxPerMetre()).toFixed(2),
  // Anywhere but the instruments, Jay's own layer included; the game's open menus stay the game's.
  onWalk: (e) => !reading && e.target instanceof Element && !e.target.closest("#ui") && game()?.status().menu == null && game()?.status().bag.state !== "open",
  changed: () => { writeUrl(); drawChecks(); },
  initial: params.get("flags") ?? "",
  jayHeightPx: () => Number(settings.value("height")) * pxPerMetre(),
});
const stack = reading ? null : mountPlanesStack(get("glove-hint"), { t, game, worn: () => glove?.worn() ?? false, hoverPlane: () => glove?.hoverPlane() ?? null });
const summon = get<HTMLButtonElement>("summon");
const begin = () => {
  if (game()) return;
  startGame(window, createLabBridge(crypto.randomUUID()), { lab: true });
  game()?.setCueStyle?.(settings.value("cue") as CueStyle);
  // The sheet's values in use, from the first frame.
  game()?.setTuning?.(tuningNow());
  game()?.setCamera?.(cameraNow());
  if (settings.value("density") !== DEFAULT_TUNING.density) game()?.setDensity(settings.value("density") as PlatformDensity);
  // The game draws in layers at the top of the page; the instruments go after them, so they
  // stay on top of what is under them (debris, Jay, the game's corner labels).
  document.documentElement.append(get("ui"));
};
summon.addEventListener("click", () => { if (game()) game()?.dismiss(); else begin(); summon.blur(); });

// Every frame: the readings, from what the game reports; every tenth of a second, the instruments.
let frames = 0, since = performance.now(), fps = 0;
// The meter (owner, 2026-12-27: "frames per second ... how many objects ... that can influence
// the meter"): what costs a frame, small, at the screen's foot. Worst game frame over the last second.
let frameWorst = 0, frameWindow = 0, frameWindowSince = performance.now();
const meter = document.createElement("div");
meter.id = "meter";
meter.className = "meter";
const meterRead = document.createElement("span");
meterRead.className = "meter-read";
meterRead.setAttribute("aria-hidden", "true");
// The speed test, beside the numbers it explains (speed-test.ts).
const speedButton = document.createElement("button");
speedButton.type = "button";
speedButton.id = "speed-test";
speedButton.className = "meter-test";
speedButton.textContent = t("labSpeedRun");
meter.append(meterRead, speedButton);
document.documentElement.append(meter);
const speedCard = document.createElement("div");
speedCard.id = "speed-card";
speedCard.className = "speed-card";
speedCard.hidden = true;
document.documentElement.append(speedCard);
let speedText = "";
speedButton.addEventListener("click", async () => {
  if (speedButton.disabled || !game()) return;
  speedButton.disabled = true;
  speedButton.blur();
  speedCard.hidden = false;
  const said = document.createElement("p");
  speedCard.replaceChildren(said);
  const results = await runSpeedTest(game, (i, of) => { said.textContent = t("labSpeedRunning").replace("{i}", String(i)).replace("{of}", String(of)); });
  const v = speedVerdict(results);
  const verdict = t(v.key).replace("{fps}", String(v.fps)).replace("{gain}", String(v.gain ?? 0)).replace("{part}", v.part ? t(`labSpeed_${v.part}`) : "");
  speedText = `${speedReport(results, t)}\n${verdict}`;
  const pre = document.createElement("pre");
  pre.textContent = speedText;
  const copy = button("speed-copy", t("labSpeedCopy"), () => {
    void navigator.clipboard.writeText(speedText).then(() => { copy.textContent = t("labSpeedCopied"); });
  });
  const close = button("speed-close", "×", () => { speedCard.hidden = true; });
  close.setAttribute("aria-label", t("labSpeedClose"));
  const head = document.createElement("p");
  head.className = "speed-verdict";
  head.textContent = verdict;
  speedCard.replaceChildren(close, head, pre, copy);
  speedButton.disabled = false;
});
const METER_FPS_LOW = 50; // the frame-budget gate's floor
// The whole visit's worst, for the report (owner, 2026-12-27: "it does not have the stats").
const peak = { fpsLow: null as number | null, frame: 0, bodies: 0, asleep: 0, moving: 0, words: 0, drawn: 0 };
const drawMeter = (s: ReturnType<GameInstance["status"]> | null) => {
  if (!s) { meter.hidden = true; return; }
  meter.hidden = false;
  const d = s.props.dormancy, moving = s.props.props.filter((q) => q.at).length;
  if (fps > 0) peak.fpsLow = peak.fpsLow === null ? fps : Math.min(peak.fpsLow, fps);
  peak.frame = Math.max(peak.frame, frameWorst);
  peak.bodies = Math.max(peak.bodies, d.bodies);
  peak.asleep = Math.max(peak.asleep, d.dormant);
  peak.moving = Math.max(peak.moving, moving);
  peak.words = Math.max(peak.words, s.props.pieces.live);
  peak.drawn = Math.max(peak.drawn, s.layer.elements);
  const part = (n: string | number, key: string, cls = "") => { const e = document.createElement("span"); if (cls) e.className = cls; e.textContent = `${n} ${t(key)}`; return e; };
  meterRead.replaceChildren(
    part(fps, "labMeter_fps", fps < METER_FPS_LOW ? "low" : ""),
    part(`${frameWorst.toFixed(1)} ms`, "labMeter_frame", frameWorst > 1000 / METER_FPS_LOW ? "low" : ""),
    part(d.bodies, "labMeter_bodies"),
    part(d.dormant, "labMeter_asleep"),
    part(moving, "labMeter_moving"),
    part(s.props.pieces.live, "labMeter_words"),
    part(s.layer.elements, "labMeter_drawn"),
  );
};
/** The frame-rate profile (P2 exit 3): over the fps meter's window, the time per frame, ms, in the
 *  solver, in all the game's work, and in the lab's own instruments; the rest is the browser's (style, layout, paint). */
let winSolver = 0, winGame = 0, winLab = 0, lastSolverMs: number | null = null;
let profile: { solver: number; game: number; lab: number; interval: number } | null = null;
const sample = (now: number) => {
  const began = performance.now();
  frames++;
  const current = game();
  const s = current && !reading ? current.status() : null;
  if (s) {
    const solverMs = s.props.census?.solverMs ?? 0;
    winSolver += lastSolverMs === null ? 0 : Math.max(0, solverMs - lastSolverMs);
    lastSolverMs = solverMs;
    winGame += s.perf.lastFrameMs;
  }
  if (now - since >= 500) {
    fps = Math.round(frames * 1000 / (now - since));
    profile = { solver: winSolver / frames, game: winGame / frames, lab: winLab / frames, interval: (now - since) / frames };
    frames = 0; since = now; winSolver = 0; winGame = 0; winLab = 0;
  }
  if (current && s) {
    const p = s.props.pieces;
    const scale = current.timeScale?.() ?? 1;
    frameWindow = Math.max(frameWindow, s.perf.lastFrameMs);
    if (now - frameWindowSince >= 1000) { frameWorst = frameWindow; frameWindow = 0; frameWindowSince = now; }
    if (lastSample !== null) gameClock += (Math.min(0.1, (now - lastSample) / 1000)) * scale;
    lastSample = now;
    trails.push(gameClock, s.props.props.flatMap((q) => q.at ? [{ obj: String(q.obj), x: q.at.x, y: q.at.y }] : []));
    drawTrails();
    // Every step of the game since the last frame, timed by the game (slow motion reads true, and
    // stopped time adds nothing); the props ride on the step the frame shows.
    const rec = recorders.get(hereSection().id)!, steps = current.labTrace?.() ?? [];
    const loose = s.props.props.flatMap((q) => q.at ? [{ obj: String(q.obj), x: q.at.x, y: q.at.y, angle: q.angle ?? 0, sleeping: q.sleeping, dormant: q.dormant, hinged: q.hinged,
      swing: q.swing, pivot: q.pivot, piece: q.atoms > 0, script: q.script, chars: q.chars, carried: q.phase === "carried", thrown: q.phase === "throwing", ox: originOf(String(q.obj), q.at.x),
      ...(q.v ? { speed: Math.hypot(q.v.x, q.v.y) } : {}) }] : []);
    for (const [n, j] of steps.entries()) {
      const shown = n === steps.length - 1;
      rec.push({
        t: j.step * STEP_S,
        jay: { x: j.x, y: j.y, w: j.w, h: j.h, vx: j.vx, pushing: j.pushing, onGround: j.onGround, contact: j.contact },
        props: shown ? loose : [],
        freed: p.freed, refused: p.aborted + s.props.capacityRefusals, fps,
        straining: s.strain.length > 0, live: p.live, frameMs: s.perf.lastFrameMs,
        // Every step carries its frame's census, and a frame before the solver reads as no step
        // ("readings part 4", architect 12-30): the lowest frame rate reads its own frame.
        census: frameCensus(s.props.census, profile, loose.length),
        ...(shown ? { bodies: s.props.dormancy.bodies } : {}),
      });
    }
  }
  winLab += performance.now() - began;
  raf = requestAnimationFrame(sample);
};
let raf = requestAnimationFrame(sample);
const update = () => {
  const current = game();
  summon.textContent = t(current ? "labDismiss" : "labSummon");
  if (!current) {
    drawMeter(null);
    drawTag(null);
    drawBoxes(boxes.draw([]));
    return;
  }
  const s = current.status();
  // The section he's in is the one the sheet and the readings follow.
  const now = reading ? here : sectionAt(s.wizard.x, CHAMBERS.length);
  if (now !== here) here = now;
  drawTag(s);
  drawMeter(s);
  stack?.update(s.props.props);
  drawBoxes(boxes.draw(s.props.props.map((q) => ({ obj: String(q.obj), at: q.at, angle: q.angle, size: q.size }))));
  drawChecks();
  glove?.update();
  // What each section measured, into the URL about once a second: a reset or a reload keeps it.
  if (++urlTicks % 10 === 0 && readsParam() + triesParam() + targetsParam() !== readsWritten) { readsWritten = readsParam() + triesParam() + targetsParam(); writeUrl(); }
};
let urlTicks = 0, readsWritten = params.get("reads") ?? "";
begin(); // opening the private lab is the explicit summon
drawChecks();
update();
const timer = window.setInterval(() => { const began = performance.now(); update(); winLab += performance.now() - began; }, 100); // the tag and the readings keep up
window.addEventListener("pagehide", () => { window.clearInterval(timer); cancelAnimationFrame(raf); }, { once: true });
