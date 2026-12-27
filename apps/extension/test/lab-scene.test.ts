import { describe, expect, it } from "vitest";
import { createRecord, decodeScene, encodeScene, sceneOf, type Sample } from "../lib/lab-scene";

const sample = (step: number, motion: string, head = 0): Sample => ({ step, motion, contact: "ground", head, lean: 0 });

describe("the lab's record and a flag's scene", () => {
  it("keeps the last steps, once each, and starts over when the game does", () => {
    const r = createRecord(3);
    for (const s of [1, 2, 2, 3, 4, 5]) r.push(sample(s, "walk"));
    expect(r.samples().map((s) => s.step)).toEqual([3, 4, 5]);
    r.push(sample(1, "idle"));
    expect(r.samples().map((s) => s.step)).toEqual([1]);
  });

  it("knows what he is in, what he stands on, what touches him, his last kick and his head's turning", () => {
    // A head that wraps round: 170 → -170 is 20° the short way, then back, then a full spin in 90° steps.
    const heads = [170, -170, 170, 80, -10, -100, 170];
    const samples = [sample(10, "kick"), ...heads.map((h, i) => sample(40 + i, i < 3 ? "walk" : "run", h))];
    const jay = { x: 100, y: 0, w: 54, h: 175 };
    const scene = sceneOf({
      samples, step: 46, jay, ground: "solid",
      blocks: [{ name: "ash", box: { x: 0, y: 100, w: 400, h: 60 } }, { name: "far", box: { x: 600, y: 0, w: 10, h: 10 } }],
      props: [
        { kind: "word", at: { x: 110, y: 180 }, size: { w: 20, h: 10 } }, // top at 175: under his feet
        { kind: "word", at: { x: 140, y: 181 }, size: { w: 20, h: 10 } },
        { kind: "letter", at: { x: 150, y: 90 }, size: { w: 8, h: 8 } }, // against his chest
        { kind: "word", at: { x: 400, y: 180 }, size: { w: 20, h: 10 } }, // off to the side
      ],
    });
    expect(scene.inside).toEqual(["ash"]);
    expect(scene.ground).toBe("props");
    expect(scene.on).toEqual([{ kind: "word", n: 2 }]);
    expect(scene.touching).toBe(1);
    expect(scene.kickedS).toBeCloseTo(36 / 60);
    expect(scene.head).toEqual({ turned: 170 + 20 + 20 + 90 * 4, min: -170, max: 170 }); // from the kick at 0°
    expect([scene.from, scene.to]).toEqual([10, 46]);
    expect(scene.motions).toEqual(["kick", "walk", "run"]);
  });

  it("stands on its own ground with nothing under him, and has no kick it didn't see", () => {
    const scene = sceneOf({ samples: [sample(5, "idle")], step: 5, jay: { x: 0, y: 0, w: 10, h: 10 }, ground: "solid", blocks: [], props: [] });
    expect(scene).toMatchObject({ inside: [], ground: "solid", on: [], touching: 0, kickedS: null, head: { turned: 0 } });
  });

  it("rides in the URL and comes back the same", () => {
    const scene = sceneOf({
      samples: [sample(1, "kick", 3), sample(30, "run", -40)], step: 30, jay: { x: 0, y: 0, w: 54, h: 175 }, ground: "sand",
      blocks: [{ name: "ash; two.words", box: { x: 0, y: 0, w: 5, h: 5 } }], props: [{ kind: "word", at: { x: 10, y: 180 }, size: { w: 20, h: 10 } }],
    });
    const text = encodeScene(scene);
    expect(text).not.toMatch(/[~,]/);
    expect(decodeScene(text)).toEqual({ ...scene, inside: ["ash_ two_words"], kickedS: 0.5, head: { turned: 43, min: -40, max: 3 } });
    expect(decodeScene("nonsense")).toBeNull();
  });
});
