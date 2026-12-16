import { describe, expect, it } from "vitest";
import { wingPaths } from "./wing";

const points = (path: string) => [...path.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe("the wing that wipes a page", () => {
  it("starts with the new page out of sight and ends with all of it shown", () => {
    for (const [w, h] of [[1032, 760], [2400, 1300], [700, 1400]]) {
      const [from, to] = wingPaths(w, h).page.map(points);
      expect(Math.min(...from.map(([x]) => x))).toBeGreaterThanOrEqual(w);
      const edge = to.slice(0, -2).filter(([, y]) => y <= h);
      expect(Math.max(...edge.map(([x]) => x))).toBeLessThanOrEqual(0);
      expect(Math.max(...to.map(([, y]) => y))).toBeGreaterThanOrEqual(h);
    }
  });

  it("keeps every path's corners matched, since a clip path with another count jumps instead of moving", () => {
    for (const pair of Object.values(wingPaths(1032, 760))) expect(points(pair[0])).toHaveLength(points(pair[1]).length);
  });
});
