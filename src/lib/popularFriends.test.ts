import { describe, expect, it } from "vitest";
import { FRIEND_SAMPLE, rankByFriends, type FriendRow } from "./popularFriends";

const row = (media: number, user: number, progress = 1): FriendRow<{ id: number }> => ({
  progress,
  user: { id: user, name: `u${user}`, avatar: null },
  media: { id: media },
});
const ids = (rows: FriendRow<{ id: number }>[], viewer = 99) => rankByFriends(rows, viewer).titles.map((x) => x.media.id);

describe("rankByFriends", () => {
  it("puts the title most friends are on first, and keeps the newest first where they tie", () => {
    expect(ids([row(1, 1), row(2, 1), row(1, 2), row(3, 1), row(3, 2), row(3, 3), row(2, 2)])).toEqual([3, 1, 2]);
  });

  it("leaves out a title only one friend is on", () => {
    expect(ids([row(1, 1), row(2, 1), row(2, 2)])).toEqual([2]);
  });

  /** AniList's "following" answers with the viewer's own entries too. */
  it("never counts the viewer", () => {
    const { titles, people, entries } = rankByFriends([row(1, 99), row(1, 1), row(2, 1), row(2, 2)], 99);
    expect(titles.map((x) => x.media.id)).toEqual([2]);
    expect([people, entries]).toEqual([2, 3]);
  });

  /** Two pages of a list that moves between them can hold the same entry twice. */
  it("counts a friend once per title and keeps the newest progress", () => {
    expect(ids([row(1, 1), row(1, 1)])).toEqual([]);
    const { titles, entries } = rankByFriends([row(1, 1, 8), row(1, 2, 3), row(1, 1, 7)], 99);
    expect(titles[0].friends.map((f) => [f.id, f.progress])).toEqual([[1, 8], [2, 3]]);
    expect(entries).toBe(2);
  });

  it("counts the newest hundred entries and no more", () => {
    const rows = Array.from({ length: FRIEND_SAMPLE }, (_, i) => row(i + 10, 1));
    const { titles, entries } = rankByFriends([row(1, 1), ...rows, row(1, 2)], 99);
    expect(titles).toEqual([]);
    expect(entries).toBe(FRIEND_SAMPLE);
  });

  it("skips a row without a user or a title", () => {
    expect(ids([{ progress: 1, user: null, media: { id: 1 } }, { progress: 1, user: row(1, 1).user, media: null }, row(2, 1), row(2, 2)])).toEqual([2]);
  });
});
