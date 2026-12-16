import { describe, expect, it } from "vitest";
import { WEDGE_AT, flight, placeInFlock } from "./flock";

const heading = (frame: Keyframe) => Number(/rotate\((-?[\d.]+)deg\)/.exec(String(frame.transform))![1]);

describe("the loading flock", () => {
  it("stands as a wedge in the middle of its round: the first bird leads, the rest fall back on both sides", () => {
    const birds = Array.from({ length: 9 }, (_, i) => placeInFlock(i, WEDGE_AT));
    expect(Math.max(...birds.map((b) => b.x))).toBe(birds[0].x);
    expect(birds[7].x).toBeLessThan(birds[3].x);
    expect(birds[1].y * birds[2].y).toBeLessThan(0);
  });

  it("closes its round, so the loop has no jump", () => {
    for (const i of [0, 5, 18]) {
      const frames = flight(i);
      const spot = (f: Keyframe) => String(f.transform).split(" rotate")[0];
      expect(spot(frames[frames.length - 1])).toBe(spot(frames[0]));
    }
  });

  it("turns each bird by the short way", () => {
    const frames = flight(3);
    for (let k = 1; k < frames.length; k++) expect(Math.abs(heading(frames[k]) - heading(frames[k - 1]))).toBeLessThanOrEqual(180);
  });
});
