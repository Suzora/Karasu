import { describe, expect, it } from "vitest";
import { fall } from "./feathers";

const place = (f: Keyframe) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(String(f.transform))!.slice(1).map(Number);

describe("falling feathers", () => {
  it("are half gold, start above the window and end below it", () => {
    const all = Array.from({ length: 12 }, (_, i) => fall(i, 12, 1200, 800));
    expect(all.filter((f) => f.gold)).toHaveLength(6);
    for (const { frames } of all) {
      expect(place(frames[0])[1]).toBeLessThan(-60);
      expect(place(frames[frames.length - 1])[1]).toBeGreaterThan(760);
    }
  });

  it("spread over the whole width", () => {
    const x = Array.from({ length: 12 }, (_, i) => place(fall(i, 12, 1200, 800).frames[0])[0]);
    expect(Math.min(...x)).toBeLessThan(200);
    expect(Math.max(...x)).toBeGreaterThan(1000);
  });
});
