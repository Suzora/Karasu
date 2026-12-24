import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, Route, Routes } from "react-router";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { saveThreadComment, thread, threadComments, threadCommentTree, type ThreadDetail } from "@/api/social";
import { usePostRules } from "@/stores/postRules";
import { useToast } from "@/stores/toast";
import Thread from "./Thread";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  thread: vi.fn(),
  threadComments: vi.fn(),
  threadCommentTree: vi.fn(),
  saveThreadComment: vi.fn(),
}));

const mikan = { id: 2, name: "Mikan", avatar: null };
const sora = { id: 3, name: "Sora", avatar: null };
const comment = (id: number, user: object, text: string) => ({ id, comment: text, likeCount: 0, isLiked: false, createdAt: 1, siteUrl: `https://anilist.co/c/${id}`, user, childComments: [] });
const page = (comments: unknown[], currentPage = 1, lastPage = 1) => ({ pageInfo: { total: 2, currentPage, lastPage, hasNextPage: currentPage < lastPage }, comments });
const detail = { id: 44, title: "Title", body: "Body", replyCount: 2, viewCount: 1, likeCount: 0, isLiked: false, isLocked: false, isSticky: false, isSubscribed: false, createdAt: 1, siteUrl: "https://anilist.co/t/44", replyCommentId: 1, replyUser: null, user: mikan, categories: [], mediaCategories: [] } as unknown as ThreadDetail;
const show = (route = "/thread/44") =>
  renderWithProviders(
    <>
      <Link to="/elsewhere">away</Link>
      <Routes>
        <Route path="/thread/:id" element={<Thread />} />
        <Route path="/elsewhere" element={<p>another page</p>} />
      </Routes>
    </>,
    { route },
  );
const user = userEvent.setup({ delay: null });
const post = async (text: string) => {
  await user.type(screen.getByPlaceholderText("social.commentPlaceholder"), text);
  await user.click(screen.getByRole("button", { name: "social.postComment" }));
};
const toast = () => useToast.getState().toast?.text;

beforeEach(() => {
  signIn();
  useToast.setState({ toast: null });
  vi.mocked(thread).mockResolvedValue(detail);
  vi.mocked(threadComments).mockReset().mockResolvedValue(page([comment(1, mikan, "First"), comment(2, sora, "Second")]));
  vi.mocked(saveThreadComment).mockReset().mockResolvedValue({});
});
afterEach(signOut);

describe("the reply field", () => {
  const replyTo = async (n: number) => user.click(screen.getAllByRole("button", { name: "social.reply" })[n]);
  const field = () => screen.getByPlaceholderText("social.replyPlaceholder");

  it("keeps what was typed when another comment is answered, and names that one", async () => {
    show();
    await screen.findByText("First");
    await replyTo(0);
    expect(field()).toHaveValue("@Mikan ");
    await user.type(field(), "a long answer");
    await replyTo(1);
    expect(field()).toHaveValue("@Sora a long answer");
  });

  it("keeps it through Cancel, and starts afresh from an untouched mention", async () => {
    show();
    await screen.findByText("First");
    await replyTo(0);
    await replyTo(1);
    expect(field()).toHaveValue("@Sora ");
    await user.type(field(), "still here");
    await user.click(screen.getByRole("button", { name: "common.cancel" }));
    await replyTo(1);
    expect(field()).toHaveValue("@Sora still here");
  });
});

/** Both fields of a thread stand behind the posting rules (`agreeFirst`). */
describe("before the posting rules are agreed to", () => {
  const waits = () => {
    expect(usePostRules.getState().asking).toMatchObject({ next: "post" });
    expect(saveThreadComment).not.toHaveBeenCalled();
  };

  it("a comment waits for the answer", async () => {
    usePostRules.setState({ agreed: null });
    show();
    await screen.findByText("First");
    await post("hello");
    waits();
    expect(screen.getByPlaceholderText("social.commentPlaceholder")).toHaveValue("hello");
  });

  it("a reply waits for the answer", async () => {
    usePostRules.setState({ agreed: null });
    show();
    await screen.findByText("First");
    await user.click(screen.getAllByRole("button", { name: "social.reply" })[0]);
    await user.type(screen.getByPlaceholderText("social.replyPlaceholder"), "hello");
    await user.click(screen.getByRole("button", { name: "social.postReply" }));
    waits();
  });
});

