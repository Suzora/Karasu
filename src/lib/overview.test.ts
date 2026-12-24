import { describe, expect, it } from "vitest";
import { entry, media } from "@/test/fixtures";
import {
  pagerIndex,
  pickHero,
  weekBounds,
  STRIP_SECS,
  TICK_LIMIT,
  WEEK_SECS,
  catchUp,
  comingUp,
  continueRow,
  greetingKey,
  overviewFigures,
  progressMarks,
  progressShare,
  shelfStatuses,
  spineHeight,
  stripItems,
  weekLine,
} from "./overview";

/** Every decision the Overview makes, so its components only draw what these return. */

const NOW = 1_800_000_000;
const airing = (id: number, at: number, status: "CURRENT" | "REPEATING" | "PLANNING" | "PAUSED" = "CURRENT", episode = 5) =>
  entry({ id, status, media: media({ id, nextAiringEpisode: { episode, airingAt: at } }) });

describe("greetingKey", () => {
  it("says morning before eleven, day before six in the evening, evening after", () => {
    expect(greetingKey(10)).toBe("dashboard.greetMorning");
    expect(greetingKey(11)).toBe("dashboard.greetDay");
    expect(greetingKey(17)).toBe("dashboard.greetDay");
    expect(greetingKey(18)).toBe("dashboard.greetEvening");
  });

  it("has a nameless form for a profile without an account name", () => {
    expect(greetingKey(10, false)).toBe("dashboard.greetMorningPlain");
    expect(greetingKey(18, false)).toBe("dashboard.greetEveningPlain");
  });
});

describe("continueRow", () => {
  it("takes watching and rewatching from both lists, newest edit first, and leaves paused alone", () => {
    const a = entry({ id: 1, status: "CURRENT", updatedAt: 10 });
    const b = entry({ id: 2, status: "PAUSED", updatedAt: 99 });
    const c = entry({ id: 3, status: "REPEATING", updatedAt: 30, media: media({ id: 3, type: "MANGA" }) });
    expect(continueRow([a, b], [c]).map((r) => [r.entry.id, r.type])).toEqual([
      [3, "MANGA"],
      [1, "ANIME"],
    ]);
  });
});

describe("progressMarks and progressShare", () => {
  it("draws one tick per episode up to the limit, a bar past it or without a length", () => {
    expect(progressMarks(3, 12)).toEqual({ kind: "ticks", total: 12, done: 3 });
    expect(progressMarks(3, TICK_LIMIT)).toEqual({ kind: "ticks", total: TICK_LIMIT, done: 3 });
    expect(progressMarks(3, 41)).toEqual({ kind: "bar", share: 3 / 41 });
    expect(progressMarks(3, null)).toEqual({ kind: "bar", share: 0 });
  });

  it("never returns NaN and stays inside zero and one", () => {
    expect(progressShare(5, 0)).toBe(0);
    expect(progressShare(5, null)).toBe(0);
    expect(progressShare(15, 12)).toBe(1);
  });
});

describe("spineHeight and shelfStatuses", () => {
  it("varies a spine deterministically by id and position", () => {
    expect(spineHeight(1003, 2)).toBe(66 + ((1003 * 7 + 26) % 30));
    expect(spineHeight(1003, 2)).toBe(spineHeight(1003, 2));
  });

  it("orders the shelves as the lists are ordered", () => {
    expect(shelfStatuses()).toEqual(["CURRENT", "REPEATING", "PLANNING", "COMPLETED", "PAUSED", "DROPPED"]);
  });
});

describe("catchUp", () => {
  const behind = (id: number, progress: number, episode: number, at = NOW + 3600, over: Partial<Parameters<typeof entry>[0]> = {}) =>
    entry({ id, progress, updatedAt: id, media: media({ id, episodes: 12, nextAiringEpisode: { episode, airingAt: at } }), ...over });

  it("counts the aired episodes not yet watched and names the next one", () => {
    expect(catchUp([behind(1, 3, 6)], NOW)).toEqual([expect.objectContaining({ aired: 5, behind: 2, next: 4 })]);
  });

  it("counts an episode whose airing time has passed, since the list can be older than the schedule", () => {
    expect(catchUp([behind(1, 3, 6, NOW - 60)], NOW)[0]).toMatchObject({ aired: 6, behind: 3 });
  });

  it("drops a title that is up to date, one with no schedule and one not being watched", () => {
    const upToDate = behind(1, 5, 6);
    const noSchedule = entry({ id: 2, progress: 1, media: media({ id: 2, episodes: 12, nextAiringEpisode: null }) });
    const planned = behind(3, 0, 6, NOW + 3600, { status: "PLANNING" });
    const paused = behind(4, 0, 6, NOW + 3600, { status: "PAUSED" });
    expect(catchUp([upToDate, noSchedule, planned, paused], NOW)).toEqual([]);
  });

  /** AniList names no next episode over a break or for an irregular release, and the episodes out so far stay out. */
  describe("a title without a next episode", () => {
    const paused = (over: Partial<Parameters<typeof media>[0]>) =>
      entry({ id: 1, progress: 3, media: media({ id: 1, episodes: null, status: "RELEASING", nextAiringEpisode: null, ...over }) });

    it("counts up to the last episode that aired while the title still runs", () => {
      expect(catchUp([paused({ previousAiringEpisode: { episode: 5 } })], NOW)[0]).toMatchObject({ aired: 5, behind: 2, next: 4 });
    });

    it("stays out once the title has ended, or when AniList knows no aired episode", () => {
      expect(catchUp([paused({ status: "FINISHED", previousAiringEpisode: { episode: 12 } })], NOW)).toEqual([]);
      expect(catchUp([paused({ previousAiringEpisode: null }), paused({})], NOW)).toEqual([]);
    });
  });

  it("keeps a rewatch and lists the most recently touched title first", () => {
    const older = behind(1, 0, 3);
    const rewatch = behind(2, 0, 3, NOW + 3600, { status: "REPEATING" });
    expect(catchUp([older, rewatch], NOW).map((c) => c.entry.id)).toEqual([2, 1]);
  });

  it("never counts past the episodes the title has", () => {
    const short = entry({ id: 1, progress: 10, media: media({ id: 1, episodes: 12, nextAiringEpisode: { episode: 20, airingAt: NOW - 60 } }) });
    expect(catchUp([short], NOW)[0]).toMatchObject({ aired: 12, behind: 2 });
  });
});

