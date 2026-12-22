import { DEFAULT_JAY_MATTER, DEFAULT_TUNING, JAY_MATTER_FIELDS, TUNING_FIELDS, type JayMatter, type Tuning } from "@webwiz/content";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createTuningPanel } from "../src/index.js";

const setup = (copied: string[] = [], withMatter = false) => {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const host = doc.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  doc.body.appendChild(host);
  const changes: Tuning[] = [];
  const matters: JayMatter[] = [];
  const panel = createTuningPanel({
    root,
    tuning: DEFAULT_TUNING,
    t: (key) => `«${key}»`,
    onChange: (t) => changes.push(t),
    ...(withMatter ? { matter: { values: DEFAULT_JAY_MATTER, onChange: (m: JayMatter) => matters.push(m) } } : {}),
    copy: async (text) => {
      copied.push(text);
    },
  });
  const fire = (target: EventTarget, type: string) => target.dispatchEvent(new win.Event(type) as unknown as Event);
  return { root, panel, changes, matters, fire };
};

const input = (root: ShadowRoot, name: string) => root.querySelector(`[name="${name}"]`) as HTMLInputElement;

describe("tuning panel (S1 playtest build)", () => {
  it("shows a slider for every movement value and the three density presets, with locale text", () => {
    const { root, panel } = setup();
    expect(root.querySelector(".ww-tuning")).toBeNull();
    panel.toggle();
    for (const f of TUNING_FIELDS) {
      expect(input(root, f).type).toBe("range");
      expect(Number(input(root, f).value)).toBe(DEFAULT_TUNING[f]);
      expect(root.textContent).toContain(`«tuning_${f}»`);
    }
    expect([...root.querySelectorAll('[name="density"]')].map((r) => (r as HTMLInputElement).value)).toEqual(["A", "B", "C"]);
    expect((root.querySelector('[name="density"][value="A"]') as HTMLInputElement).checked).toBe(true); // the default (S1 round 1)
  });

  it("reports every change at once, and switches the preset live", () => {
    const { root, panel, changes, fire } = setup();
    panel.toggle();
    const jump = input(root, "jumpSpeed");
    jump.value = "900";
    fire(jump, "input");
    expect(changes.at(-1)).toEqual({ ...DEFAULT_TUNING, jumpSpeed: 900 });
    const c = root.querySelector('[name="density"][value="C"]') as HTMLInputElement;
    c.checked = true;
    fire(c, "change");
    expect(changes.at(-1)).toEqual({ ...DEFAULT_TUNING, jumpSpeed: 900, density: "C" });
  });

  it("resets to the defaults, and copies the values as JSON", async () => {
    const copied: string[] = [];
    const { root, panel, changes, fire } = setup(copied);
    panel.toggle();
    const run = input(root, "runSpeed");
    run.value = "300";
    fire(run, "input");
    (root.querySelector(".copy") as HTMLButtonElement).click();
    await Promise.resolve();
    expect(JSON.parse(copied[0] as string)).toEqual({ ...DEFAULT_TUNING, runSpeed: 300 });
    expect(root.textContent).toContain("«tuningCopied»");
    (root.querySelector(".reset") as HTMLButtonElement).click();
    expect(changes.at(-1)).toEqual(DEFAULT_TUNING);
    expect(Number(input(root, "runSpeed").value)).toBe(DEFAULT_TUNING.runSpeed);
  });

  it("has no matter section unless given ADR-029's six values", () => {
    const { root, panel } = setup();
    panel.toggle();
    for (const f of JAY_MATTER_FIELDS) expect(input(root, f)).toBeNull();
    expect(panel.matter).toBeNull();
  });

  it("with ADR-029's six values: a slider each, reported live, reset with the rest, and copied with the rest (playtest α)", async () => {
    const copied: string[] = [];
    const { root, panel, matters, fire } = setup(copied, true);
    panel.toggle();
    for (const f of JAY_MATTER_FIELDS) {
      expect(input(root, f).type).toBe("range");
      expect(Number(input(root, f).value)).toBe(DEFAULT_JAY_MATTER[f]);
      expect(root.textContent).toContain(`«matter_${f}»`);
    }
    expect(root.textContent).toContain("«matterTitle»");
    const push = input(root, "pushMassKg");
    push.value = "50";
    fire(push, "input");
    expect(matters.at(-1)).toEqual({ ...DEFAULT_JAY_MATTER, pushMassKg: 50 });
    (root.querySelector(".copy") as HTMLButtonElement).click();
    await Promise.resolve();
    expect(JSON.parse(copied[0] as string)).toEqual({ ...DEFAULT_TUNING, matter: { ...DEFAULT_JAY_MATTER, pushMassKg: 50 } });
    (root.querySelector(".reset") as HTMLButtonElement).click();
    expect(matters.at(-1)).toEqual(DEFAULT_JAY_MATTER);
    expect(Number(input(root, "pushMassKg").value)).toBe(DEFAULT_JAY_MATTER.pushMassKg);
  });

  it("keeps its values when hidden and shown again", () => {
    const { root, panel, fire } = setup();
    panel.toggle();
    const run = input(root, "runSpeed");
    run.value = "300";
    fire(run, "input");
    panel.toggle();
    expect(root.querySelector(".ww-tuning")).toBeNull();
    panel.toggle();
    expect(Number(input(root, "runSpeed").value)).toBe(300);
  });
});
