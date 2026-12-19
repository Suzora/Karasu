/** Which titles the people the viewer follows are on right now, counted from their newest list entries. */

/** The newest entries a ranking is counted from. */
export const FRIEND_SAMPLE = 100;

/** Fewer friends than this on a title say nothing about it. */
const MIN_FRIENDS = 2;

interface FriendUser {
  id: number;
  name: string;
  avatar: { medium: string | null } | null;
}

/** One list entry, newest first in the answer. */
export interface FriendRow<M> {
  progress: number | null;
  user: FriendUser | null;
  media: M | null;
}

export interface FriendTitle<M> {
  media: M;
  /** Everyone on it, the latest to update first. */
  friends: (FriendUser & { progress: number })[];
}

export interface FriendRanking<M> {
  titles: FriendTitle<M>[];
  /** How many friends and entries the ranking was counted from. */
  people: number;
  entries: number;
}

/** The titles at least two friends are on, the most friends first; AniList counts the viewer as one, this does not. */
export function rankByFriends<M extends { id: number }>(rows: readonly FriendRow<M>[], viewerId: number): FriendRanking<M> {
  const titles = new Map<number, FriendTitle<M>>();
  const people = new Set<number>();
  let entries = 0;
  for (const { media, user, progress } of rows) {
    if (entries >= FRIEND_SAMPLE) break;
    if (!media || !user || user.id === viewerId) continue;
    const title = titles.get(media.id) ?? { media, friends: [] };
    if (title.friends.some((f) => f.id === user.id)) continue;
    title.friends.push({ ...user, progress: progress ?? 0 });
    titles.set(media.id, title);
    people.add(user.id);
    entries++;
  }
  // A map keeps the order of its first entries and the sort is stable, so a tie goes to the title updated last.
  const ranked = [...titles.values()].filter((x) => x.friends.length >= MIN_FRIENDS).sort((a, b) => b.friends.length - a.friends.length);
  return { titles: ranked, people: people.size, entries };
}
