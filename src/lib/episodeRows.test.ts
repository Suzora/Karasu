import { describe, expect, it } from "vitest";
import type { StreamingEpisode } from "@/api/queries";
import { episodeRows } from "./episodeRows";

const list = (numbers: number[]): StreamingEpisode[] =>
  numbers.map((n) => ({ title: `Episode ${n} - Part ${n}`, thumbnail: null, url: "https://example.com", site: "Site" }));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const finished = { progress: 5, total: 12, airing: false, nextEpisode: null };

/** AniList spells the number inside the title, and its list may belong to another season of the franchise. */
describe("episodeRows", () => {
  it("splits the number from the name and marks what the progress covers", () => {
    const rows = episodeRows(list(upTo(12)), finished);
    expect(rows[0]).toMatchObject({ number: 1, name: "Part 1", seen: true });
    expect(rows.filter((r) => r.seen)).toHaveLength(5);
  });

  it("marks nothing when the list is longer or shorter than a finished title", () => {
    expect(episodeRows(list(upTo(25)), finished).some((r) => r.seen)).toBe(false);
    expect(episodeRows(list(upTo(9)), finished).some((r) => r.seen)).toBe(false);
  });

  it("marks nothing when the numbers run on from an earlier season or repeat", () => {
    expect(episodeRows(list(upTo(12).map((n) => n + 24)), { ...finished, progress: 30 }).some((r) => r.seen)).toBe(false);
    expect(episodeRows(list([1, 1, ...upTo(10)]), finished).some((r) => r.seen)).toBe(false);
  });

  it("puts an airing title's newest first and accepts what has aired so far", () => {
    const rows = episodeRows(list(upTo(8)), { progress: 5, total: 12, airing: true, nextEpisode: 9 });
    expect(rows.map((r) => r.number)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(rows.filter((r) => r.seen).map((r) => r.number)).toEqual([5, 4, 3, 2, 1]);
  });

  it("trusts no airing list that holds more than has aired", () => {
    expect(episodeRows(list(upTo(12)), { progress: 5, total: 12, airing: true, nextEpisode: 4 }).some((r) => r.seen)).toBe(false);
  });

  it("keeps a title without a number whole and in AniList's order", () => {
    const odd = [{ title: "Watch Out!", thumbnail: null, url: null, site: null }, ...list([2, 1])];
    const rows = episodeRows(odd, { ...finished, airing: true });
    expect(rows.map((r) => r.name)).toEqual(["Watch Out!", "Part 2", "Part 1"]);
    expect(rows[0]).toMatchObject({ number: null, seen: false });
  });

  it("names a bare number by its title", () => {
    expect(episodeRows([{ title: "Episode 3", thumbnail: null, url: null, site: null }], finished)[0]).toMatchObject({ number: 3, name: "Episode 3" });
  });
});
