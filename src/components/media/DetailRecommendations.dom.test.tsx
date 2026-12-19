import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useQuery } from "@tanstack/react-query";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { mediaRecommendations, saveRecommendation, type TitleRecommendation } from "@/api/queries";
import { DetailRecommendations } from "./DetailRecommendations";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/queries")>()),
  mediaRecommendations: vi.fn(),
  saveRecommendation: vi.fn(),
}));

const rec = (id: number, rating: number, over: Partial<NonNullable<TitleRecommendation["mediaRecommendation"]>> = {}): TitleRecommendation => ({
  rating,
  userRating: "NO_RATING",
  mediaRecommendation: { id, type: "ANIME", title: { romaji: `Show ${id}`, english: null, native: null }, coverImage: { large: null }, format: "TV", startDate: { year: 2020 }, averageScore: 84, isAdult: false, genres: [], ...over },
});
const first = (nodes: TitleRecommendation[], hasNextPage = false) => ({ pageInfo: { currentPage: 1, hasNextPage }, nodes });
const many = Array.from({ length: 8 }, (_, i) => rec(i + 1, 100 - i));
/** The page's own query, whose answer a vote has to change. */
function Page({ nodes }: { nodes: TitleRecommendation[] }) {
  const detail = useQuery({ queryKey: ["mediaDetail", 50], queryFn: async () => ({ recommendations: first(nodes) }) });
  return detail.data ? <DetailRecommendations mediaId={50} first={detail.data.recommendations} phone={false} /> : null;
}
const user = () => userEvent.setup({ delay: null });
const names = () => screen.queryAllByRole("link").map((l) => l.getAttribute("href"));

describe("a title's recommendations", () => {
  beforeEach(() => signIn());
  afterEach(signOut);

  it("lists them with format, year, score and votes, and asks nothing for it", () => {
    renderWithProviders(<DetailRecommendations mediaId={50} first={first([rec(1, 42)])} phone={false} />);
    const row = screen.getByRole("listitem");
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/media/1");
    expect(row).toHaveTextContent("2020");
    expect(row).toHaveTextContent("84%");
    expect(row).toHaveTextContent("42");
    expect(mediaRecommendations).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
  });

  it("leaves out a deleted title and what more people voted down than up", () => {
    renderWithProviders(<DetailRecommendations mediaId={50} first={first([rec(1, 3), { rating: 2, userRating: null, mediaRecommendation: null }, rec(2, 0), rec(3, -4)])} phone={false} />);
    expect(names()).toEqual(["/media/1"]);
  });

  it("draws nothing when nobody recommends anything", () => {
    renderWithProviders(<DetailRecommendations mediaId={50} first={first([])} phone={false} />);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("shows fewer on the phone, and the rest on a press without asking where there is no more", async () => {
    renderWithProviders(<DetailRecommendations mediaId={50} first={first(many)} phone />);
    expect(names()).toHaveLength(5);
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    expect(names()).toHaveLength(8);
    expect(mediaRecommendations).not.toHaveBeenCalled();
  });

  it("fetches the longer pages on a press, each title once", async () => {
    vi.mocked(mediaRecommendations).mockImplementation(async (_id, page) =>
      page === 1 ? { pageInfo: { currentPage: 1, hasNextPage: true }, nodes: [...many, rec(9, 50)] } : { pageInfo: { currentPage: 2, hasNextPage: true }, nodes: [rec(9, 50), rec(10, 40), rec(11, -1)] });
    renderWithProviders(<DetailRecommendations mediaId={50} first={first(many, true)} phone={false} />);
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    await waitFor(() => expect(names()).toHaveLength(9));
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    await waitFor(() => expect(names()).toHaveLength(10));
    expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
  });

  it("votes on the pair of both titles", async () => {
    vi.mocked(saveRecommendation).mockResolvedValue({ rating: 43, userRating: "RATE_UP" });
    renderWithProviders(<Page nodes={[rec(1, 42)]} />);
    await user().click(await screen.findByRole("button", { name: /dashboard\.voteUp/ }));
    expect(saveRecommendation).toHaveBeenCalledWith(50, 1, "RATE_UP");
    await waitFor(() => expect(screen.getByRole("listitem")).toHaveTextContent("43"));
  });
});
