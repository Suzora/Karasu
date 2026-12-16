import { describe, expect, it } from "vitest";
import { pickColours } from "./coverColours";

const fill = (n: number, r: number, g: number, b: number) => Array.from({ length: n }, () => [r, g, b, 255]).flat();

describe("pickColours", () => {
  it("takes the strongest colour first and leaves out black, white and grey", () => {
    const pixels = [...fill(50, 5, 5, 8), ...fill(50, 250, 250, 250), ...fill(50, 128, 128, 130), ...fill(10, 220, 40, 40), ...fill(5, 40, 80, 220)];
    expect(pickColours(pixels)).toEqual(["rgb(220 40 40)", "rgb(40 80 220)"]);
  });

  it("never gives two shades of one colour", () => {
    expect(pickColours([...fill(10, 220, 40, 40), ...fill(9, 200, 30, 30)])).toHaveLength(1);
  });

  it("has nothing to say about a grey cover", () => {
    expect(pickColours(fill(20, 90, 90, 90))).toEqual([]);
  });
});
