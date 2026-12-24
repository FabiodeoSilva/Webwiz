// The S1 tuning panel (playtest build only; extension doc, Section 14, spike S1):
// a slider for every movement value and the three platform-density presets,
// changed live while playing. Values live in memory only (owner decision D5):
// "Copy values" puts them on the clipboard as JSON for the playtest notes, and
// the numbers S1 settles on go into content/tuning.ts. Never in the production build.
import { DEFAULT_JAY_MATTER, DEFAULT_TUNING, JAY_MATTER_FIELDS, JAY_MATTER_RANGES, TUNING_FIELDS, TUNING_RANGES, type JayMatter, type PlatformDensity, type Tuning } from "@webwiz/content";

const CSS = `
.ww-tuning {
  position: fixed; top: 12px; right: 12px; width: 300px; max-height: calc(100vh - 24px); overflow: auto;
  pointer-events: auto; box-sizing: border-box; padding: 12px;
  font: 12px/1.4 system-ui, sans-serif; color: #1a1a1a; background: rgba(255, 255, 255, 0.96);
  border: 1px solid #4b3f9e; border-radius: 8px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
}
.ww-tuning h2 { margin: 0 0 8px; font-size: 14px; }
.ww-tuning label { display: block; margin: 6px 0 0; }
.ww-tuning input[type=range] { width: 100%; }
.ww-tuning output { float: right; font-variant-numeric: tabular-nums; }
.ww-tuning fieldset { margin: 8px 0; padding: 4px 8px; border: 1px solid #ccc; }
.ww-tuning .buttons { display: flex; gap: 8px; margin-top: 10px; }
.ww-tuning .note { margin-top: 6px; color: #2b8a3e; }
`;

export type TuningPanelOptions = {
  root: ShadowRoot;
  tuning: Tuning;
  /** Interface text from the locale files (CLAUDE.md rule 14). */
  t: (key: string) => string;
  onChange: (tuning: Tuning) => void;
  /** ADR-029's six values (playtest α); without it the panel has no matter section. */
  matter?: { values: JayMatter; onChange: (matter: JayMatter) => void };
  copy: (text: string) => Promise<void>;
};

export type TuningPanel = {
  toggle(): void;
  readonly visible: boolean;
  readonly tuning: Tuning;
  readonly matter: JayMatter | null;
  destroy(): void;
};

export const createTuningPanel = (o: TuningPanelOptions): TuningPanel => {
  const doc = o.root.ownerDocument;
  let tuning: Tuning = { ...o.tuning };
  let matter: JayMatter | null = o.matter ? { ...o.matter.values } : null;
  let panel: HTMLElement | null = null;
  const style = doc.createElement("style");
  style.textContent = CSS;

  const el = (tag: string, props: Record<string, string | boolean> = {}, ...children: (Node | string)[]): HTMLElement => {
    const e = Object.assign(doc.createElement(tag), props);
    e.append(...children);
    return e;
  };
  const inputEl = (props: Record<string, string | boolean>) => el("input", props) as HTMLInputElement;

  const set = (next: Tuning) => {
    tuning = next;
    o.onChange({ ...tuning });
  };
  const setMatter = (next: JayMatter) => {
    matter = next;
    o.matter?.onChange({ ...next });
  };

  const build = (): HTMLElement => {
    const note = el("div", { className: "note" });
    const sliders = TUNING_FIELDS.map((field) => {
      const r = TUNING_RANGES[field];
      const out = el("output", {}, String(tuning[field]));
      const slider = inputEl({ type: "range", name: field, min: String(r.min), max: String(r.max), step: String(r.step), value: String(tuning[field]) });
      slider.addEventListener("input", () => {
        out.textContent = slider.value;
        set({ ...tuning, [field]: Number(slider.value) });
      });
      return el("label", {}, o.t(`tuning_${field}`), out, slider);
    });
    const m = matter;
    const matterSliders = m
      ? JAY_MATTER_FIELDS.map((field) => {
          const r = JAY_MATTER_RANGES[field];
          const out = el("output", {}, String(m[field]));
          const slider = inputEl({ type: "range", name: field, min: String(r.min), max: String(r.max), step: String(r.step), value: String(m[field]) });
          slider.addEventListener("input", () => {
            out.textContent = slider.value;
            if (matter) setMatter({ ...matter, [field]: Number(slider.value) });
          });
          return el("label", {}, o.t(`matter_${field}`), out, slider);
        })
      : [];
    const presets = (["A", "B", "C"] as const).map((d: PlatformDensity) => {
      const radio = inputEl({ type: "radio", name: "density", value: d, checked: tuning.density === d });
      radio.addEventListener("change", () => {
        if (radio.checked) set({ ...tuning, density: d });
      });
      return el("label", {}, radio, " ", o.t(`tuningDensity${d}`));
    });
    const reset = el("button", { type: "button", className: "reset" }, o.t("tuningReset"));
    reset.addEventListener("click", () => {
      set({ ...DEFAULT_TUNING });
      if (matter) setMatter({ ...DEFAULT_JAY_MATTER });
      panel?.replaceWith((panel = build()));
    });
    const copy = el("button", { type: "button", className: "copy" }, o.t("tuningCopy"));
    copy.addEventListener("click", () => {
      void o.copy(JSON.stringify(matter ? { ...tuning, matter } : tuning, null, 2)).then(() => {
        note.textContent = o.t("tuningCopied");
      });
    });
    const close = el("button", { type: "button", className: "close" }, o.t("tuningClose"));
    close.addEventListener("click", () => hide());
    return el(
      "div",
      { className: "ww-tuning" },
      el("h2", {}, o.t("tuningTitle")),
      el("fieldset", {}, el("legend", {}, o.t("tuningDensity")), ...presets),
      ...sliders,
      ...(matterSliders.length ? [el("fieldset", {}, el("legend", {}, o.t("matterTitle")), ...matterSliders)] : []),
      el("div", { className: "buttons" }, reset, copy, close),
      note,
    );
  };

  const hide = () => {
    panel?.remove();
    style.remove();
    panel = null;
  };

  return {
    toggle() {
      if (panel) return hide();
      panel = build();
      o.root.append(style, panel);
      // Opened by the player's key press: focus goes to its first control, so the
      // panel works from the keyboard (Section 5.10: focus moves only when asked).
      (panel.querySelector('[name="density"]:checked') as HTMLElement | null)?.focus();
    },
    get visible() {
      return panel !== null;
    },
    get tuning() {
      return { ...tuning };
    },
    get matter() {
      return matter ? { ...matter } : null;
    },
    destroy: hide,
  };
};
