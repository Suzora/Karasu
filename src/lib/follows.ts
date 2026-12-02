/** The four states between two AniList users, derived from `isFollowing` and `isFollower`; a "friend" is both at once. */
export type FollowRelation = "mutual" | "following" | "followsYou" | "none";

export interface FollowFlags {
  isFollowing?: boolean | null;
  isFollower?: boolean | null;
  /** The viewer asked to follow a profile that takes follow requests, and it has not been answered yet. */
  isFollowRequested?: boolean | null;
}

/** All three flags as booleans, the shape a cached user is patched with. */
export interface FullFlags {
  isFollowing: boolean;
  isFollower: boolean;
  isFollowRequested: boolean;
}

/** What the viewer's button stands on: following, asked and waiting, or neither. */
export type FollowState = "following" | "requested" | "none";

/** Following wins over a stale request flag, since an accepted request is a follow. */
export function followState(flags: FollowFlags): FollowState {
  if (flags.isFollowing === true) return "following";
  if (flags.isFollowRequested === true) return "requested";
  return "none";
}

/** The flags as booleans, null and undefined read as false. */
export function fullFlags(flags: FollowFlags): FullFlags {
  return {
    isFollowing: flags.isFollowing === true,
    isFollower: flags.isFollower === true,
    isFollowRequested: flags.isFollowRequested === true,
  };
}

/** The optimistic guess for a press: a toggle flips the viewer's half, a withdrawal only drops the request. */
export function afterPress(flags: FollowFlags, withdraw: boolean): FullFlags {
  const now = fullFlags(flags);
  if (withdraw) return { ...now, isFollowRequested: false };
  return { ...now, ...relationFlags(nextRelation(followRelation(now))), isFollowRequested: false };
}

/** Null and undefined read as false, which fails safe: the button offers to follow and AniList's toggle decides. */
export function followRelation(flags: FollowFlags): FollowRelation {
  const following = flags.isFollowing === true;
  const follower = flags.isFollower === true;
  if (following && follower) return "mutual";
  if (following) return "following";
  if (follower) return "followsYou";
  return "none";
}

/** The relation after `ToggleFollow`; only your half changes, so it is its own inverse and the undo shares the path. */
export function nextRelation(relation: FollowRelation): FollowRelation {
  switch (relation) {
    case "none":
      return "following";
    case "following":
      return "none";
    case "followsYou":
      return "mutual";
    case "mutual":
      return "followsYou";
  }
}

/** The relation after `DeleteFollower`: only their half goes, since removing a follower never unfollows them. */
export function afterRemoval(relation: FollowRelation): FollowRelation {
  if (relation === "mutual") return "following";
  if (relation === "followsYou") return "none";
  return relation;
}

/** Loaded pages without one user, each total one lower so "Load more" still counts what is left. */
export function withoutUser<P extends { pageInfo: { total?: number | null }; users: { id: number }[] }>(
  pages: P[],
  userId: number,
): P[] {
  if (!pages.some((p) => p.users.some((u) => u.id === userId))) return pages;
  return pages.map((p) => ({
    ...p,
    pageInfo: { ...p.pageInfo, total: p.pageInfo.total == null ? p.pageInfo.total : Math.max(0, p.pageInfo.total - 1) },
    users: p.users.filter((u) => u.id !== userId),
  }));
}

/** The flags implied by a relation, for patching a cached user in place. */
export function relationFlags(relation: FollowRelation): {
  isFollowing: boolean;
  isFollower: boolean;
} {
  return {
    isFollowing: relation === "following" || relation === "mutual",
    isFollower: relation === "followsYou" || relation === "mutual",
  };
}

/** The privacy settings that hide lists and activity from someone who does not follow. */
const HIDING = new Set(["PRIVATE", "FOLLOWER_REQUESTS"]);

/** Whether a profile's lists and activity are closed to this viewer: hidden by its owner, not their own, not followed. */
export function profileHidden(
  user: FollowFlags & { id: number; privacy?: string | null },
  viewerId: number | null | undefined,
): boolean {
  if (!user.privacy || !HIDING.has(user.privacy)) return false;
  if (isSelf(viewerId, user.id)) return false;
  return user.isFollowing !== true;
}

/** The closed union of badge keys, literal per branch so `i18nKeys.test.ts` can see them. */
export type RelationBadgeKey = "social.badgeMutual" | "social.badgeFollowsYou";

/** The i18n key for a relation's badge, or null when there is nothing to say. */
export function relationBadgeKey(relation: FollowRelation): RelationBadgeKey | null {
  if (relation === "mutual") return "social.badgeMutual";
  if (relation === "followsYou") return "social.badgeFollowsYou";
  // "following" needs no badge: the button already says so, and labelling both says the same thing twice.
  return null;
}

/** Whether the viewer is looking at themselves; by id, never by name, since AniList lets a user rename. */
export function isSelf(viewerId: number | null | undefined, userId: number): boolean {
  return viewerId != null && viewerId === userId;
}
