import { describe, expect, it } from "vitest";
import type { MediaListEntry } from "@/api/types";
import { parsePick, pickParam, taggedIds, titlesFor } from "./statTitles";

type Over = Partial<Omit<MediaListEntry, "media">> & { media?: Partial<MediaListEntry["media"]> };
const entry = (id: number, over: Over = {}) =>
  ({ id, mediaId: id, status: "COMPLETED", score: 0, updatedAt: 0, startedAt: null, ...over, media: { id, genres: [], format: "TV", seasonYear: null, ...over.media } }) as MediaListEntry;
const ids = (list: MediaListEntry[]) => list.map((e) => e.mediaId);

describe("the pick in the address", () => {
  it("survives the way there and back, a colon in the value included", () => {
    for (const pick of [{ by: "genre", value: "Slice of Life" }, { by: "tag", value: "Re: Something" }] as const) {
      expect(parsePick(pickParam(pick))).toEqual(pick);
    }
  });

  it("reads anything it does not know as no pick", () => {
    for (const raw of [null, "", "genre", "genre:", "mood:dark"]) expect(parsePick(raw)).toBeNull();
  });
});

describe("titlesFor", () => {
  it("leaves planned titles out, as AniList's own counts do", () => {
    const list = [entry(1, { media: { genres: ["Action"] } }), entry(2, { status: "PLANNING", media: { genres: ["Action"] } }), entry(3)];
    expect(ids(titlesFor(list, { by: "genre", value: "Action" }, 10))).toEqual([1]);
  });

  it("puts the best rated first and names a title on two lists once", () => {
    const list = [entry(1, { score: 6 }), entry(2, { score: 9 }), entry(2, { score: 9 }), entry(3, { updatedAt: 5 }), entry(4, { updatedAt: 8 })];
    expect(ids(titlesFor(list, { by: "format", value: "TV" }, 10))).toEqual([2, 1, 4, 3]);
  });

  it("gathers a score's column the way the chart does", () => {
    const list = [entry(1, { score: 8.4 }), entry(2, { score: 7.5 }), entry(3, { score: 8.6 }), entry(4)];
    expect(ids(titlesFor(list, { by: "score", value: "8" }, 10))).toEqual([1, 2]);
    expect(ids(titlesFor([entry(1, { score: 81 }), entry(2, { score: 80 })], { by: "score", value: "90" }, 100))).toEqual([1]);
  });

  it("takes a release year from the start date, or from the season in an older copy", () => {
    const list = [
      entry(1, { media: { startDate: { year: 2010 }, seasonYear: 2011 } }),
      entry(2, { media: { seasonYear: 2010 } }),
      entry(3, { startedAt: { year: 2010, month: null, day: null } }),
    ];
    expect(ids(titlesFor(list, { by: "released", value: "2010" }, 10))).toEqual([1, 2]);
    expect(ids(titlesFor(list, { by: "started", value: "2010" }, 10))).toEqual([3]);
  });

  it("answers a country from the list and a tag from the ids it is handed", () => {
    const list = [entry(1, { media: { countryOfOrigin: "KR" } }), entry(2)];
    expect(ids(titlesFor(list, { by: "country", value: "KR" }, 10))).toEqual([1]);
    expect(ids(titlesFor(list, { by: "tag", value: "Magic" }, 10, new Set([2])))).toEqual([2]);
    expect(titlesFor(list, { by: "tag", value: "Magic" }, 10)).toEqual([]);
  });
});

describe("taggedIds", () => {
  it("keeps the titles a tag clearly describes", () => {
    const media = [
      { id: 1, tags: [{ name: "Magic", rank: 90 }] },
      { id: 2, tags: [{ name: "Magic", rank: 40 }] },
      { id: 3, tags: null },
    ];
    expect([...taggedIds(media, "Magic")]).toEqual([1]);
  });
});
