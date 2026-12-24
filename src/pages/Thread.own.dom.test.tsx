import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { usePostRules } from "@/stores/postRules";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { deleteThread, deleteThreadComment, editThread, editThreadComment, thread, threadComments, type ThreadDetail } from "@/api/social";
import Thread from "./Thread";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  thread: vi.fn(),
  threadComments: vi.fn(),
  editThread: vi.fn(),
  editThreadComment: vi.fn(),
  deleteThread: vi.fn(),
  deleteThreadComment: vi.fn(),
}));

const me = { id: 6421433, name: "Kyusetzu", avatar: null };
const other = { id: 2, name: "Mikan", avatar: null };
const comment = (id: number, user: object, text: string, kids: unknown[] = []) => ({ id, comment: text, likeCount: 0, isLiked: false, createdAt: 1, siteUrl: `https://anilist.co/c/${id}`, user, childComments: kids });
const detail = (user: object, extra: object = {}) =>
  ({ id: 44, title: "Old title", body: "Old body", replyCount: 2, viewCount: 1, likeCount: 0, isLiked: false, isLocked: false, isSticky: false, isSubscribed: false, createdAt: 1, siteUrl: "https://anilist.co/t/44", replyCommentId: 1, replyUser: null, user, categories: [{ id: 1, name: "Anime" }], mediaCategories: [{ id: 9, title: { romaji: "R", english: null, native: null } }], ...extra }) as unknown as ThreadDetail;
const page = (comments: unknown[]) => ({ pageInfo: { total: 2, currentPage: 1, lastPage: 1, hasNextPage: false }, comments });
const show = () =>
  renderWithProviders(
    <Routes>
      <Route path="/thread/:id" element={<Thread />} />
      <Route path="/forum" element={<p>the forum</p>} />
    </Routes>,
    { route: "/thread/44" },
  );
const user = () => userEvent.setup({ delay: null });
const confirm = async () => user().click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "social.deletePost" }));

describe("an own comment in a thread", () => {
  beforeEach(() => {
    signIn();
    vi.mocked(thread).mockResolvedValue(detail(other));
    vi.mocked(threadComments).mockResolvedValue(page([comment(1, other, "Theirs", [comment(2, me, "Mine")])]));
  });
  afterEach(signOut);

  it("carries the actions, and nobody else's does", async () => {
    show();
    await screen.findByText("Mine");
    expect(screen.getAllByRole("button", { name: "social.editPost" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "social.deletePost" })).toHaveLength(1);
  });

  it("turns into an editor where it stands and shows the saved text without another request", async () => {
    vi.mocked(editThreadComment).mockResolvedValue("Mine too");
    show();
    await screen.findByText("Mine");
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    const field = screen.getByDisplayValue("Mine");
    await user().type(field, " too");
    await user().click(screen.getByRole("button", { name: "common.save" }));
    expect(editThreadComment).toHaveBeenCalledExactlyOnceWith(44, 2, "Mine too");
    expect(await screen.findByText("Mine too")).toBeInTheDocument();
    expect(threadComments).toHaveBeenCalledOnce();
  });

  it("reads its page again after deleting, since only AniList knows what became of the replies", async () => {
    vi.mocked(deleteThreadComment).mockResolvedValue(undefined);
    show();
    await screen.findByText("Mine");
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    vi.mocked(threadComments).mockResolvedValue(page([comment(1, other, "Theirs")]));
    await confirm();
    expect(deleteThreadComment).toHaveBeenCalledExactlyOnceWith(2);
    await waitFor(() => expect(screen.queryByText("Mine")).toBeNull());
    expect(screen.getByText("Theirs")).toBeInTheDocument();
    expect(threadComments).toHaveBeenCalledTimes(2);
  });

  it("offers nothing on a locked thread", async () => {
    vi.mocked(thread).mockResolvedValue(detail(me, { isLocked: true }));
    show();
    await screen.findByText("Mine");
    expect(screen.queryByRole("button", { name: "social.editPost" })).toBeNull();
    expect(screen.queryByRole("button", { name: "social.deletePost" })).toBeNull();
  });
});

describe("an own thread", () => {
  beforeEach(() => {
    signIn();
    vi.mocked(thread).mockResolvedValue(detail(me));
    vi.mocked(threadComments).mockResolvedValue(page([]));
  });
  afterEach(signOut);

  it("saves title and body, and hands back the categories it already had", async () => {
    vi.mocked(editThread).mockResolvedValue({ title: "Old title!", body: "Old body!" });
    show();
    await screen.findByText("Old body");
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    await user().type(screen.getByDisplayValue("Old title"), "!");
    await user().type(screen.getByDisplayValue("Old body"), "!");
    await user().click(screen.getByRole("button", { name: "common.save" }));
    expect(editThread).toHaveBeenCalledExactlyOnceWith({ id: 44, title: "Old title!", body: "Old body!", categories: [1], mediaCategories: [9] });
    expect(await screen.findByText("Old body!")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Old title!" })).toBeInTheDocument();
    expect(thread).toHaveBeenCalledOnce();
  });

  it("waits for the posting rules before a change is saved", async () => {
    usePostRules.setState({ agreed: null });
    vi.mocked(editThread).mockReset();
    show();
    await screen.findByText("Old body");
    await user().click(screen.getByRole("button", { name: "social.editPost" }));
    await user().type(screen.getByDisplayValue("Old title"), "!");
    await user().click(screen.getByRole("button", { name: "common.save" }));
    expect(usePostRules.getState().asking?.next).toBe("save");
    expect(editThread).not.toHaveBeenCalled();
  });

  it("goes back to the forum once deleted", async () => {
    vi.mocked(deleteThread).mockResolvedValue(undefined);
    show();
    await screen.findByText("Old body");
    await user().click(screen.getByRole("button", { name: "social.deletePost" }));
    await confirm();
    expect(deleteThread).toHaveBeenCalledExactlyOnceWith(44);
    expect(await screen.findByText("the forum")).toBeInTheDocument();
  });
});
