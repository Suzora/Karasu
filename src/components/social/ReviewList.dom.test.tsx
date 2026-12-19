import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { rateReview, reviewBody, reviewFeed, type FeedReview } from "@/api/social";
import { useContentFilter } from "@/stores/contentFilter";
import { ReviewList } from "./ReviewList";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  reviewFeed: vi.fn(),
  reviewBody: vi.fn(),
  rateReview: vi.fn(),
}));

const row = (id: number, over: Partial<FeedReview> = {}): FeedReview => ({
  id,
  summary: `Summary ${id}`,
  rating: 1,
  ratingAmount: 2,
  userRating: "NO_VOTE",
  score: 80,
  createdAt: 1,
  siteUrl: null,
  private: false,
  user: { id: 7, name: "Mikan", avatar: null, isFollowing: null, isFollower: null },
  media: { id: 100 + id, type: "ANIME", title: { romaji: `Title ${id}`, english: null, native: null }, coverImage: { large: null }, format: "TV", genres: [], isAdult: false } as FeedReview["media"],
  ...over,
});
const page = (reviews: FeedReview[], currentPage = 1, hasNextPage = false) => ({ pageInfo: { total: 5000, currentPage, lastPage: 250, hasNextPage }, reviews });
const user = () => userEvent.setup({ delay: null });

describe("reviews across titles", () => {
  beforeEach(() => {
    signIn();
    useContentFilter.setState({ level: "off", ready: true, error: null });
    vi.mocked(reviewFeed).mockReset().mockResolvedValue(page([row(1), row(2)]));
    vi.mocked(reviewBody).mockReset().mockResolvedValue({ body: "The whole essay", siteUrl: null });
    vi.mocked(rateReview).mockReset();
  });
  afterEach(() => {
    signOut();
    useContentFilter.setState({ level: "strict", ready: false, error: null });
  });

  it("names the title and the writer, and asks for the text only once it is opened", async () => {
    renderWithProviders(<ReviewList filter={{}} empty="none" />);
    expect((await screen.findAllByRole("link", { name: "Title 1" }))[0]).toHaveAttribute("href", "/media/101");
    expect(screen.getAllByText("Mikan")).toHaveLength(2);
    expect(reviewBody).not.toHaveBeenCalled();
    const summary = screen.getByRole("button", { name: "Summary 1" });
    await user().click(summary);
    expect(await screen.findByText("The whole essay")).toBeInTheDocument();
    await user().click(summary);
    await user().click(summary);
    expect(reviewBody).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("leaves the writer out on their own profile and marks a private review", async () => {
    vi.mocked(reviewFeed).mockResolvedValue(page([row(1, { private: true }), row(2)]));
    renderWithProviders(<ReviewList filter={{ userId: 7 }} empty="none" />);
    await screen.findByText("Summary 1");
    expect(reviewFeed).toHaveBeenCalledExactlyOnceWith({ userId: 7 }, 1);
    expect(screen.queryByText("Mikan")).toBeNull();
    expect(screen.getAllByText("review.privateLabel")).toHaveLength(1);
  });

  /** A review written between two pages pushes the last of the first page onto the second. */
  it("loads another page on the button and shows a review once", async () => {
    vi.mocked(reviewFeed).mockImplementation((_, n) => Promise.resolve(n === 1 ? page([row(1), row(2)], 1, true) : page([row(2), row(3)], 2)));
    renderWithProviders(<ReviewList filter={{}} empty="none" />);
    await user().click(await screen.findByRole("button", { name: "social.loadMorePlain" }));
    expect(await screen.findByText("Summary 3")).toBeInTheDocument();
    expect(screen.getAllByText("Summary 2")).toHaveLength(1);
  });

  it("hides what the content filter hides, and says so", async () => {
    useContentFilter.setState({ level: "strict", ready: true, error: null });
    const media = { ...row(1).media!, isAdult: true };
    vi.mocked(reviewFeed).mockResolvedValue(page([row(1, { media }), row(2)]));
    renderWithProviders(<ReviewList filter={{}} empty="none" />);
    await screen.findByText("Summary 2");
    expect(screen.queryByText("Summary 1")).toBeNull();
    expect(screen.getByText(/list\.hiddenAdult/)).toBeInTheDocument();
  });

  it("keeps a vote on the card that took it", async () => {
    vi.mocked(rateReview).mockResolvedValue({ rating: 2, ratingAmount: 3, userRating: "UP_VOTE" });
    renderWithProviders(<ReviewList filter={{}} empty="none" />);
    await screen.findByText("Summary 1");
    await user().click(screen.getAllByRole("button", { name: "review.voteUp" })[0]);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "review.voteUp" })[0]).toHaveAttribute("aria-pressed", "true"));
    expect(rateReview).toHaveBeenCalledExactlyOnceWith(1, "UP_VOTE");
    expect(screen.getAllByRole("button", { name: "review.voteUp" })[1]).toHaveAttribute("aria-pressed", "false");
  });

  it("offers no vote without an account, and says when there is nothing", async () => {
    signOut();
    const { unmount } = renderWithProviders(<ReviewList filter={{}} empty="none" />);
    await screen.findByText("Summary 1");
    expect(screen.queryByRole("button", { name: "review.voteUp" })).toBeNull();
    unmount();
    vi.mocked(reviewFeed).mockResolvedValue(page([]));
    renderWithProviders(<ReviewList filter={{ userId: 8 }} empty="nothing written" />);
    expect(await screen.findByText("nothing written")).toBeInTheDocument();
  });
});
