import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { likers, toggleLike } from "@/api/social";
import { LikeButton } from "./LikeButton";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  likers: vi.fn(),
  toggleLike: vi.fn(),
}));

const people = (...names: string[]) => names.map((name, i) => ({ id: i + 1, name, avatar: null }));
const page = (users: ReturnType<typeof people>, hasNextPage = false, currentPage = 1) => ({
  pageInfo: { total: 0, currentPage, hasNextPage },
  users,
});

/** One heart for the feed, the comments and the thread: named by its action, and inert without an account. */
describe("LikeButton", () => {
  it("names the action, not the state, and hands the press to a caller that keeps its own cache", async () => {
    const user = userEvent.setup({ delay: null });
    const onLike = vi.fn();
    signIn();
    const { rerender } = renderWithProviders(
      <LikeButton id={7} type="THREAD_COMMENT" likeCount={3} isLiked={false} onLike={onLike} />,
    );
    await user.click(screen.getByRole("button", { name: "social.like" }));
    expect(onLike).toHaveBeenCalledTimes(1);
    rerender(<LikeButton id={7} type="THREAD_COMMENT" likeCount={4} isLiked onLike={onLike} />);
    expect(screen.getByRole("button", { name: "social.unlike" })).toHaveAttribute("aria-pressed", "true");
    signOut();
  });

  it("offers no like without an account", () => {
    signOut();
    renderWithProviders(<LikeButton id={7} type="THREAD" likeCount={3} isLiked={false} />);
    expect(screen.queryByRole("button", { name: "social.like" })).toBeNull();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("moves the count on the activity's own page too", async () => {
    signIn();
    vi.mocked(toggleLike).mockResolvedValue({ id: 7, likeCount: 4, isLiked: true });
    const { queryClient } = renderWithProviders(<LikeButton id={7} type="ACTIVITY" likeCount={3} isLiked={false} />);
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    queryClient.setQueryData(["social", "activity", 7], { id: 7, likeCount: 3, isLiked: false });
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "social.like" }));
    await waitFor(() => expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ likeCount: 4, isLiked: true }));
    signOut();
  });
});

describe("who liked it", () => {
  beforeEach(() => vi.mocked(likers).mockReset());

  it("asks only once the count is pressed, and names them with the way to their profiles", async () => {
    vi.mocked(likers).mockResolvedValue(page(people("Mikan", "Sora")));
    renderWithProviders(<LikeButton id={7} type="ACTIVITY_REPLY" likeCount={2} isLiked={false} />);
    expect(likers).not.toHaveBeenCalled();
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /^social.likersOpen/ }));
    expect(await screen.findByRole("link", { name: /Mikan/ })).toHaveAttribute("href", "/user/Mikan");
    expect(likers).toHaveBeenCalledExactlyOnceWith(7, "ACTIVITY_REPLY", 1);
    expect(screen.queryByText(/^social.likersMore/)).toBeNull();
  });

  it("says when AniList counts more than it names", async () => {
    vi.mocked(likers).mockResolvedValue(page(people("Mikan")));
    renderWithProviders(<LikeButton id={7} type="THREAD" likeCount={5} isLiked={false} />);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /^social.likersOpen/ }));
    expect(await screen.findByText(/^social.likersMore/)).toBeInTheDocument();
  });

  it("fetches the next page on a press, never by itself", async () => {
    vi.mocked(likers).mockImplementation(async (_id, _type, n) => (n === 1 ? page(people("Mikan"), true) : page([{ id: 9, name: "Sora", avatar: null }], false, 2)));
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<LikeButton id={7} type="THREAD" likeCount={2} isLiked={false} />);
    await user.click(screen.getByRole("button", { name: /^social.likersOpen/ }));
    await user.click(await screen.findByRole("button", { name: "social.loadMorePlain" }));
    expect(await screen.findByRole("link", { name: /Sora/ })).toBeInTheDocument();
    expect(likers).toHaveBeenCalledTimes(2);
  });

  it("is plain text at zero, where there is nobody to name", () => {
    renderWithProviders(<LikeButton id={7} type="THREAD" likeCount={0} isLiked={false} />);
    expect(screen.queryByRole("button", { name: /^social.likersOpen/ })).toBeNull();
  });
});
