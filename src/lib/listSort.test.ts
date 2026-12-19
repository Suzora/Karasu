import { describe, expect, it } from "vitest";
import type { MediaListEntry } from "@/api/types";
import { sortEntries } from "./listSort";
import type { SortDir, SortKey } from "./listFilters";

type Over = Partial<Omit<MediaListEntry, "media">> & { media?: Partial<MediaListEntry["media"]> };
const entry = (id: number, over: Over = {}) =>
  ({ id, mediaId: id, score: 0, progress: 0, updatedAt: 0, startedAt: null, completedAt: null, ...over, media: { id, type: "ANIME", episodes: null, chapters: null, ...over.media } }) as MediaListEntry;
const order = (list: MediaListEntry[], sort: SortKey, dir: SortDir) => sortEntries(list, sort, dir, (e) => `t${e.id}`).map((e) => e.id);

describe("sortEntries", () => {
  it("orders by the day an entry was started, a date without a day counting as its earliest", () => {
    const list = [
      entry(1, { startedAt: { year: 2024, month: 5, day: 2 } }),
      entry(2, { startedAt: { year: 2025, month: null, day: null } }),
      entry(3, { startedAt: { year: 2025, month: 1, day: 1 } }),
    ];
    expect(order(list, "started", "desc")).toEqual([3, 2, 1]);
    expect(order(list, "started", "asc")).toEqual([1, 2, 3]);
  });

  it("keeps what has no value at the end in both directions", () => {
    const list = [entry(1), entry(2, { createdAt: 20 }), entry(3, { createdAt: 0 }), entry(4, { createdAt: 10 })];
    expect(order(list, "added", "desc")).toEqual([2, 4, 1, 3]);
    expect(order(list, "added", "asc")).toEqual([4, 2, 1, 3]);
    const done = [entry(1, { completedAt: { year: null, month: null, day: null } }), entry(2, { completedAt: { year: 2020, month: 1, day: 1 } })];
    expect(order(done, "finished", "asc")).toEqual([2, 1]);
    const rated = [entry(1, { media: { averageScore: null } }), entry(2, { media: { averageScore: 70 } }), entry(3, { media: { averageScore: 90 } })];
    expect(order(rated, "community", "asc")).toEqual([2, 3, 1]);
  });

  it("measures an anime by its whole running time and a manga by its chapters", () => {
    const anime = [
      entry(1, { media: { episodes: 1, duration: 120 } }),
      entry(2, { media: { episodes: 12, duration: 24 } }),
      entry(3, { media: { episodes: 12, duration: null } }),
    ];
    expect(order(anime, "length", "desc")).toEqual([2, 1, 3]);
    const manga = [entry(1, { media: { type: "MANGA", chapters: 12 } }), entry(2, { media: { type: "MANGA", chapters: 200 } }), entry(3, { media: { type: "MANGA" } })];
    expect(order(manga, "length", "asc")).toEqual([1, 2, 3]);
  });

  it("leaves the four older orders as they were", () => {
    const list = [entry(1, { score: 5, progress: 3, updatedAt: 9 }), entry(2, { score: 0, progress: 7, updatedAt: 4 })];
    expect(order(list, "updated", "desc")).toEqual([1, 2]);
    expect(order(list, "score", "asc")).toEqual([2, 1]);
    expect(order(list, "progress", "desc")).toEqual([2, 1]);
    expect(order(list, "title", "desc")).toEqual([2, 1]);
  });
});
