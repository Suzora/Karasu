import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { thread, threadComments, type ThreadDetail } from "@/api/social";
import Thread from "./Thread";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  thread: vi.fn(),
  threadComments: vi.fn(),
}));

const mikan = { id: 2, name: "Mikan", avatar: null };
const sora = { id: 3, name: "Sora", avatar: null };
const comment = (id: number, user: object, text: string) => ({ id, comment: text, likeCount: 0, isLiked: false, createdAt: 1, siteUrl: `https://anilist.co/c/${id}`, user, childComments: [] });
const page = (comments: unknown[], currentPage = 1, lastPage = 1) => ({ pageInfo: { total: 2, currentPage, lastPage, hasNextPage: currentPage < lastPage }, comments });
const detail = { id: 44, title: "Title", body: "Body", replyCount: 2, viewCount: 1, likeCount: 0, isLiked: false, isLocked: false, isSticky: false, isSubscribed: false, createdAt: 1, siteUrl: "https://anilist.co/t/44", replyCommentId: 1, replyUser: null, user: mikan, categories: [], mediaCategories: [] } as unknown as ThreadDetail;
const show = () =>
  renderWithProviders(
    <Routes>
      <Route path="/thread/:id" element={<Thread />} />
    </Routes>,
    { route: "/thread/44" },
  );
const user = userEvent.setup({ delay: null });
beforeEach(() => {
  signIn();
  vi.mocked(thread).mockResolvedValue(detail);
  vi.mocked(threadComments).mockReset().mockResolvedValue(page([comment(1, mikan, "First"), comment(2, sora, "Second")]));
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
