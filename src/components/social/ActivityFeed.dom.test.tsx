import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import type { ActivityPage } from "@/api/social";
import { renderWithProviders, settle } from "@/test/render";
import { useContentFilter } from "@/stores/contentFilter";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const fetchPage = vi.fn<(vars: unknown, page?: number, opts?: { source: string }) => Promise<ActivityPage>>();

vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  activities: (vars: unknown, page?: number, opts?: { source: string }) => fetchPage(vars, page, opts),
}));

import { ActivityFeed } from "./ActivityFeed";

const USER = { id: 1, name: "Kyusetzu", avatar: null, isFollowing: null, isFollower: null };
const text = (id: number) => ({ __typename: "TextActivity", id, text: `post ${id}`, createdAt: 100, likeCount: 0, isLiked: false, replyCount: 0, siteUrl: `https://anilist.co/activity/${id}`, user: USER });
const page = (ids: number[], hasNextPage: boolean): ActivityPage => ({
  pageInfo: { total: ids.length, currentPage: 1, lastPage: hasNextPage ? 2 : 1, hasNextPage },
  activities: ids.map(text),
});

afterEach(() => void vi.useRealTimers());

/** The feed the Overview's rail reuses: it may wait for the lists, names its request, and can draw plain rows. */
describe("ActivityFeed options", () => {
  it("does not request until enabled", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchPage.mockReset();
    fetchPage.mockResolvedValue(page([1], false));
    const { rerender } = renderWithProviders(
      <ActivityFeed queryKey={["own", 1]} source={{ userId: 1 }} enabled={false} emptyTitle="none" />,
    );
    await settle();
    expect(fetchPage).not.toHaveBeenCalled();
    rerender(<ActivityFeed queryKey={["own", 1]} source={{ userId: 1 }} enabled emptyTitle="none" />);
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(1));
  });

  it("sends the request under the source it is given", async () => {
    fetchPage.mockReset();
    fetchPage.mockResolvedValue(page([1], false));
    renderWithProviders(<ActivityFeed queryKey={["own", 2]} source={{ userId: 1 }} requestSource="ownActivity" emptyTitle="none" />);
    await waitFor(() => expect(fetchPage).toHaveBeenCalledWith({ userId: 1 }, 1, { source: "ownActivity" }));
  });

  it("draws rows without the owner's name or a card frame in the row variant", async () => {
    fetchPage.mockReset();
    fetchPage.mockResolvedValue(page([1], false));
    renderWithProviders(<ActivityFeed queryKey={["own", 3]} source={{ userId: 1 }} variant="row" emptyTitle="none" />);
    const post = await screen.findByText("post 1");
    const row = post.closest("article")!;
    expect(row).not.toHaveClass("rounded-panel");
    expect(screen.queryByText("Kyusetzu")).toBeNull();
  });

  /** The Overview shows a handful and grows on a press, so nobody scrolls through a feed inside a page. */
  it("shows a step of entries at a time and reveals the next on a press, asking AniList only once those run out", async () => {
    fetchPage.mockReset();
    fetchPage.mockResolvedValueOnce(page([1, 2, 3, 4, 5, 6, 7], true)).mockResolvedValueOnce(page([8, 9], false));
    renderWithProviders(<ActivityFeed queryKey={["own", 9]} source={{ userId: 1 }} step={5} emptyTitle="none" />);
    await screen.findByText("post 5");
    expect(screen.queryByText("post 6")).toBeNull();
    screen.getByRole("button", { name: "social.loadMorePlain" }).click();
    expect(await screen.findByText("post 7")).toBeInTheDocument();
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("post 9")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
  });

  it("pages by a button only", async () => {
    fetchPage.mockReset();
    fetchPage.mockResolvedValueOnce(page([1], true));
    renderWithProviders(<ActivityFeed queryKey={["own", 4]} source={{ userId: 1 }} variant="row" emptyTitle="none" />);
    expect(await screen.findByRole("button", { name: "social.loadMorePlain" })).toBeInTheDocument();
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("marks an author who supports AniList, and only by tier, never by the default badge", async () => {
    fetchPage.mockReset();
    const backer = { ...USER, id: 2, name: "Mikan", donatorTier: 2, donatorBadge: "Donator" };
    const plain = { ...USER, id: 3, name: "Hoshi", donatorTier: 0, donatorBadge: "Donator" };
    fetchPage.mockResolvedValue({
      ...page([], false),
      activities: [{ ...text(1), user: backer }, { ...text(2), user: plain }],
    });
    renderWithProviders(<ActivityFeed queryKey={["own", 10]} source={{ userId: 1 }} emptyTitle="none" />);
    await screen.findByText("post 2");
    expect(screen.getAllByText("Donator")).toHaveLength(1);
    expect(screen.getByText("Donator").closest("article")).toHaveTextContent("Mikan");
  });

  /** A post written between two requests moves the last of one page onto the next. */
  it("shows a post once when two pages both bring it", async () => {
    fetchPage.mockReset();
    fetchPage.mockResolvedValueOnce(page([3, 2], true)).mockResolvedValueOnce(page([2, 1], false));
    renderWithProviders(<ActivityFeed queryKey={["own", 11]} source={{ userId: 1 }} emptyTitle="none" />);
    (await screen.findByRole("button", { name: "social.loadMorePlain" })).click();
    expect(await screen.findByText("post 1")).toBeInTheDocument();
    expect(screen.getAllByText("post 2")).toHaveLength(1);
  });

  /** The content filter runs after the request, so a page can come out empty with more behind it. */
  it("still offers the next page when the filter hides all of the first", async () => {
    const adult = { __typename: "ListActivity", id: 5, status: "completed", progress: null, createdAt: 100, siteUrl: "", user: USER, media: { id: 9, type: "ANIME", title: { romaji: "Hidden", english: null, native: null }, coverImage: { large: null }, genres: [], isAdult: true } };
    useContentFilter.setState({ level: "strict" });
    fetchPage.mockReset();
    fetchPage.mockResolvedValueOnce({ ...page([], true), activities: [adult] }).mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce(page([4], false));
    renderWithProviders(<ActivityFeed queryKey={["own", 12]} source={{ userId: 1 }} emptyTitle="none" />);
    expect(await screen.findByText("none")).toBeInTheDocument();
    expect(fetchPage).toHaveBeenCalledOnce();
    screen.getByRole("button", { name: "social.loadMorePlain" }).click();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    screen.getByRole("button", { name: "social.loadMorePlain" }).click();
    expect(await screen.findByText("post 4")).toBeInTheDocument();
    expect(fetchPage.mock.calls.map((c) => c[1])).toEqual([1, 2, 2]);
    expect(screen.queryByText("none")).toBeNull();
  });
});
