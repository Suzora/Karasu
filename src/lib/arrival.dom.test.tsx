import { beforeEach, describe, expect, it } from "vitest";
import { announce, arrivalKey, claimCrow, isAnnounced, markGreeted, wasGreeted } from "./arrival";

describe("the arrival of a playback", () => {
  beforeEach(() => localStorage.clear());

  it("has nothing to announce until a title is matched", () => {
    expect(isAnnounced(arrivalKey(null))).toBe(true);
    expect(isAnnounced(arrivalKey({ mediaId: null, episode: 3 }))).toBe(true);
  });

  it("announces an episode once, and the next one again", () => {
    const key = arrivalKey({ mediaId: 7, episode: 3 })!;
    expect(isAnnounced(key)).toBe(false);
    announce(key);
    expect(isAnnounced(key)).toBe(true);
    expect(isAnnounced(arrivalKey({ mediaId: 7, episode: 4 }))).toBe(false);
  });

  it("sends the crow once per local day", () => {
    expect(claimCrow(new Date(2026, 11, 16, 0, 5))).toBe(true);
    expect(claimCrow(new Date(2026, 11, 16, 23, 55))).toBe(false);
    expect(claimCrow(new Date(2026, 11, 17, 0, 5))).toBe(true);
  });

  it("greets once", () => {
    expect(wasGreeted()).toBe(false);
    markGreeted();
    expect(wasGreeted()).toBe(true);
  });
});
