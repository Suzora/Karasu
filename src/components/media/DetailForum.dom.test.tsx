import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { saveThread, titleThreads } from "@/api/social";
import type { TitleThread } from "@/lib/titleForum";
import { DetailForum } from "./DetailForum";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  titleThreads: vi.fn(),
  saveThread: vi.fn(),
}));

const thread = (id: number, title: string): TitleThread => ({ id, title, replyCount: id, repliedAt: 1, createdAt: 1, isLocked: false });
const page = (threads: TitleThread[], hasNextPage = false, currentPage = 1) => ({ pageInfo: { total: 500, currentPage, lastPage: 20, hasNextPage }, threads });
const media = { id: 7, title: { romaji: "Some Show", english: null, native: null }, type: "ANIME" as const };
const user = () => userEvent.setup({ delay: null });

describe("a title's forum", () => {
  beforeEach(() => signIn());
  afterEach(signOut);

  it("folds the episodes not seen yet and opens them on a press", async () => {
    vi.mocked(titleThreads).mockResolvedValue(page([thread(1, "A - Episode 2 Discussion"), thread(2, "A - Episode 1 Discussion"), thread(3, "Best girl?")]));
    renderWithProviders(<DetailForum media={media} entry={{ status: "CURRENT", progress: 1 }} />);
    expect(await screen.findByRole("link", { name: /Best girl/ })).toHaveAttribute("href", "/thread/3");
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/thread/2", "/thread/3"]);
    const fold = screen.getByRole("button", { name: /detail\.forumAheadAnime/ });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    await user().click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/thread/1", "/thread/2", "/thread/3"]);
  });

  it("fetches more on a press only", async () => {
    vi.mocked(titleThreads).mockImplementation(async (_id, n) => (n === 1 ? page([thread(1, "One")], true) : page([thread(2, "Two")], false, 2)));
    renderWithProviders(<DetailForum media={media} entry={null} />);
    await screen.findByText("One");
    expect(titleThreads).toHaveBeenCalledTimes(1);
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    expect(await screen.findByText("Two")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull());
  });

  it("says so when there is no thread", async () => {
    vi.mocked(titleThreads).mockResolvedValue(page([]));
    renderWithProviders(<DetailForum media={media} entry={null} />);
    expect(await screen.findByText("detail.forumNone")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("opens a new thread about this title, which goes along when it is sent", async () => {
    vi.mocked(titleThreads).mockResolvedValue(page([]));
    vi.mocked(saveThread).mockResolvedValue({ id: 99 });
    renderWithProviders(<DetailForum media={media} entry={null} />);
    await user().click(await screen.findByRole("button", { name: "forum.newThread" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Some Show")).toBeInTheDocument();
    await user().type(within(dialog).getByLabelText("forum.threadTitleLabel"), "Hello");
    await user().type(within(dialog).getByLabelText("forum.bodyLabel"), "Text");
    await user().click(within(dialog).getByRole("button", { name: "Anime" }));
    await user().click(within(dialog).getByRole("button", { name: "forum.create" }));
    expect(saveThread).toHaveBeenCalledWith({ title: "Hello", body: "Text", categories: [1], mediaCategories: [7] });
  });

  it("drops the title from the thread when it is removed", async () => {
    vi.mocked(titleThreads).mockResolvedValue(page([]));
    vi.mocked(saveThread).mockResolvedValue({ id: 99 });
    renderWithProviders(<DetailForum media={media} entry={null} />);
    await user().click(await screen.findByRole("button", { name: "forum.newThread" }));
    const dialog = await screen.findByRole("dialog");
    await user().click(within(dialog).getByRole("button", { name: "common.remove" }));
    expect(within(dialog).queryByText("Some Show")).toBeNull();
    await user().type(within(dialog).getByLabelText("forum.threadTitleLabel"), "Hello");
    await user().type(within(dialog).getByLabelText("forum.bodyLabel"), "Text");
    await user().click(within(dialog).getByRole("button", { name: "Anime" }));
    await user().click(within(dialog).getByRole("button", { name: "forum.create" }));
    expect(saveThread).toHaveBeenCalledWith({ title: "Hello", body: "Text", categories: [1], mediaCategories: [] });
  });

  it("offers no new thread without an account to post as", async () => {
    signOut();
    vi.mocked(titleThreads).mockResolvedValue(page([thread(1, "One")]));
    renderWithProviders(<DetailForum media={media} entry={null} />);
    await screen.findByText("One");
    expect(screen.queryByRole("button", { name: "forum.newThread" })).toBeNull();
  });
});
