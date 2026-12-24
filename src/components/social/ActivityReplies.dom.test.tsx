import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePostRules } from "@/stores/postRules";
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

  it("waits for the posting rules before the first reply", async () => {
    usePostRules.setState({ agreed: null });
    vi.mocked(saveActivityReply).mockReset();
    vi.mocked(activityReplies).mockResolvedValue(page([1], 1, false));
    renderWithProviders(<ActivityCard item={item} openReplies />);
    await user().type(await screen.findByPlaceholderText("social.replyPlaceholder"), "hi");
    await user().click(screen.getByRole("button", { name: "social.postReply" }));
    expect(usePostRules.getState().asking?.next).toBe("post");
    expect(saveActivityReply).not.toHaveBeenCalled();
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

  describe("while the list is asked for again", () => {
    /** Three of four pages on screen, and every later request held until the test answers it. */
    const threePages = async () => {
      vi.mocked(activityReplies).mockImplementation((_, n = 1) => Promise.resolve(page([n], n, true)));
      const { queryClient } = renderWithProviders(<ActivityCard item={item} openReplies />);
      for (const n of [1, 2]) {
        await screen.findByText(`reply ${n}`);
        await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
      }
      await screen.findByText("reply 3");
      const answer = new Map<number, () => void>();
      vi.mocked(activityReplies).mockReset().mockImplementation(
        (_, n = 1) => new Promise((resolve) => answer.set(n, () => resolve(page([n], n, n < 4)))),
      );
      return {
        refetch: () => act(async () => void queryClient.invalidateQueries({ queryKey: ["social", "activityReplies", 7] })),
        land: (n: number) => act(async () => answer.get(n)!()),
      };
    };
    const more = () => screen.getByRole("button", { name: /^social\.loadingMore$|^social\.loadMorePlain$/ });
    /** Presses once nothing is on its way, which is also when the list holds what the last answer brought. */
    const press = async () => {
      await waitFor(() => expect(more()).toBeEnabled());
      await user().click(more());
    };

    it("asks for no page until the first one is back", async () => {
      const { refetch, land } = await threePages();
      await refetch();
      await waitFor(() => expect(more()).toBeDisabled());
      await user().click(more());
      expect(activityReplies).toHaveBeenCalledOnce();
      await land(1);
      await press();
      expect(shown()).toEqual(["reply 1"]);
      expect(activityReplies).toHaveBeenLastCalledWith(7, 2);
    });

    it.each([
      ["before", [1, 4]],
      ["after", [4, 1]],
    ])("leaves no gap when the first page lands %s a page already asked for", async (_, order) => {
      const { refetch, land } = await threePages();
      await press();
      await refetch();
      for (const n of order) await land(n);
      await waitFor(() => expect(more()).toBeEnabled());
      expect(shown()).toEqual(["reply 1"]);
      for (const n of [2, 3, 4]) {
        await press();
        expect(activityReplies).toHaveBeenLastCalledWith(7, n);
        await land(n);
      }
      await screen.findByText("reply 4");
      expect(shown()).toEqual(["reply 1", "reply 2", "reply 3", "reply 4"]);
      expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
    });
  });
});
