import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { useContentFilter } from "@/stores/contentFilter";

const social = vi.hoisted(() => ({
  activities: vi.fn(),
  activityReplies: vi.fn(),
  singleActivity: vi.fn(),
  reviewFeed: vi.fn(),
  reviews: vi.fn(),
  titleThreads: vi.fn(),
  mediaFriends: vi.fn(),
  popularFriends: vi.fn(),
  likers: vi.fn(),
  userProfile: vi.fn(),
  thread: vi.fn(),
  threadComments: vi.fn(),
}));
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  setBlockedUser: () => Promise.resolve(null),
}));
vi.mock("@/api/social", async (orig) => ({ ...(await orig<typeof import("@/api/social")>()), ...social }));

import { DetailForum } from "@/components/media/DetailForum";
import { DetailFriends } from "@/components/media/DetailFriends";
import { DetailReviews } from "@/components/media/DetailReviews";
import { PopularFriendsList } from "@/components/search/PopularFriends";
import Activity from "@/pages/Activity";
import Thread from "@/pages/Thread";
import UserProfile from "@/pages/UserProfile";
import { ActivityFeed } from "./ActivityFeed";
import { LikersButton } from "./Likers";
import { ReviewList } from "./ReviewList";
import { ThreadList } from "./ThreadList";
import { UserList } from "./UserList";

const person = (id: number, name: string) => ({ id, name, avatar: null, isFollowing: null, isFollower: null });
const troll = person(7, "Troll");
const mikan = person(8, "Mikan");
const hoshi = person(9, "Hoshi");
const pageInfo = { total: 2, currentPage: 1, lastPage: 1, hasNextPage: false };
const post = (id: number, user: object, text: string) => ({ __typename: "TextActivity", id, text, createdAt: 1, likeCount: 0, isLiked: false, replyCount: 2, siteUrl: `https://anilist.co/activity/${id}`, user });
const reply = (id: number, user: object, text: string) => ({ id, text, createdAt: 1, likeCount: 0, isLiked: false, user });
const review = (id: number, user: object, summary: string) => ({ id, summary, body: null, rating: 0, ratingAmount: 0, userRating: null, score: 80, createdAt: 1, siteUrl: null, user, media: null });
const comment = (id: number, user: object, text: string, kids: unknown[] = []) => ({ id, comment: text, likeCount: 0, isLiked: false, createdAt: 1, siteUrl: `https://anilist.co/c/${id}`, user, childComments: kids });
const title = { romaji: "Some Show", english: null, native: null };
const user = () => userEvent.setup({ delay: null });
const block = (...who: { id: number; name: string }[]) =>
  useBlockedUsers.setState({ users: who.map(({ id, name }) => ({ id, name })), ids: new Set(who.map((w) => w.id)) });
const at = (path: string, route: string, element: ReactElement) =>
  renderWithProviders(
    <Routes>
      <Route path={path} element={element} />
    </Routes>,
    { route },
  );

beforeEach(() => {
  signIn();
  block(troll);
  useContentFilter.setState({ level: "off", ready: true });
});
afterEach(() => {
  signOut();
  block();
});

