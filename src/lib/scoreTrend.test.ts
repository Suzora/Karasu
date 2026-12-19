import { describe, expect, it } from "vitest";
import { scoreDomain, scoreTrend, viewerTrend } from "./scoreTrend";

/** AniList notes a title's mean on the day each episode aired; the rows come newest first. */
describe("scoreTrend", () => {
  it("reads oldest first and drops days without an episode or a mean", () => {
    expect(
      scoreTrend([
        { episode: 3, averageScore: 88, inProgress: null },
        { episode: 2, averageScore: 87, inProgress: null },
        { episode: 1, averageScore: 0, inProgress: null },
        { episode: null, averageScore: 90, inProgress: null },
      ]),
    ).toEqual([{ label: "2", value: 87 }, { label: "3", value: 88 }]);
  });

  it("keeps the newest reading of an episode named twice", () => {
    expect(scoreTrend([{ episode: 1, averageScore: 80, inProgress: null }, { episode: 1, averageScore: 70, inProgress: null }])).toEqual([{ label: "1", value: 80 }]);
  });

  it("gives a nearly flat curve a range of its own, never under ten points and never outside the scale", () => {
    expect(scoreDomain([87, 88, 90])).toEqual([80, 90]);
    expect(scoreDomain([60, 85])).toEqual([60, 90]);
    expect(scoreDomain([98, 100])).toEqual([90, 100]);
    expect(scoreDomain([4, 6])).toEqual([0, 10]);
  });
});

describe("viewerTrend", () => {
  it("counts who was watching as each episode aired, oldest first", () => {
    expect(
      viewerTrend([
        { episode: 2, averageScore: 80, inProgress: 900 },
        { episode: 1, averageScore: 80, inProgress: 1000 },
        { episode: null, averageScore: 80, inProgress: 5 },
        { episode: 3, averageScore: 80, inProgress: null },
      ]),
    ).toEqual([{ label: "1", value: 1000 }, { label: "2", value: 900 }]);
  });
});
