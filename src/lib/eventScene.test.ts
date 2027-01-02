import { describe, expect, it } from "vitest";
import { EVENTS } from "./events";
import { cycleFrames, pieces, placeAt, SCENE_MS, sceneRate, SCENES, sceneSpent, sceneTime, SIGNS, spendScene } from "./eventScene";

describe("the festive scenes", () => {
  it("give every occasion a sign, and a scene only to occasions there are", () => {
    expect(Object.keys(SIGNS).sort()).toEqual([...EVENTS].sort());
    for (const id of Object.keys(SCENES)) expect(EVENTS).toContain(id);
  });

  it("place the same pieces on every visit, all of them within their sizes", () => {
    for (const scene of Object.values(SCENES)) {
      const all = pieces(scene, 24);
      expect(pieces(scene, 24)).toEqual(all);
      for (const p of all) {
        expect(p.size).toBeGreaterThanOrEqual(10);
        expect(p.size).toBeLessThanOrEqual(38);
      }
    }
  });

  it("let nothing blink: a light takes seven seconds and more for one breath and never goes out", () => {
    for (const scene of Object.values(SCENES).filter((s) => s.path === "glow")) {
      for (const p of pieces(scene, 24)) expect(p.cycle).toBeGreaterThanOrEqual(7_000);
      for (const f of cycleFrames("glow", 3, 24, 1000, 700)) expect(Number(f.opacity)).toBeGreaterThanOrEqual(0.55);
    }
  });

  it("join the end of a cycle to its beginning where it can be seen, and outside the page otherwise", () => {
    const y = (p: number) => Number(/, (-?[\d.]+)px/.exec(placeAt("fall", 2, 24, p, 1000, 700).transform)![1]);
    const x = (p: number) => Number(/\((-?[\d.]+)px/.exec(placeAt("fly", 1, 24, p, 1000, 700).transform)![1]);
    expect(placeAt("glow", 2, 24, 0, 1000, 700)).toEqual(placeAt("glow", 2, 24, 1, 1000, 700));
    expect([y(0), y(1)]).toEqual([-60, 760]);
    expect([x(0), x(1)]).toEqual([-60, 1060]);
  });
});

describe("the minute of motion", () => {
  it("runs at full speed, slows over its last seconds and stands still", () => {
    expect([sceneRate(0), sceneRate(52_000), sceneRate(56_000), sceneRate(SCENE_MS), sceneRate(90_000)]).toEqual([1, 1, 0.5, 0, 0]);
  });

  it("comes exactly as far as that speed carries it", () => {
    let far = 0;
    for (let ms = 0; ms < SCENE_MS; ms += 10) far += sceneRate(ms + 5) * 10;
    expect(sceneTime(SCENE_MS)).toBeCloseTo(far, 0);
    expect(sceneTime(SCENE_MS + 5_000)).toBe(sceneTime(SCENE_MS));
  });

  it("is spent once a day, and starts over with the next one", () => {
    spendScene("2027-10-31", 40_000);
    expect(sceneSpent("2027-10-31")).toBe(40_000);
    expect(spendScene("2027-10-31", 40_000)).toBe(SCENE_MS);
    expect(sceneSpent("2027-11-1")).toBe(0);
  });
});
