import type { MediaListStatus, MediaType } from "../types";
import type { FriendRow } from "@/lib/popularFriends";
import { currentScoreFormat, gql } from "../anilist";
import { PAGE_INFO, SOCIAL_MEDIA, type PageInfo, type SocialMedia } from "./shared";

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

const POPULAR_ROWS = `mediaList(isFollowing: true, status_in: [CURRENT, REPEATING], type: $type, sort: UPDATED_TIME_DESC) {
      progress
      user { id name avatar { medium } }
      media { ${SOCIAL_MEDIA} }
    }`;

/** Three pages at once, since AniList answers with the viewer's own entries among them and those are dropped. */
export const POPULAR_FRIENDS_QUERY = `
query ($type: MediaType!) {
  first: Page(page: 1, perPage: 50) {
    ${POPULAR_ROWS}
  }
  second: Page(page: 2, perPage: 50) {
    ${POPULAR_ROWS}
  }
  third: Page(page: 3, perPage: 50) {
    ${POPULAR_ROWS}
  }
}`;

/** What the people the viewer follows are on, newest first; kept in memory only, never in the disk cache. */
export async function popularFriends(type: MediaType): Promise<FriendRow<SocialMedia>[]> {
  type Rows = { mediaList: (FriendRow<SocialMedia> | null)[] | null } | null;
  const data = await gql<{ first: Rows; second: Rows; third: Rows }>(POPULAR_FRIENDS_QUERY, { type }, { source: "popularFriends" });
  return [data.first, data.second, data.third].flatMap((p) => p?.mediaList ?? []).filter((e) => e !== null);
}
