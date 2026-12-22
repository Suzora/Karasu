import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { activityReplies, saveActivityReply, type ActivityReply } from "@/api/social";
import { normalizeActivity } from "@/lib/activity";
import { ActivityCard } from "./ActivityCard";

vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  activityReplies: vi.fn(),
  saveActivityReply: vi.fn(),
}));

const someone = { id: 2, name: "Mikan", avatar: null, isFollowing: null, isFollower: null };
const item = normalizeActivity({ __typename: "TextActivity", id: 7, text: "Hello", createdAt: 1, likeCount: 0, isLiked: false, replyCount: 3, siteUrl: "https://anilist.co/activity/7", user: someone })!;
const reply = (id: number): ActivityReply => ({ id, text: `reply ${id}`, createdAt: 1, likeCount: 0, isLiked: false, user: someone });
const page = (ids: number[], currentPage: number, hasNextPage: boolean) => ({ pageInfo: { total: 5000, currentPage, lastPage: 100, hasNextPage }, replies: ids.map(reply) });
const shown = () => screen.getAllByText(/^reply \d+$/).map((el) => el.textContent);
const user = () => userEvent.setup({ delay: null });

/** AniList answers a page of replies at most, oldest first; the rest is one press away. */
describe("an activity with more replies than one page", () => {
  beforeEach(() => {
    signIn();
    vi.mocked(activityReplies).mockReset();
  });
  afterEach(signOut);

  it("brings the next page on the button alone, and ends with the last one", async () => {
    vi.mocked(activityReplies).mockImplementation((_, n = 1) => Promise.resolve(n === 1 ? page([1, 2], 1, true) : page([3], 2, false)));
    renderWithProviders(<ActivityCard item={item} openReplies />);
    await screen.findByText("reply 2");
    expect(activityReplies).toHaveBeenCalledOnce();
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    await screen.findByText("reply 3");
    expect(shown()).toEqual(["reply 1", "reply 2", "reply 3"]);
    expect(activityReplies).toHaveBeenLastCalledWith(7, 2);
    expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
  });

  it("keeps an own new reply at the end, once, when the page holding it arrives", async () => {
    vi.mocked(activityReplies).mockImplementation((_, n = 1) => Promise.resolve(n === 1 ? page([1, 2], 1, true) : page([3, 4], 2, false)));
    vi.mocked(saveActivityReply).mockResolvedValue(reply(4));
    renderWithProviders(<ActivityCard item={item} openReplies />);
    await screen.findByText("reply 2");
    await user().type(screen.getByPlaceholderText("social.replyPlaceholder"), "hi");
    await user().click(screen.getByRole("button", { name: "social.postReply" }));
    await screen.findByText("reply 4");
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    await waitFor(() => expect(shown()).toEqual(["reply 1", "reply 2", "reply 3", "reply 4"]));
  });

  it("keeps the replies and the button when the next page fails", async () => {
    vi.mocked(activityReplies).mockResolvedValueOnce(page([1, 2], 1, true)).mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce(page([3], 2, false));
    renderWithProviders(<ActivityCard item={item} openReplies />);
    await user().click(await screen.findByRole("button", { name: "social.loadMorePlain" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(shown()).toEqual(["reply 1", "reply 2"]);
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    await screen.findByText("reply 3");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
