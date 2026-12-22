import { describe, expect, it } from "vitest";
import type { ListEntryStub } from "@/api/queries";
import { holdEntry, patchStub, sendEntry, type EntryHome } from "./entrySaves";

const stub: ListEntryStub = { id: 7, status: "CURRENT", progress: 5, score: 0, repeat: 0, notes: null };

describe("patchStub", () => {
  it("takes the fields a save names, a zero and an emptied note included, and leaves the rest", () => {
    expect(patchStub(stub, { score: 0, notes: "" })).toEqual({ ...stub, score: 0, notes: "" });
    expect(patchStub(stub, { progress: 6 })).toEqual({ ...stub, progress: 6 });
  });

  it("ignores fields the page does not show", () => {
    expect(patchStub(stub, { private: true })).toEqual(stub);
  });
});

/** A copy with nothing behind it, whose value a test may also replace as a refetch would. */
function copy(entry: ListEntryStub | null | undefined = stub) {
  const at = { entry };
  const home: EntryHome = { owner: {}, key: "7", read: () => at.entry, write: (next) => (at.entry = next) };
  return { at, home };
}

describe("sendEntry", () => {
  it("puts a failed save's fields back, and keeps one that has moved on since", () => {
    const { at, home } = copy();
    const sent = sendEntry(home, { progress: 6, score: 9 });
    holdEntry(home, { progress: 7 });
    sent.fail();
    expect(at.entry).toEqual({ ...stub, progress: 7 });
  });

  it("falls back to an earlier save still out, and to what was saved once that fails too", () => {
    const { at, home } = copy();
    const [first, second] = [sendEntry(home, { progress: 6 }), sendEntry(home, { progress: 7 })];
    second.fail();
    expect(at.entry?.progress).toBe(6);
    first.fail();
    expect(at.entry).toEqual(stub);
  });

  it("takes both fields from two saves answered in either order", () => {
    for (const order of [[0, 1], [1, 0]]) {
      const { at, home } = copy();
      const sent = [sendEntry(home, { score: 8 }), sendEntry(home, { progress: 6 })];
      const echoes = [{ ...stub, score: 8 }, { ...stub, progress: 6 }];
      for (const i of order) sent[i].land(echoes[i]);
      expect(at.entry).toEqual({ ...stub, progress: 6, score: 8 });
    }
  });

  it("takes a field no save named from the answer, such as a score AniList derived", () => {
    const { at, home } = copy();
    sendEntry(home, { advancedScores: [7, 8] }).land({ ...stub, score: 7.5, repeat: 2 });
    expect(at.entry).toEqual({ ...stub, score: 7.5, repeat: 2 });
  });

  it("keeps what a refetch brought while a save was out, under the save's own field", () => {
    const { at, home } = copy();
    const sent = sendEntry(home, { score: 8 });
    at.entry = { ...stub, progress: 9 };
    sent.land({ ...stub, score: 8 });
    expect(at.entry).toEqual({ ...stub, progress: 9, score: 8 });
  });

  it("shows no entry before a first add lands, then the steps made meanwhile on top of it", () => {
    const { at, home } = copy(null);
    const add = sendEntry(home, { status: "CURRENT" });
    const stepped = sendEntry(home, { progress: 1 });
    expect(at.entry).toBeNull();
    add.land({ ...stub, progress: 0 });
    expect(at.entry).toEqual({ ...stub, progress: 1 });
    stepped.land(null);
    expect(at.entry).toEqual({ ...stub, progress: 1 });
  });

  it("leaves a removed entry removed when a save out before the removal fails", () => {
    const { at, home } = copy();
    const sent = sendEntry(home, { progress: 6 });
    at.entry = null;
    sent.fail();
    expect(at.entry).toBeNull();
  });
});
