import { describe, expect, it } from "vitest";
import {
  adultQueryArg,
  blockReason,
  canLendArt,
  countShown,
  isBlocked,
  isBlockedGenre,
  isBlockedTag,
  toLevel,
  shouldBlur,
  veilsPictures,
} from "./contentFilter";

const hentai = { isAdult: true, genres: ["Hentai"] };
const ecchi = { isAdult: false, genres: ["Comedy", "Ecchi"] };
const plain = { isAdult: false, genres: ["Action", "Drama"] };

describe("blockReason", () => {
  it("names why a title is hidden, adult first", () => {
    expect(blockReason(hentai, "moderate")).toBe("adult");
    expect(blockReason(hentai, "strict")).toBe("adult");
    expect(blockReason(ecchi, "strict")).toBe("suggestive");
  });

  it("an adult title that is also Ecchi counts once, as adult", () => {
    expect(blockReason({ isAdult: true, genres: ["Ecchi"] }, "strict")).toBe("adult");
  });

  it("is null whenever nothing is hidden", () => {
    expect(blockReason(ecchi, "moderate")).toBeNull();
    expect(blockReason(plain, "strict")).toBeNull();
    expect(blockReason(hentai, "off")).toBeNull();
    expect(blockReason(null, "strict")).toBeNull();
  });
});

describe("isBlocked", () => {
  it("hides nothing when off", () => {
    expect(isBlocked(hentai, "off")).toBe(false);
    expect(isBlocked(ecchi, "off")).toBe(false);
  });

  it("hides adult but allows ecchi at moderate", () => {
    expect(isBlocked(hentai, "moderate")).toBe(true);
    expect(isBlocked(ecchi, "moderate")).toBe(false);
    expect(isBlocked(plain, "moderate")).toBe(false);
  });

  it("hides adult and ecchi at strict", () => {
    expect(isBlocked(hentai, "strict")).toBe(true);
    expect(isBlocked(ecchi, "strict")).toBe(true);
    expect(isBlocked(plain, "strict")).toBe(false);
  });

  it("matches genres case-insensitively", () => {
    expect(isBlocked({ genres: ["ECCHI"] }, "strict")).toBe(true);
    expect(isBlocked({ genres: ["ecchi"] }, "strict")).toBe(true);
  });

  it("treats missing fields as not blocked", () => {
    expect(isBlocked({}, "strict")).toBe(false);
    expect(isBlocked(null, "strict")).toBe(false);
    expect(isBlocked(undefined, "strict")).toBe(false);
    expect(isBlocked({ isAdult: null, genres: null }, "strict")).toBe(false);
  });

  it("hides adult titles even when genres are absent", () => {
    expect(isBlocked({ isAdult: true }, "moderate")).toBe(true);
  });
});

describe("isBlockedGenre", () => {
  it("hides hentai at both filtering levels", () => {
    expect(isBlockedGenre("Hentai", "moderate")).toBe(true);
    expect(isBlockedGenre("Hentai", "strict")).toBe(true);
    expect(isBlockedGenre("Hentai", "off")).toBe(false);
  });

  it("hides ecchi only at strict", () => {
    expect(isBlockedGenre("Ecchi", "moderate")).toBe(false);
    expect(isBlockedGenre("Ecchi", "strict")).toBe(true);
  });

  it("leaves ordinary genres alone", () => {
    expect(isBlockedGenre("Action", "strict")).toBe(false);
  });
});

describe("adultQueryArg", () => {
  it("omits the argument when off, else requests non-adult", () => {
    expect(adultQueryArg("off")).toBeUndefined();
    expect(adultQueryArg("moderate")).toBe(false);
    expect(adultQueryArg("strict")).toBe(false);
  });
});

describe("toLevel", () => {
  it("passes through valid levels", () => {
    expect(toLevel("off")).toBe("off");
    expect(toLevel("moderate")).toBe("moderate");
    expect(toLevel("strict")).toBe("strict");
  });

  it("defaults to strict for anything unrecognised", () => {
    expect(toLevel(null)).toBe("strict");
    expect(toLevel(undefined)).toBe("strict");
    expect(toLevel("")).toBe("strict");
    expect(toLevel("nonsense")).toBe("strict");
  });
});

