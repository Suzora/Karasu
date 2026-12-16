import { describe, expect, it } from "vitest";
import { inkRun, lineOf } from "./inkLine";

const A = { left: 0, width: 100 };
const B = { left: 200, width: 50 };

describe("the ink line of a switch", () => {
  it("rests centred under its segment", () => {
    expect(lineOf(A)).toEqual({ left: 20, width: 60 });
  });

  it("starts and ends at rest, and reaches over both segments in the middle, either way round", () => {
    for (const [from, to] of [[A, B], [B, A]]) {
      const { line } = inkRun(from, to);
      expect(line[0]).toMatchObject({ left: `${lineOf(from).left}px`, width: `${lineOf(from).width}px` });
      expect(line[line.length - 1]).toMatchObject({ left: `${lineOf(to).left}px`, width: `${lineOf(to).width}px` });
      expect(line[2]).toMatchObject({ left: "20px", width: "220px" });
    }
  });

  it("moves the ground only while it cannot be seen", () => {
    const { ground } = inkRun(A, B);
    const at = ground.findIndex((k) => k.left === "200px");
    expect([ground[at - 1].opacity, ground[at].opacity]).toEqual([0, 0]);
  });
});
