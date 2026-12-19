import { describe, expect, it } from "vitest";
import { diffLists, restorePlan } from "@/lib/listRestore";
import type { MediaListEntry } from "@/api/types";
import { entry, media } from "@/test/fixtures";

const e = (id: number, over: Partial<MediaListEntry> = {}) =>
  entry({ id: id * 10, mediaId: id, media: media({ id }), status: "CURRENT", progress: 3, score: 0, notes: null, startedAt: null, completedAt: null, updatedAt: id, ...over });
const g = (...entries: MediaListEntry[]) => [{ name: "x", status: null, isCustomList: false, entries }];
const NONE = { year: null, month: null, day: null };

describe("diffLists", () => {
  it("names what each title would go back to, and only that", () => {
    const [d, ...rest] = diffLists(g(e(1, { score: 9 }), e(2)), g(e(1, { score: 1, status: "DROPPED" }), e(2)), true);
    expect(rest).toEqual([]);
    expect(d.patch).toEqual({ mediaId: 1, status: "CURRENT", score: 9 });
    expect(d.changes).toEqual([
      { field: "status", now: "DROPPED", old: "CURRENT" },
      { field: "score", now: 1, old: 9 },
    ]);
  });

  it("offers a title that is gone as a whole, and leaves one added since alone", () => {
    const [gone, ...rest] = diffLists(g(e(1, { score: 8, notes: "#cosy", completedAt: { year: 2025, month: 2, day: 3 } })), g(e(5)), true);
    expect(rest).toEqual([]);
    expect(gone.id).toBeNull();
    expect(gone.changes).toEqual([]);
    expect(gone.patch).toMatchObject({ mediaId: 1, status: "CURRENT", progress: 3, score: 8, notes: "#cosy", completedAt: { year: 2025, month: 2, day: 3 } });
    expect(gone.patch).not.toHaveProperty("startedAt");
  });

  it("reads a title once though a custom list repeats it, and an empty note or date as none", () => {
    const old = [...g(e(1, { notes: "", startedAt: NONE })), ...g(e(1, { notes: "", startedAt: NONE }))];
    expect(diffLists(old, g(e(1)), true)).toEqual([]);
    expect(diffLists(g(e(1, { notes: "a" })), [...g(e(1)), ...g(e(1))], true)).toHaveLength(1);
  });

  it("clears a date and a note that were not there, in the form the save path clears with", () => {
    const now = e(1, { notes: "new", completedAt: { year: 2026, month: 1, day: 1 } });
    expect(diffLists(g(e(1)), g(now), true)[0].patch).toEqual({ mediaId: 1, notes: "", completedAt: NONE });
  });

  it("leaves scores alone when the account has changed how it scores", () => {
    expect(diffLists(g(e(1, { score: 90 })), g(e(1, { score: 9 })), false)).toEqual([]);
    expect(diffLists(g(e(1, { score: 90 })), g(), false)[0].patch).not.toHaveProperty("score");
  });

  it("puts what changed last first", () => {
    const now = g(e(1, { progress: 4, updatedAt: 5 }), e(2, { progress: 4, updatedAt: 9 }));
    expect(diffLists(g(e(1), e(2)), now, true).map((d) => d.mediaId)).toEqual([2, 1]);
  });
});

describe("restorePlan", () => {
  it("sends the same change for many titles together, and what a bulk edit cannot say one by one", () => {
    const old = g(e(1), e(2), e(3, { notes: "x" }), e(4, { progress: 8 }), e(5));
    const now = g(e(1, { status: "DROPPED" }), e(2, { status: "DROPPED" }), e(3), e(4));
    const plan = restorePlan(diffLists(old, now, true));
    expect(plan.bulk).toEqual([
      { patch: { progress: 8 }, entries: [{ id: 40, mediaId: 4 }] },
      { patch: { status: "CURRENT" }, entries: [{ id: 20, mediaId: 2 }, { id: 10, mediaId: 1 }] },
    ]);
    expect(plan.single.map((d) => d.mediaId).sort()).toEqual([3, 5]);
    expect(plan.requests).toBe(4);
  });

  it("clears a score one by one, since a bulk edit reads zero as nothing to change", () => {
    const plan = restorePlan(diffLists(g(e(1)), g(e(1, { score: 7 })), true));
    expect([plan.bulk.length, plan.single.length]).toEqual([0, 1]);
  });
});
