import { describe, expect, it } from "vitest";
import { isSpoilerTag } from "./spoilerTags";

describe("a tag that gives something away", () => {
  it("is one AniList marks for this title, or one it marks wherever it appears", () => {
    expect(isSpoilerTag({ isMediaSpoiler: true, isGeneralSpoiler: false })).toBe(true);
    expect(isSpoilerTag({ isMediaSpoiler: false, isGeneralSpoiler: true })).toBe(true);
    expect(isSpoilerTag({ isMediaSpoiler: false, isGeneralSpoiler: false })).toBe(false);
  });

  it("is open where AniList says nothing either way", () => {
    expect(isSpoilerTag({ isMediaSpoiler: null, isGeneralSpoiler: null })).toBe(false);
  });
});