describe("posting a comment", () => {
  it("counts as posted when only the read after it fails", async () => {
    show();
    await screen.findByText("First");
    vi.mocked(threadComments).mockRejectedValue("RATE_LIMITED");
    await post("hello");
    await waitFor(() => expect(threadComments).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "social.postComment" })).toHaveTextContent("social.postComment"));
    expect(toast()).toBe("social.commentPosted");
    expect(saveThreadComment).toHaveBeenCalledOnce();
  });

  it("says so when the post itself fails", async () => {
    vi.mocked(saveThreadComment).mockRejectedValue("RATE_LIMITED");
    show();
    await screen.findByText("First");
    await post("hello");
    await waitFor(() => expect(toast()).toBe("social.commentFailed"));
  });

  it("shows a second comment on the page the first one led to", async () => {
    const last = [comment(11, mikan, "Eleventh")];
    vi.mocked(threadComments).mockImplementation(async (_id, n) => (n === 2 ? page([...last], 2, 2) : page([comment(1, mikan, "First")], 1, 2)));
    vi.mocked(saveThreadComment).mockImplementation(async (_id, text) => void last.push(comment(20 + last.length, sora, text)));
    show();
    await screen.findByText("First");
    await post("mine one");
    expect(await screen.findByText("mine one")).toBeInTheDocument();
    await post("mine two");
    expect(await screen.findByText("mine two")).toBeInTheDocument();
    // Per post: page 1 for the last page's number, then the last page once.
    expect(vi.mocked(threadComments).mock.calls.map((c) => c[1])).toEqual([1, 1, 2, 1, 2]);
  });

  it("shows a comment past the last page AniList serves in the newest-first view", async () => {
    vi.mocked(threadComments).mockImplementation(async (_id, _n, newestFirst) =>
      newestFirst ? page([comment(9000, sora, "mine")], 1, 700) : page([comment(1, mikan, "First")], 1, 700),
    );
    show();
    await screen.findByText("First");
    await post("mine");
    expect(await screen.findByText("mine")).toBeInTheDocument();
    expect(vi.mocked(threadComments).mock.lastCall).toEqual([44, 1, true]);
  });

  it("leaves a linked comment's view for the page the new comment is on", async () => {
    vi.mocked(threadCommentTree).mockResolvedValue([comment(2, sora, "Second")]);
    show("/thread/44?comment=2");
    await screen.findByText("Second");
    vi.mocked(threadComments).mockResolvedValue(page([comment(2, sora, "Second"), comment(3, mikan, "hello")]));
    await post("hello");
    expect(await screen.findByText("hello")).toBeInTheDocument();
  });

  it.each([
    ["one page", 1],
    ["several pages", 3],
  ])("does not pull back a user who left a thread of %s during the read", async (_name, lastPage) => {
    vi.mocked(threadCommentTree).mockResolvedValue([comment(2, sora, "Second")]);
    const { queryClient } = show("/thread/44?comment=2");
    queryClient.setQueryDefaults(["social"], { gcTime: Infinity });
    await screen.findByText("Second");
    let answer!: (p: Awaited<ReturnType<typeof threadComments>>) => void;
    vi.mocked(threadComments).mockReset().mockReturnValue(new Promise((r) => (answer = r)));
    await post("hello");
    await waitFor(() => expect(threadComments).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("link", { name: "away" }));
    const read = page([comment(3, mikan, "hello")], 1, lastPage) as Awaited<ReturnType<typeof threadComments>>;
    await act(async () => answer(read));
    expect(screen.getByText("another page")).toBeInTheDocument();
    // What was read is still kept for the next visit.
    expect(queryClient.getQueryData(["social", "threadComments", 44])).toMatchObject({ pages: [read] });
  });
});

/** The newest reply leads the view, whether it stands on its own or deep in an old conversation. */
describe("the newest replies", () => {
  const press = async () => user.click(await screen.findByRole("button", { name: "social.viewNewest" }));
  const answer = (newest: object[]) =>
    vi.mocked(threadComments).mockImplementation(async (_id, _n, newestFirst) =>
      newestFirst ? page(newest, 1, 40) : page([comment(1, mikan, "First")], 1, 40),
    );

  it("takes one request when the newest reply is on that page", async () => {
    vi.mocked(thread).mockResolvedValue({ ...detail, replyCommentId: 300 });
    answer([comment(300, sora, "Newest"), comment(299, mikan, "Before it")]);
    show();
    await press();
    expect(await screen.findByText("Newest")).toBeInTheDocument();
    expect(threadCommentTree).not.toHaveBeenCalled();
  });

  it("puts the conversation of a reply to an old comment first", async () => {
    vi.mocked(thread).mockResolvedValue({ ...detail, replyCommentId: 301 });
    vi.mocked(threadCommentTree).mockResolvedValue([{ ...comment(5, mikan, "Old root"), childComments: [comment(301, sora, "Newest reply")] }]);
    answer([comment(300, sora, "Newest root")]);
    show();
    await press();
    const reply = await screen.findByText("Newest reply");
    expect(threadCommentTree).toHaveBeenCalledWith(301);
    expect(reply.compareDocumentPosition(screen.getByText("Newest root")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
