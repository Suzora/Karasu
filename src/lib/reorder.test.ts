import { describe, expect, it } from "vitest";
import { reordered } from "./reorder";

describe("reordered", () => {
  it("is a sort when the same titles stand in another order", () => {
    expect(reordered([1, 2, 3], [3, 1, 2])).toBe(true);
  });

  it("is none when nothing moved, when a filter took one away or when another list came", () => {
    expect(reordered([1, 2, 3], [1, 2, 3])).toBe(false);
    expect(reordered([1, 2, 3], [3, 1])).toBe(false);
    expect(reordered([1, 2, 3], [1, 2, 4])).toBe(false);
    expect(reordered([], [])).toBe(false);
  });
});
