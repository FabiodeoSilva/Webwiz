// The S1 playtest tools (spike S1; owner decisions D2 and D5): the tuning panel
// in the screen layer and the level inspector in the document layer, toggled by
// the playtest keys. game.ts mounts them only when built with `--mode playtest`,
// so the production build drops this module and both tools (checked by a gate).
import { DEFAULT_JAY_MATTER, DEFAULT_TUNING, PLAYTEST_BINDINGS } from "@webwiz/content";
import { createLevelInspector } from "@webwiz/level-inspector";
import type { Disposables } from "@webwiz/platform";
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
