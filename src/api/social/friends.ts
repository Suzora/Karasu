import type { MediaListStatus } from "../types";
import { currentScoreFormat, gql } from "../anilist";
import { PAGE_INFO, type PageInfo } from "./shared";

/** What the people the viewer follows have a title on; without a token AniList ignores `isFollowing`. */
export const FRIENDS_QUERY = `
query ($mediaId: Int!, $page: Int, $scoreFormat: ScoreFormat) {
  Page(page: $page, perPage: 24) {
    ${PAGE_INFO}
    mediaList(mediaId: $mediaId, isFollowing: true, sort: UPDATED_TIME_DESC) {
      id
      status
      progress
      score(format: $scoreFormat)
      user { id name avatar { medium } }
    }
  }
}`;

export interface FriendEntry {
  id: number;
  status: MediaListStatus | null;
  progress: number | null;
  /** In the viewer's own score format; 0 is unscored. */
  score: number | null;
  user: { id: number; name: string; avatar: { medium: string | null } | null };
}

export async function mediaFriends(mediaId: number, page: number): Promise<{ pageInfo: PageInfo; entries: FriendEntry[] }> {
  const data = await gql<{ Page: { pageInfo: PageInfo; mediaList: (FriendEntry | null)[] | null } }>(
    FRIENDS_QUERY,
    { mediaId, page, scoreFormat: currentScoreFormat() },
    { source: "mediaFriends" },
  );
  return { pageInfo: data.Page.pageInfo, entries: (data.Page.mediaList ?? []).filter((e) => e !== null) };
}
