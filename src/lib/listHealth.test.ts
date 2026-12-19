import { describe, expect, it } from "vitest";
import { listHealth } from "@/lib/listHealth";
import { entry, media } from "@/test/fixtures";

const NOW = Date.UTC(2026, 11, 19) / 1000;
const DAY = 86_400;
const DONE = { year: 2026, month: 5, day: 1 };
let next = 1;
const e = (over: Parameters<typeof entry>[0] = {}) => {
  const id = next++;
  return entry({ id, updatedAt: NOW - DAY, completedAt: null, media: media({ id, episodes: 12 }), ...over });
};
const found = (entries: ReturnType<typeof e>[]) => {
  const h = listHealth(entries, NOW);
  return { finished: h.finished.length, unscored: h.unscored.length, undated: h.undated.length, stale: h.stale.length, total: h.total };
};

describe("listHealth", () => {
  it("finds a finished title with no score or no date, and counts one with neither once", () => {
    const both = e({ status: "COMPLETED", score: 0, completedAt: null });
    const unscored = e({ status: "COMPLETED", score: 0, completedAt: DONE });
    const undated = e({ status: "COMPLETED", score: 8, completedAt: { year: null, month: null, day: null } });
    const fine = e({ status: "COMPLETED", score: 8, completedAt: DONE });
    expect(found([both, unscored, undated, fine])).toEqual({ finished: 0, unscored: 2, undated: 2, stale: 0, total: 3 });
  });

  it("finds a title seen to its last episode but still being watched, and only when the count is known", () => {
    const seen = e({ status: "CURRENT", progress: 12 });
    const nearly = e({ status: "CURRENT", progress: 11 });
    const open = e({ status: "CURRENT", progress: 12, media: media({ id: 900, episodes: null }) });
    expect(listHealth([seen, nearly, open], NOW).finished).toEqual([seen]);
  });

  it("finds what nobody has touched for a year, oldest first, but never twice", () => {
    const old = e({ status: "CURRENT", progress: 3, updatedAt: NOW - 400 * DAY });
    const older = e({ status: "CURRENT", progress: 3, updatedAt: NOW - 900 * DAY });
    const seen = e({ status: "CURRENT", progress: 12, updatedAt: NOW - 900 * DAY });
    const paused = e({ status: "PAUSED", progress: 3, updatedAt: NOW - 900 * DAY });
    const unknown = e({ status: "CURRENT", progress: 3, updatedAt: 0 });
    const h = listHealth([old, older, seen, paused, unknown], NOW);
    expect(h.stale).toEqual([older, old]);
    expect(h.total).toBe(3);
  });

  it("reads a manga's chapters", () => {
    const read = e({ status: "CURRENT", progress: 40, media: media({ id: 901, type: "MANGA", episodes: null, chapters: 40 }) });
    expect(listHealth([read], NOW).finished).toEqual([read]);
  });
});
