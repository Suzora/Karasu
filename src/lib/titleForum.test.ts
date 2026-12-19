import { describe, expect, it } from "vitest";
import { seenUpTo, spanOf, titleForum, type TitleThread } from "./titleForum";

const thread = (id: number, title: string | null, replyCount = 1): TitleThread => ({ id, title, replyCount, repliedAt: 1, createdAt: 1, isLocked: false });

/** The titles are AniList's own wording, read from real threads, stray blanks and line breaks included. */
describe("spanOf", () => {
  it("reads the episode out of a discussion's title", () => {
    expect(spanOf("[Spoilers] Sousou No Frieren - Episode 28 Discussion ")).toEqual({ from: 28, to: 28 });
    expect(spanOf("[Spoilers] One Piece - Episode 1166 Discussion\n")).toEqual({ from: 1166, to: 1166 });
    expect(spanOf("[Spoilers] One Piece - Chapter 1196 Discussion.")).toEqual({ from: 1196, to: 1196 });
    expect(spanOf("[Spoilers] Some Manga - Chapter 12 Discussion")).toEqual({ from: 12, to: 12 });
  });

  it("reads a thread about several episodes as the span it covers", () => {
    expect(spanOf("[Spoilers] Mushoku Tensei III - Episode 1-2 Discussion")).toEqual({ from: 1, to: 2 });
    expect(spanOf("[Spoilers] Sousou No Frieren - Premiere/Episodes 1-4 Discussion")).toEqual({ from: 1, to: 4 });
  });

  it("leaves every other thread alone, even one that names an episode", () => {
    for (const title of ["Mushoku Tensei III - Preview images for episodes 1&2!!", "Analysis of the mural (One Piece, Ep. 1168)", "Was Flamme Reincarnated?", "", null])
      expect(spanOf(title)).toBeNull();
  });
});

describe("titleForum", () => {
  const threads = [
    thread(1, "A - Episode 3 Discussion"),
    thread(2, "Which arc is the best?"),
    thread(3, "A - Episode 1-2 Discussion"),
    thread(4, "A - Episode 5 Discussion"),
    thread(5, "A - Episode 4 Discussion"),
  ];

  it("keeps what the viewer has not seen apart, newest first", () => {
    const forum = titleForum(threads, 3);
    expect(forum.ahead.map((e) => e.thread.id)).toEqual([4, 5]);
    expect(forum.seen.map((e) => e.thread.id)).toEqual([1, 3]);
    expect(forum.general.map((t) => t.id)).toEqual([2]);
  });

  it("counts a span as seen only once its last episode is", () => {
    expect(titleForum(threads, 1).seen).toEqual([]);
    expect(titleForum(threads, 2).seen.map((e) => e.thread.id)).toEqual([3]);
  });

  it("gives an episode with two threads to the busier one and keeps the other by its title", () => {
    const forum = titleForum([thread(1, "A - Episode 1 Discussion", 2), thread(2, "Rewatch: Episode 1 Discussion", 40)], 9);
    expect(forum.seen.map((e) => e.thread.id)).toEqual([2]);
    expect(forum.general.map((t) => t.id)).toEqual([1]);
  });

  it("shows a thread once when two pages repeat it", () => {
    expect(titleForum([thread(2, "Same"), thread(2, "Same")], 0).general).toHaveLength(1);
  });
});

describe("seenUpTo", () => {
  it("takes a finished or repeated title as seen whole, and no entry as nothing", () => {
    expect(seenUpTo({ status: "CURRENT", progress: 8 })).toBe(8);
    expect(seenUpTo({ status: "COMPLETED", progress: 12 })).toBe(Infinity);
    expect(seenUpTo({ status: "REPEATING", progress: 2 })).toBe(Infinity);
    expect(seenUpTo(null)).toBe(0);
  });
});
