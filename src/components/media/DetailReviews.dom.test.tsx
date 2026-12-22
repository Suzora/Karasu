import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { deleteReview, myReview, reviews, type ReviewRow } from "@/api/social";
import { DetailReviews } from "./DetailReviews";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  reviews: vi.fn(),
  myReview: vi.fn(),
  deleteReview: vi.fn(),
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
