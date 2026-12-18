import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { toggleActivitySubscription } from "@/api/social";
import { normalizeActivity, type FeedItem } from "@/lib/activity";
import { ActivityCard } from "./ActivityCard";

vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  toggleActivitySubscription: vi.fn(),
}));

const raw = {
  __typename: "TextActivity",
  id: 7,
  text: "Hello",
  createdAt: 1,
  likeCount: 0,
  isLiked: false,
  isSubscribed: false,
  replyCount: 0,
  siteUrl: "https://anilist.co/activity/7",
  user: { id: 2, name: "Mikan", avatar: null, isFollowing: null, isFollower: null },
};
const item = (subscribed: boolean): FeedItem => normalizeActivity({ ...raw, isSubscribed: subscribed })!;

/** The bell in an activity's reaction row: AniList notifies a subscriber of every new reply. */
describe("subscribing to an activity", () => {
  beforeEach(() => vi.mocked(toggleActivitySubscription).mockReset());
  afterEach(signOut);

  it("subscribes, and the cached activity follows AniList's answer", async () => {
    signIn();
    vi.mocked(toggleActivitySubscription).mockResolvedValue({ id: 7, isSubscribed: true });
    const { queryClient } = renderWithProviders(<ActivityCard item={item(false)} />);
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    queryClient.setQueryData(["social", "activity", 7], raw);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "social.subscribeActivity" }));
    expect(toggleActivitySubscription).toHaveBeenCalledExactlyOnceWith(7, true);
    await waitFor(() => expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ isSubscribed: true }));
  });

  it("names the way out once subscribed", async () => {
    signIn();
    vi.mocked(toggleActivitySubscription).mockResolvedValue({ id: 7, isSubscribed: false });
    renderWithProviders(<ActivityCard item={item(true)} />);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "social.unsubscribeActivity" }));
    expect(toggleActivitySubscription).toHaveBeenCalledExactlyOnceWith(7, false);
  });

  it("is absent without an account and from a row of one's own entries", () => {
    const { unmount } = renderWithProviders(<ActivityCard item={item(false)} />);
    expect(screen.queryByRole("button", { name: "social.subscribeActivity" })).toBeNull();
    unmount();
    signIn();
    renderWithProviders(<ActivityCard item={item(false)} variant="row" />);
    expect(screen.queryByRole("button", { name: "social.subscribeActivity" })).toBeNull();
  });
});
