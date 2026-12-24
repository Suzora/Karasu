import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { activityReplies, deleteActivity, deleteActivityReply, editActivityReply, editTextActivity, toggleActivitySubscription } from "@/api/social";
import { normalizeActivity, type FeedItem } from "@/lib/activity";
import { ActivityCard } from "./ActivityCard";

vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  toggleActivitySubscription: vi.fn(),
  activityReplies: vi.fn(),
  deleteActivity: vi.fn(),
  deleteActivityReply: vi.fn(),
  editActivityReply: vi.fn(),
  editTextActivity: vi.fn(),
}));
vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));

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

const mine = { id: 6421433, name: "Kyusetzu", avatar: null, isFollowing: null, isFollower: null };
const user = () => userEvent.setup({ delay: null });
const keep = (qc: ReturnType<typeof renderWithProviders>["queryClient"]) => {
  qc.setQueryDefaults(["social"], { gcTime: Infinity });
  qc.setQueryData(["social", "activity", 7], { ...raw, user: mine, replyCount: 1 });
};
const confirm = () => user().click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "social.deletePost" }));

describe("an own status update", () => {
  beforeEach(() => void signIn());
  afterEach(signOut);
  const own = normalizeActivity({ ...raw, user: mine })!;

  it("carries no actions on somebody else's", () => {
    renderWithProviders(<ActivityCard item={item(false)} />);
    expect(screen.queryByRole("button", { name: "social.editPost" })).toBeNull();
  });

  it("is edited where it stands", async () => {
    vi.mocked(editTextActivity).mockResolvedValue("Hello again");
    const { queryClient } = renderWithProviders(<ActivityCard item={own} />);
    keep(queryClient);
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    await user().type(screen.getByDisplayValue("Hello"), " again");
    await user().click(screen.getByRole("button", { name: "common.save" }));
    expect(editTextActivity).toHaveBeenCalledExactlyOnceWith(7, "Hello again");
    await waitFor(() => expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ text: "Hello again" }));
  });

  it("leaves every cached feed once deleted", async () => {
    vi.mocked(deleteActivity).mockResolvedValue(true);
    const { queryClient } = renderWithProviders(<ActivityCard item={own} />);
    keep(queryClient);
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    await confirm();
    expect(deleteActivity).toHaveBeenCalledExactlyOnceWith(7);
    await waitFor(() => expect(queryClient.getQueryData(["social", "activity", 7])).toBeNull());
  });

  it("stays when AniList says it deleted nothing", async () => {
    vi.mocked(deleteActivity).mockResolvedValue(false);
    const { queryClient } = renderWithProviders(<ActivityCard item={own} />);
    keep(queryClient);
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    await confirm();
    await waitFor(() => expect(deleteActivity).toHaveBeenCalledOnce());
    expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ text: "Hello" });
  });
});

const pageInfo = { total: 2, currentPage: 1, lastPage: 1, hasNextPage: false };

describe("an own reply", () => {
  beforeEach(() => {
    signIn();
    const reply = (id: number, text: string, by: object) => ({ id, text, createdAt: 1, likeCount: 0, isLiked: false, user: by });
    vi.mocked(activityReplies).mockResolvedValue({ pageInfo, replies: [reply(1, "Theirs", raw.user), reply(2, "My reply", mine)] } as Awaited<ReturnType<typeof activityReplies>>);
  });
  afterEach(signOut);

  it("is edited where it stands, and only the own one offers it", async () => {
    vi.mocked(editActivityReply).mockResolvedValue("My reply!");
    renderWithProviders(<ActivityCard item={item(false)} openReplies />);
    await screen.findByText("My reply");
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    await user().type(screen.getByDisplayValue("My reply"), "!");
    await user().click(screen.getByRole("button", { name: "common.save" }));
    expect(editActivityReply).toHaveBeenCalledExactlyOnceWith(7, 2, "My reply!");
    expect(await screen.findByText("My reply!")).toBeInTheDocument();
  });

  it("goes, and the activity's count follows", async () => {
    vi.mocked(deleteActivityReply).mockResolvedValue(undefined);
    const { queryClient } = renderWithProviders(<ActivityCard item={item(false)} openReplies />);
    keep(queryClient);
    await screen.findByText("My reply");
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    await confirm();
    expect(deleteActivityReply).toHaveBeenCalledExactlyOnceWith(2);
    await waitFor(() => expect(screen.queryByText("My reply")).toBeNull());
    expect(queryClient.getQueryData(["social", "activity", 7])).toMatchObject({ replyCount: 0 });
  });
});

/** A locked activity takes no replies, and Karasu offers no lock: AniList lets only its moderators set one. */
describe("an activity's reply lock", () => {
  beforeEach(() => void vi.mocked(activityReplies).mockResolvedValue({ pageInfo, replies: [] }));
  afterEach(signOut);
  const card = (over: object) => <ActivityCard item={normalizeActivity({ ...raw, ...over })!} openReplies />;

  it("says so in place of the reply field", async () => {
    signIn();
    renderWithProviders(card({ isLocked: true }));
    expect(await screen.findByText("social.repliesLocked")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("social.replyPlaceholder")).toBeNull();
  });

  it.each(["TextActivity", "ListActivity"])("offers no lock on an own %s", async (kind) => {
    signIn();
    const mine = { ...raw.user, id: 6421433 };
    renderWithProviders(card({ user: mine, __typename: kind, status: "completed", media: null }));
    expect(await screen.findByPlaceholderText("social.replyPlaceholder")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /lock/i })).toBeNull();
  });
});