describe("shouldBlur", () => {
  const adult = { isAdult: true, genres: ["Hentai"] };
  const ecchi = { isAdult: false, genres: ["Ecchi"] };
  const plain = { isAdult: false, genres: ["Action"] };

  /** The case it exists for: the filter is off so the title shows, but the artwork must not arrive unannounced. */
  it("veils an explicit title when the filter lets it through", () => {
    expect(shouldBlur(adult, "off", true)).toBe(true);
  });

  it("does nothing when the setting is off", () => {
    expect(shouldBlur(adult, "off", false)).toBe(false);
  });

  /** Ecchi is an ordinary genre; whether to hide a slice of an ordinary list is the level's decision, not this one's. */
  it("only ever veils isAdult, never a suggestive genre", () => {
    expect(shouldBlur(ecchi, "off", true)).toBe(false);
    expect(shouldBlur(plain, "off", true)).toBe(false);
  });

  it("survives a missing media object", () => {
    expect(shouldBlur(null, "off", true)).toBe(false);
    expect(shouldBlur(undefined, "off", true)).toBe(false);
    expect(shouldBlur({}, "off", true)).toBe(false);
  });

  /** Unreachable unless a render site forgot `isBlocked`, and failing open there shows the artwork to a strict user. */
  it("still veils at moderate and strict, where it should never be asked", () => {
    expect(shouldBlur(adult, "moderate", true)).toBe(true);
    expect(shouldBlur(adult, "strict", true)).toBe(true);
  });

  it("respects the setting at every level, not just off", () => {
    expect(shouldBlur(adult, "moderate", false)).toBe(false);
    expect(shouldBlur(adult, "strict", false)).toBe(false);
  });
});

describe("canLendArt", () => {
  /** A relative's banner stands in for a title's missing one; the filter must hold for the art as it does for the title. */
  it("lends between two ordinary titles at every level", () => {
    expect(canLendArt(plain, plain, "strict")).toBe(true);
    expect(canLendArt(ecchi, plain, "moderate")).toBe(true);
  });

  it("never lends a hidden title's art", () => {
    expect(canLendArt(hentai, hentai, "moderate")).toBe(false);
    expect(canLendArt(ecchi, plain, "strict")).toBe(false);
  });

  it("never puts explicit art on a title that is not explicit, even with the filter off", () => {
    expect(canLendArt(hentai, plain, "off")).toBe(false);
  });

  it("lets explicit art stand in for an explicit title once the filter shows those", () => {
    expect(canLendArt(hentai, hentai, "off")).toBe(true);
  });

  it("survives a missing relative", () => {
    expect(canLendArt(null, plain, "off")).toBe(false);
    expect(canLendArt(undefined, plain, "off")).toBe(false);
  });
});

describe("isBlockedTag", () => {
  it("hides an adult tag at every level but off, and no other", () => {
    expect(isBlockedTag({ isAdult: true }, "moderate")).toBe(true);
    expect(isBlockedTag({ isAdult: true }, "strict")).toBe(true);
    expect(isBlockedTag({ isAdult: true }, "off")).toBe(false);
    expect(isBlockedTag({ isAdult: false }, "strict")).toBe(false);
    expect(isBlockedTag({}, "strict")).toBe(false);
  });
});

describe("countShown", () => {
  const list = [{ isAdult: true }, { genres: ["Ecchi"] }, { genres: ["Drama"] }, { isAdult: true, genres: ["Ecchi"] }, null];

  it("counts each title once, as shown or by why it is hidden, and a missing one not at all", () => {
    expect(countShown(list, "strict")).toEqual({ shown: 1, adult: 2, suggestive: 1 });
    expect(countShown(list, "moderate")).toEqual({ shown: 2, adult: 2, suggestive: 0 });
    expect(countShown(list, "off")).toEqual({ shown: 4, adult: 0, suggestive: 0 });
  });
});

describe("veilsPictures", () => {
  const stranger = { id: 7, isFollowing: false };

  it("veils a stranger's pictures at both levels that hide something, and none when the filter is off", () => {
    expect(veilsPictures(stranger, 1, "strict")).toBe(true);
    expect(veilsPictures(stranger, 1, "moderate")).toBe(true);
    expect(veilsPictures(stranger, 1, "off")).toBe(false);
  });

  it("leaves the pictures of the viewer and of people they follow alone", () => {
    expect(veilsPictures({ id: 1, isFollowing: false }, 1, "strict")).toBe(false);
    expect(veilsPictures({ id: 7, isFollowing: true }, 1, "strict")).toBe(false);
  });

  it("veils where nobody can say who wrote it: a deleted account, an unknown follow state, no viewer", () => {
    expect(veilsPictures(null, 1, "strict")).toBe(true);
    expect(veilsPictures({ id: 7, isFollowing: null }, 1, "strict")).toBe(true);
    expect(veilsPictures({ id: 7 }, undefined, "strict")).toBe(true);
  });

  it("never veils a text the app vouches for", () => {
    expect(veilsPictures("app", undefined, "strict")).toBe(false);
  });
});
