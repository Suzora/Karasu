import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { titleThreads } from "@/api/social";
import type { TitleThread } from "@/lib/titleForum";
import { DetailForum } from "./DetailForum";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/social")>()),
  titleThreads: vi.fn(),
}));

const thread = (id: number, title: string): TitleThread => ({ id, title, replyCount: id, repliedAt: 1, createdAt: 1, isLocked: false });
const page = (threads: TitleThread[], hasNextPage = false, currentPage = 1) => ({ pageInfo: { total: 500, currentPage, lastPage: 20, hasNextPage }, threads });
const media = { id: 7, type: "ANIME" as const };
const user = () => userEvent.setup({ delay: null });

describe("a title's forum", () => {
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
});