/** Every list a blocked person could turn up in, asked the same way: the other's row stands, theirs does not. */
describe("a blocked person is left out of", () => {
  const rows: [string, () => void, () => ReactElement][] = [
    [
      "the activity feed",
      () => social.activities.mockResolvedValue({ pageInfo, activities: [post(1, troll, "from the Troll"), post(2, mikan, "fine")] }),
      () => <ActivityFeed queryKey={["b", "feed"]} source={{ userId: 1 }} emptyTitle="none" />,
    ],
    [
      "the review feed",
      () => social.reviewFeed.mockResolvedValue({ pageInfo, reviews: [review(1, troll, "bad"), review(2, mikan, "good")] }),
      () => <ReviewList filter={{ mediaType: "ANIME" } as Parameters<typeof ReviewList>[0]["filter"]} empty="none" />,
    ],
    [
      "a title's reviews",
      () => social.reviews.mockResolvedValue({ pageInfo, reviews: [review(1, troll, "bad"), review(2, mikan, "good")] }),
      () => <DetailReviews mediaId={1} />,
    ],
    [
      "a list of people",
      () => {},
      () => <UserList queryKey={["b", "people"]} fetchPage={() => Promise.resolve({ pageInfo, users: [troll, mikan] })} emptyTitle="none" />,
    ],
    [
      "the friends on a title",
      () => social.mediaFriends.mockResolvedValue({ pageInfo, entries: [troll, mikan].map((u, i) => ({ id: i + 1, status: "CURRENT", progress: 1, score: 0, user: u })) }),
      () => <DetailFriends mediaId={1} type="ANIME" total={12} />,
    ],
    [
      "what friends are on",
      () =>
        social.popularFriends.mockResolvedValue(
          [troll, mikan, hoshi].map((u) => ({ progress: 1, user: u, media: { id: 5, title, coverImage: { large: null }, isAdult: false, genres: [] } })),
        ),
      () => <PopularFriendsList type="ANIME" />,
    ],
  ];

  it.each(rows)("%s", async (_name, answer, make) => {
    answer();
    renderWithProviders(make());
    expect((await screen.findAllByText(/Mikan/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Troll/)).toBeNull();
  });

  it("the names behind a like", async () => {
    social.likers.mockResolvedValue({ pageInfo, users: [troll, mikan] });
    renderWithProviders(<LikersButton id={1} type="ACTIVITY" likeCount={2} className="" />);
    await user().click(screen.getByRole("button"));
    expect(await screen.findByText("Mikan")).toBeInTheDocument();
    expect(screen.queryByText("Troll")).toBeNull();
    // Someone Karasu hides is not someone AniList failed to name.
    expect(screen.queryByText(/social\.likersMore/)).toBeNull();
  });

  it("the forum's lists and a title's threads", async () => {
    const thread = (id: number, by: typeof troll, name: string) => ({ id, title: name, replyCount: 0, viewCount: 0, likeCount: 0, isLiked: false, isLocked: false, isSticky: false, repliedAt: 1, createdAt: 1, siteUrl: null, user: by, replyUser: null, categories: null });
    const threads = [thread(1, troll, "Bait"), thread(2, mikan, "Best girl?")];
    social.titleThreads.mockResolvedValue({ pageInfo, threads });
    renderWithProviders(
      <>
        <ThreadList queryKey={["b", "threads"]} fetchPage={() => Promise.resolve({ pageInfo, threads })} emptyTitle="none" />
        <DetailForum media={{ id: 7, title, type: "ANIME" }} entry={null} />
      </>,
    );
    await waitFor(() => expect(screen.getAllByText("Best girl?")).toHaveLength(2));
    expect(screen.queryByText("Bait")).toBeNull();
  });
});

describe("a blocked person's part of a conversation", () => {
  it("leaves one line in an activity's replies, and is read on a press", async () => {
    social.singleActivity.mockResolvedValue(post(1, mikan, "a post"));
    social.activityReplies.mockResolvedValue({ pageInfo, replies: [reply(1, troll, "go away"), reply(2, hoshi, "nice one")] });
    at("/activity/:id", "/activity/1", <Activity />);
    expect(await screen.findByText("nice one")).toBeInTheDocument();
    expect(screen.queryByText("go away")).toBeNull();
    expect(screen.getByText("social.hiddenReply")).toBeInTheDocument();
    await user().click(screen.getByRole("button", { name: "social.showHidden" }));
    expect(screen.getByText("go away")).toBeInTheDocument();
  });

  it("leaves one line in a thread, with the answers beneath it still there", async () => {
    social.thread.mockResolvedValue({ id: 44, title: "Old title", body: "A calm start", replyCount: 2, viewCount: 1, likeCount: 0, isLiked: false, isLocked: false, isSticky: false, isSubscribed: false, createdAt: 1, siteUrl: "https://anilist.co/t/44", replyCommentId: 1, replyUser: null, user: mikan, categories: [], mediaCategories: [] });
    social.threadComments.mockResolvedValue({ pageInfo, comments: [comment(1, troll, "rude words", [comment(2, hoshi, "calm answer")])] });
    at("/thread/:id", "/thread/44", <Thread />);
    expect(await screen.findByText("calm answer")).toBeInTheDocument();
    expect(screen.queryByText("rude words")).toBeNull();
    await user().click(screen.getByRole("button", { name: "social.showHidden" }));
    expect(screen.getByText("rude words")).toBeInTheDocument();
  });

  it("hides the opening post of a thread they started, and not the comments of others", async () => {
    social.thread.mockResolvedValue({ id: 44, title: "Old title", body: "rude start", replyCount: 1, viewCount: 1, likeCount: 0, isLiked: false, isLocked: false, isSticky: false, isSubscribed: false, createdAt: 1, siteUrl: "https://anilist.co/t/44", replyCommentId: 1, replyUser: null, user: troll, categories: [], mediaCategories: [] });
    social.threadComments.mockResolvedValue({ pageInfo, comments: [comment(1, hoshi, "calm answer")] });
    at("/thread/:id", "/thread/44", <Thread />);
    expect(await screen.findByText("calm answer")).toBeInTheDocument();
    expect(screen.getByText("social.hiddenThread")).toBeInTheDocument();
    expect(screen.queryByText("rude start")).toBeNull();
    expect(screen.queryByText("Troll")).toBeNull();
  });
});

describe("a page of a blocked person", () => {
  const notice = 'social.blocked:{"name":"Troll"}';

  it("says so in place of the profile, and Unblock brings it back", async () => {
    social.userProfile.mockResolvedValue({ ...troll, siteUrl: "https://anilist.co/user/Troll", isBlocked: false, privacy: "PUBLIC", previousNames: [], options: null, mediaListOptions: { scoreFormat: "POINT_10" }, statistics: null, favourites: null });
    at("/user/:name", "/user/Troll", <UserProfile />);
    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Troll" })).toBeNull();
    await user().click(screen.getByRole("button", { name: "social.unblock" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Troll" })).toBeInTheDocument();
  });

  it("says so in place of a single activity", async () => {
    social.singleActivity.mockResolvedValue(post(1, troll, "from the Troll"));
    at("/activity/:id", "/activity/1", <Activity />);
    expect(await screen.findByText(notice)).toBeInTheDocument();
    expect(screen.queryByText("from the Troll")).toBeNull();
  });
});

describe("the list a block is managed from", () => {
  it("keeps a blocked follower on the viewer's own list, where they can be removed", async () => {
    renderWithProviders(<UserList queryKey={["b", "own"]} fetchPage={() => Promise.resolve({ pageInfo, users: [troll, mikan] })} emptyTitle="none" onRemove={() => {}} />);
    expect(await screen.findByText("Troll")).toBeInTheDocument();
  });

  it("takes effect on what is already on screen, without asking AniList again", async () => {
    block();
    social.activities.mockReset().mockResolvedValue({ pageInfo, activities: [post(1, troll, "from the Troll"), post(2, mikan, "fine")] });
    renderWithProviders(<ActivityFeed queryKey={["b", "live"]} source={{ userId: 1 }} emptyTitle="none" />);
    expect(await screen.findByText("from the Troll")).toBeInTheDocument();
    act(() => block(troll));
    expect(screen.queryByText("from the Troll")).toBeNull();
    expect(social.activities).toHaveBeenCalledOnce();
  });
});
