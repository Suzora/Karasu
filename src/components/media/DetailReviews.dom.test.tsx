import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { deleteReview, myReview, rateReview, reviews, saveReview, type ReviewRow } from "@/api/social";
import { DetailReviews } from "./DetailReviews";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  reviews: vi.fn(),
  myReview: vi.fn(),
  deleteReview: vi.fn(),
  rateReview: vi.fn(),
  saveReview: vi.fn(),
}));

const row = (id: number, user: { id: number; name: string }, summary: string): ReviewRow => ({ id, summary, body: "Body", rating: 1, ratingAmount: 2, userRating: "NO_VOTE", score: 80, createdAt: 1, siteUrl: null, user: { ...user, avatar: null } as ReviewRow["user"] });
const user = () => userEvent.setup({ delay: null });

describe("an own review under a title", () => {
  beforeEach(() => {
    signIn();
    vi.mocked(reviews).mockResolvedValue({
      pageInfo: { total: 2, currentPage: 1, lastPage: 1, hasNextPage: false },
      reviews: [row(1, { id: 2, name: "Mikan" }, "Theirs"), row(2, { id: 6421433, name: "Kyusetzu" }, "Mine")],
    });
  });
  afterEach(signOut);

  it("opens the composer it was written in", async () => {
    vi.mocked(myReview).mockResolvedValue({ id: 2, summary: "Mine", body: "Body", score: 80, private: false });
    renderWithProviders(<DetailReviews mediaId={5} />);
    await screen.findByText("Mine");
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    expect(await screen.findByRole("dialog", { name: "review.editTitle" })).toBeInTheDocument();
  });

  it("offers no new one where AniList takes none, and leaves the own one editable", async () => {
    renderWithProviders(<DetailReviews mediaId={5} closed />);
    await screen.findByText("Mine");
    expect(screen.getByText("detail.reviewsClosed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "review.write" })).toBeNull();
    expect(screen.getByRole("button", { name: "social.editPost" })).toBeInTheDocument();
  });

  it("goes once the question is confirmed, and the others stay", async () => {
    vi.mocked(deleteReview).mockResolvedValue(undefined);
    renderWithProviders(<DetailReviews mediaId={5} />);
    await screen.findByText("Mine");
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    await user().click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "social.deletePost" }));
    expect(deleteReview).toHaveBeenCalledExactlyOnceWith(2);
    await waitFor(() => expect(screen.queryByText("Mine")).toBeNull());
    expect(screen.getByText("Theirs")).toBeInTheDocument();
    expect(reviews).toHaveBeenCalledOnce();
  });

  /** A vote between two requests moves a review from one page onto the next. */
  it("shows a review once when two pages both bring it", async () => {
    const info = { total: 3, lastPage: 2 };
    const theirs = (id: number, summary: string) => row(id, { id: 2, name: "Mikan" }, summary);
    vi.mocked(reviews).mockImplementation((_, n = 1) =>
      Promise.resolve(
        n === 1
          ? { pageInfo: { ...info, currentPage: 1, hasNextPage: true }, reviews: [theirs(1, "First"), theirs(3, "Moved")] }
          : { pageInfo: { ...info, currentPage: 2, hasNextPage: false }, reviews: [theirs(3, "Moved"), theirs(4, "Last")] },
      ),
    );
    renderWithProviders(<DetailReviews mediaId={5} />);
    await user().click(await screen.findByRole("button", { name: "social.loadMorePlain" }));
    expect(await screen.findByText("Last")).toBeInTheDocument();
    expect(screen.getAllByText("Moved")).toHaveLength(1);
  });
});

/** The search and the profiles keep their review lists until asked to drop them, so what changes here has to reach them. */
describe("a review shown in the lists across titles too", () => {
  const feedKey = ["social", "reviewFeed", 6421433, undefined, undefined];
  const bodyKey = ["social", "reviewBody", 2];
  const { body: _, ...mine } = row(2, { id: 6421433, name: "Kyusetzu" }, "Mine");
  const open = async () => {
    const { queryClient } = renderWithProviders(<DetailReviews mediaId={5} />);
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    queryClient.setQueryData(feedKey, { pages: [{ pageInfo: {}, reviews: [mine, { ...mine, id: 9 }] }], pageParams: [1] });
    queryClient.setQueryData(bodyKey, { body: "Old text", siteUrl: null });
    await screen.findByText("Mine");
    return queryClient;
  };

  beforeEach(() => {
    signIn();
    vi.mocked(reviews).mockReset().mockResolvedValue({
      pageInfo: { total: 1, currentPage: 1, lastPage: 1, hasNextPage: false },
      reviews: [row(2, { id: 6421433, name: "Kyusetzu" }, "Mine")],
    });
  });
  afterEach(signOut);

  it("goes from them when it is deleted", async () => {
    vi.mocked(deleteReview).mockResolvedValue(undefined);
    const queryClient = await open();
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    await user().click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "social.deletePost" }));
    await waitFor(() => expect(queryClient.getQueryData(feedKey)).toMatchObject({ pages: [{ reviews: [{ id: 9 }] }] }));
  });

  it("is read again, text included, once it was edited", async () => {
    vi.mocked(myReview).mockResolvedValue({ id: 2, summary: "Mine, a summary long enough", body: "Body ".repeat(500), score: 80, private: false });
    vi.mocked(saveReview).mockResolvedValue(2);
    const queryClient = await open();
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    await screen.findByRole("dialog", { name: "review.editTitle" });
    await user().click(screen.getByRole("button", { name: "review.publish" }));
    await waitFor(() => expect(saveReview).toHaveBeenCalledOnce());
    await waitFor(() => expect(queryClient.getQueryData(feedKey)).toBeUndefined());
    expect(queryClient.getQueryData(bodyKey)).toBeUndefined();
  });

  it("carries a vote given under the title", async () => {
    vi.mocked(rateReview).mockResolvedValue({ rating: 2, ratingAmount: 3, userRating: "UP_VOTE" });
    const queryClient = await open();
    await user().click(screen.getByRole("button", { name: "review.voteUp" }));
    await waitFor(() => expect(queryClient.getQueryData(feedKey)).toMatchObject({ pages: [{ reviews: [{ userRating: "UP_VOTE" }, { userRating: "NO_VOTE" }] }] }));
  });
});
