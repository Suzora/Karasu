import { beforeEach, describe, expect, it, vi } from "vitest";

/** What the filterable search sends AniList, with the request stubbed. */

const gql = vi.hoisted(() => vi.fn());
vi.mock("./anilist", () => ({
  gql,
  currentScoreFormat: () => "POINT_10",
  TTL: { minute: 60, hour: 3600, day: 86_400, week: 604_800 },
}));

import { airingWeek, browseMedia, linkServices, mediaTrends, seasonalAnime } from "./queries";

const sent = () => gql.mock.calls[0][1] as Record<string, unknown>;

describe("the filterable search", () => {
  beforeEach(() => {
    gql.mockResolvedValue({ Page: { pageInfo: { hasNextPage: false }, media: [] } });
  });

  /** AniList leaves a manga's season year null, so a year asked as one matched no manga at all. */
  it("asks for a manga's year by the date it started", async () => {
    await browseMedia("MANGA", { year: "2020", sort: "POPULARITY_DESC" });
    expect(sent().startDateLike).toBe("2020%");
    expect(sent().seasonYear).toBeUndefined();
    expect(gql.mock.calls[0][0]).toContain("startDate_like: $startDateLike");
  });

  it("asks for an anime's year by its season year", async () => {
    await browseMedia("ANIME", { year: "2020", sort: "POPULARITY_DESC" });
    expect(sent().seasonYear).toBe(2020);
    expect(sent().startDateLike).toBeUndefined();
  });

  it("sends no year when none is chosen", async () => {
    await browseMedia("MANGA", { sort: "POPULARITY_DESC" });
    expect(sent().seasonYear).toBeUndefined();
    expect(sent().startDateLike).toBeUndefined();
  });

  /** Measured on 2026-12-19: the score's lower bound lets its own value through, every other bound does not. */
  it("spells each bound so that the number shown is the first one in", async () => {
    await browseMedia("ANIME", { sort: "POPULARITY_DESC", tagIn: ["Travel"], minScore: 80, minTagRank: 60, countFrom: 12, countTo: 26 });
    expect(sent()).toMatchObject({ averageScore: 80, tagRank: 59, episodesFrom: 11, episodesTo: 27 });
    expect(sent().chaptersFrom).toBeUndefined();
  });

  it("counts a title on exactly the most users allowed as inside", async () => {
    await browseMedia("ANIME", { sort: "POPULARITY_DESC", maxUsers: 15000 });
    expect(sent().popularityBelow).toBe(15001);
  });

  it("counts a manga's chapters", async () => {
    await browseMedia("MANGA", { sort: "POPULARITY_DESC", countFrom: 1, countTo: 20 });
    expect(sent()).toMatchObject({ chaptersFrom: 0, chaptersTo: 21 });
    expect(sent().episodesFrom).toBeUndefined();
  });

  it("asks for several formats and services, and for titles off the list only when told to", async () => {
    await browseMedia("ANIME", { sort: "POPULARITY_DESC", formats: ["TV", "MOVIE"], services: [5, 10], unlisted: true });
    expect(sent()).toMatchObject({ formatIn: ["TV", "MOVIE"], serviceIn: [5, 10], onList: false });
    gql.mockClear();
    await browseMedia("ANIME", { sort: "POPULARITY_DESC", formats: [], services: [] });
    for (const key of ["formatIn", "serviceIn", "onList", "averageScore", "tagRank"]) expect(sent()[key]).toBeUndefined();
  });

  it("sends no tag strength without a tag", async () => {
    await browseMedia("ANIME", { sort: "POPULARITY_DESC", minTagRank: 60 });
    expect(sent().tagRank).toBeUndefined();
  });
});

/** The season page draws every title of the season, so its counts per format are the season's and not page one's. */
describe("the season's titles", () => {
  const titles = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i }));

  beforeEach(() => {
    gql.mockReset();
  });

  it("asks for every page until AniList says there is no next one", async () => {
    gql
      .mockResolvedValueOnce({ Page: { pageInfo: { hasNextPage: true }, media: titles(1, 50) } })
      .mockResolvedValueOnce({ Page: { pageInfo: { hasNextPage: true }, media: titles(51, 50) } })
      .mockResolvedValueOnce({ Page: { pageInfo: { hasNextPage: false }, media: titles(101, 7) } });
    const media = await seasonalAnime("FALL", 2026);
    expect(media).toHaveLength(107);
    expect(gql.mock.calls.map((c) => (c[1] as { page: number }).page)).toEqual([1, 2, 3]);
  });

  it("stops at its bound however many pages AniList claims, and keeps a title met twice once", async () => {
    gql.mockImplementation((_q: string, v: { page: number }) =>
      Promise.resolve({ Page: { pageInfo: { hasNextPage: true }, media: titles((v.page - 1) * 50, 51) } }),
    );
    const media = await seasonalAnime("FALL", 2026);
    expect(gql).toHaveBeenCalledTimes(6);
    expect(new Set(media.map((m) => m.id)).size).toBe(media.length);
  });
});

describe("the services a search can narrow to", () => {
  it("come from AniList for the medium, without the ones it switched off, by name", async () => {
    gql.mockResolvedValue({ ExternalLinkSourceCollection: [
      { id: 2, site: "Beta", language: null, isDisabled: null },
      null,
      { id: 1, site: "alpha", language: "English", isDisabled: false },
      { id: 3, site: "Gone", language: null, isDisabled: true },
    ] });
    expect(await linkServices("MANGA")).toEqual([
      { id: 1, site: "alpha", language: "English" },
      { id: 2, site: "Beta", language: null },
    ]);
    expect(sent()).toEqual({ type: "MANGA" });
    expect(gql.mock.calls[0][2]).toEqual({ source: "linkSources", ttlSec: 604_800 });
  });
});

describe("the trend curves", () => {
  it("read the score under the name AniList keeps, since averageScore is deprecated on trends too", async () => {
    gql.mockResolvedValue({ days: { mediaTrends: [] }, episodes: { pageInfo: { hasNextPage: false }, mediaTrends: [] } });
    await mediaTrends(1);
    expect(gql.mock.lastCall?.[0]).toMatch(/episode averageScore: weightedScore/);
  });
});

describe("the calendar's week", () => {
  beforeEach(() => {
    gql.mockReset();
    gql.mockResolvedValue({ Page: { pageInfo: { hasNextPage: false }, airingSchedules: [] } });
  });

  /** Both of AniList's bounds are exclusive, so an episode at the week's first second needs the second before it. */
  it("asks from the second before its start, and up to its end", async () => {
    await airingWeek(1000, 2000);
    expect(sent()).toMatchObject({ gt: 999, lt: 2000 });
  });
});