describe("comingUp", () => {
  it("keeps every coming episode of what is watched or planned, this week's included, and nothing paused or past", () => {
    const later = airing(1, NOW + WEEK_SECS + 1);
    const thisWeek = airing(2, NOW + 3600);
    const planned = airing(3, NOW + 1800, "PLANNING");
    const paused = airing(4, NOW + 600, "PAUSED");
    const past = airing(5, NOW - 60);
    expect(comingUp([later, thisWeek, planned, paused, past], NOW).map((e) => e.id)).toEqual([3, 2, 1]);
  });

  it("caps at the limit, soonest first", () => {
    const many = Array.from({ length: 9 }, (_, i) => airing(i + 10, NOW + 100 * (9 - i)));
    const got = comingUp(many, NOW);
    expect(got).toHaveLength(6);
    expect(got[0].id).toBe(18);
  });
});

describe("stripItems", () => {
  it("places what airs within 48 hours by its offset, and nothing past it", () => {
    const soon = airing(1, NOW + 43200);
    const far = airing(2, NOW + STRIP_SECS + 1);
    expect(stripItems([soon, far], NOW)).toEqual([{ entry: soon, offset: 0.25 }]);
  });
});

describe("weekLine", () => {
  it("counts this week's episodes and names the soonest", () => {
    expect(weekLine([airing(1, NOW + 7200), airing(2, NOW + 3600), airing(3, NOW + WEEK_SECS + 10)], NOW)).toEqual({
      count: 2,
      nextAt: NOW + 3600,
    });
    expect(weekLine([], NOW)).toEqual({ count: 0, nextAt: null });
  });
});

describe("overviewFigures", () => {
  it("is all zeros and a null mean for empty lists, with no NaN", () => {
    const f = overviewFigures([], []);
    expect(f).toEqual({
      anime: 0,
      manga: 0,
      episodes: 0,
      chapters: 0,
      days: 0,
      meanScore: null,
      running: { anime: { done: 0, all: 0 }, manga: { done: 0, all: 0 } },
    });
  });

  it("counts each title once, minutes by duration, and the running share of watching titles with a length", () => {
    const a = entry({ id: 1, score: 8, progress: 4, media: media({ id: 1, episodes: 12, duration: 30 }) });
    const dup = entry({ id: 2, score: 8, progress: 4, media: media({ id: 1, episodes: 12, duration: 30 }) });
    const done = entry({ id: 3, status: "COMPLETED", score: 6, progress: 10, media: media({ id: 3, episodes: 10, duration: null }) });
    const m = entry({ id: 4, progress: 20, media: media({ id: 4, type: "MANGA", episodes: null, chapters: 100 }) });
    const f = overviewFigures([a, dup, done], [m]);
    expect(f.anime).toBe(2);
    expect(f.episodes).toBe(14);
    expect(f.days).toBeCloseTo((4 * 30 + 10 * 24) / 1440);
    expect(f.meanScore).toBe(7);
    expect(f.running.anime).toEqual({ done: 4, all: 12 });
    expect(f.manga).toBe(1);
    expect(f.chapters).toBe(20);
    expect(f.running.manga).toEqual({ done: 20, all: 100 });
  });
});

describe("weekBounds", () => {
  it("cuts seven local days from midnight, so a clock change keeps every date", () => {
    const b = weekBounds(new Date(2026, 9, 24, 20, 0));
    expect(b.dayStarts).toHaveLength(8);
    expect(new Date(b.dayStarts[1] * 1000).getDate()).toBe(25);
    expect(new Date(b.dayStarts[2] * 1000).getDate()).toBe(26);
    expect(b.weekEnd).toBe(b.dayStarts[7]);
  });
});

describe("pagerIndex", () => {
  it("names the page whose start is nearest, clamped to the pages there are", () => {
    expect(pagerIndex(0, 360, 2)).toBe(0);
    expect(pagerIndex(170, 360, 2)).toBe(0);
    expect(pagerIndex(190, 360, 2)).toBe(1);
    expect(pagerIndex(900, 360, 2)).toBe(1);
    expect(pagerIndex(50, 0, 2)).toBe(0);
  });
});

describe("pickHero", () => {
  const pool = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it("draws any of the season's titles", () => {
    expect([0, 0.5, 0.99].map((r) => pickHero(pool, null, r)?.id)).toEqual([1, 2, 3]);
  });

  it("never shows the last visit's title twice in a row while others are left", () => {
    expect([0, 0.5, 0.99].map((r) => pickHero(pool, 2, r)?.id)).toEqual([1, 3, 3]);
  });

  it("keeps a lone title and answers null for none", () => {
    expect(pickHero([{ id: 9 }], 9, 0.5)?.id).toBe(9);
    expect(pickHero([], null, 0.5)).toBeNull();
  });
});
