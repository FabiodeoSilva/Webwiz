// The S1 playtest tools (spike S1; owner decisions D2 and D5): the tuning panel
// in the screen layer and the level inspector in the document layer, toggled by
// the playtest keys. game.ts mounts them only when built with `--mode playtest`,
// so the production build drops this module and both tools (checked by a gate).
import { DEFAULT_JAY_MATTER, DEFAULT_TUNING, PLAYTEST_BINDINGS } from "@webwiz/content";
import { createLevelInspector } from "@webwiz/level-inspector";
import type { Disposables } from "@webwiz/platform";
import { CUE_STYLES, type CueStyle } from "@webwiz/render";
import { createTuningPanel } from "@webwiz/tuning-panel";
import { isTyping } from "./input";
import type { Play } from "./play";

type I18n = { i18n?: { getMessage(key: string): string } };

export const mountPlaytestTools = (o: {
  doc: Document;
  win: Window;
  screenRoot: ShadowRoot;
  screenHost: HTMLElement;
  documentRoot: ShadowRoot;
  play: Play;
  disposables: Disposables;
  setCueStyle: (style: CueStyle) => void;
  /** In the lab, its rail shows the frame rate and the cue menu instead. */
  lab: boolean;
}): void => {
  const chromeApi = (globalThis as unknown as { chrome?: I18n }).chrome;
  const t = (key: string) => chromeApi?.i18n?.getMessage(key) || key;
  const panel = createTuningPanel({
    root: o.screenRoot,
    tuning: DEFAULT_TUNING,
    t,
    onChange: (tuning) => o.play.setTuning(tuning),
    matter: { values: DEFAULT_JAY_MATTER, onChange: (matter) => o.play.setJayMatter(matter) },
    copy: (text) => o.win.navigator.clipboard.writeText(text),
  });
  const inspector = createLevelInspector(o.documentRoot, () => o.play.level());
  if (!o.lab) mountCorner(o, t);
  o.disposables.add(() => {
    panel.destroy();
    inspector.destroy();
  });
  // The inspector follows the level in play: the scan grows it, rescans replace it.
  const timer = o.win.setInterval(() => {
    if (inspector.visible) inspector.refresh();
  }, 500);
  o.disposables.add(() => o.win.clearInterval(timer));
  o.disposables.listen(
    o.win,
    "keydown",
    (event) => {
      const e = event as KeyboardEvent;
      const tool = PLAYTEST_BINDINGS[e.code];
      if (!tool || e.ctrlKey || e.altKey || e.metaKey || isTyping(o.doc.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      if (tool === "tuningPanel") panel.toggle();
      else inspector.toggle();
    },
    { capture: true },
  );
};

/** The frame meter and the cue menu, top left of the screen layer (articles; the lab has its rail). */
const mountCorner = (o: { doc: Document; win: Window; screenRoot: ShadowRoot; disposables: Disposables; setCueStyle: (style: CueStyle) => void }, t: (key: string) => string): void => {
  // Frames per second, top left of the screen layer: the mean over the last half second and
  // its slowest frame (playtest builds only; the owner's ask after playtest α).
  const meter = o.doc.createElement("div");
  meter.setAttribute("style", "position:fixed;left:8px;top:8px;z-index:2147483647;pointer-events:none;" +
    "font:12px/1.3 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.65);padding:3px 6px;border-radius:4px");
  o.screenRoot.append(meter);
  let last = 0, since = 0, frames = 0, worst = 0, raf = 0;
  const tick = (now: number): void => {
    if (last > 0) { frames++; worst = Math.max(worst, now - last); }
    last = now;
    if (since === 0) since = now;
    if (now - since >= 500) {
      meter.textContent = `${Math.round(frames * 1000 / (now - since))} ${t("playtestFps")} · ${t("playtestWorstFrame")} ${Math.round(worst)} ${t("playtestMs")}`;
      since = now; frames = 0; worst = 0;
    }
    raf = o.win.requestAnimationFrame(tick);
  };
  raf = o.win.requestAnimationFrame(tick);
  o.disposables.add(() => { o.win.cancelAnimationFrame(raf); meter.remove(); });
  // The grab cue's look, under the meter: the owner's six, to compare in play.
  const cue = o.doc.createElement("label");
  // pointer-events:auto: the screen layer passes the mouse through to the page, and the
  // picker has to take it back, or its menu can't be opened by a click (owner, 2026-12-26).
  cue.setAttribute("style", "position:fixed;left:8px;top:32px;z-index:2147483647;display:flex;gap:6px;align-items:center;pointer-events:auto;" +
    "font:12px/1.3 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.65);padding:3px 6px;border-radius:4px");
  const pick = o.doc.createElement("select");
  pick.setAttribute("style", "font:inherit;color:#fff;background:#222;border:1px solid #555;border-radius:3px");
  for (const s of CUE_STYLES) {
    const opt = o.doc.createElement("option");
    opt.value = s;
    opt.textContent = t(`playtestCue_${s}`);
    pick.append(opt);
  }
  // Keys typed here are for the picker, not for Jay.
  pick.addEventListener("keydown", (e) => e.stopPropagation());
  pick.addEventListener("change", () => { o.setCueStyle(pick.value as CueStyle); pick.blur(); });
  cue.append(o.doc.createTextNode(t("playtestCue")), pick);
  o.screenRoot.append(cue);
  o.disposables.add(() => cue.remove());
};
