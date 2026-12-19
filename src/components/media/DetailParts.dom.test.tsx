import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { mediaCast, mediaTrends, type CastPage } from "@/api/queries";
import { mediaFriends } from "@/api/social";
import { DetailCast } from "./DetailCast";
import { DetailFriends } from "./DetailFriends";
import { DetailLinks } from "./DetailLinks";
import { DetailTrend } from "./DetailTrend";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/queries")>()),
  mediaCast: vi.fn(),
  mediaTrends: vi.fn(),
}));
vi.mock("@/api/social", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/social")>()), mediaFriends: vi.fn() }));

const user = () => userEvent.setup({ delay: null });
const person = (id: number, full: string) => ({ id, name: { full, native: null, first: full, middle: null, last: null }, image: { medium: null } });
const castPage = (voice: ReturnType<typeof person> | null, languages: string[]): CastPage => ({
  characters: [{ role: "MAIN", node: person(1, "Frieren"), voiceActors: voice ? [voice] : [] }],
  staff: [],
  languages,
  hasMoreCharacters: false,
  hasMoreStaff: false,
});

beforeEach(() => localStorage.clear());

describe("the cast's voice language", () => {
  beforeEach(() => vi.mocked(mediaCast).mockReset());

  it("asks for Japanese first, then for the chosen language, and remembers it", async () => {
    vi.mocked(mediaCast).mockImplementation(async (_id, _page, language) =>
      castPage(language === "GERMAN" ? person(3, "Deutsche Stimme") : person(2, "Japanese Voice"), ["Japanese", "German"]),
    );
    renderWithProviders(<DetailCast mediaId={1} />);
    expect(await screen.findByText("Japanese Voice")).toBeInTheDocument();
    await user().selectOptions(screen.getByRole("combobox", { name: "detail.castVoices" }), "GERMAN");
    expect(await screen.findByText("Deutsche Stimme")).toBeInTheDocument();
    expect(vi.mocked(mediaCast).mock.calls).toEqual([[1, 1, "JAPANESE"], [1, 1, "GERMAN"]]);
    expect(localStorage.getItem("karasu-voice-language")).toBe("GERMAN");
  });

  it("says when the remembered language has no voice here", async () => {
    localStorage.setItem("karasu-voice-language", "GERMAN");
    vi.mocked(mediaCast).mockResolvedValue(castPage(null, ["Japanese"]));
    renderWithProviders(<DetailCast mediaId={1} />);
    expect(await screen.findByText(/^detail.castVoicesNone/)).toBeInTheDocument();
  });

  it("offers no choice for a title without voices, such as a manga", async () => {
    vi.mocked(mediaCast).mockResolvedValue(castPage(null, []));
    renderWithProviders(<DetailCast mediaId={1} />);
    expect(await screen.findByText("Frieren")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/^detail.castVoicesNone/)).toBeNull();
  });
});

describe("the score over the episodes", () => {
  const days = [{ date: 86_400, trending: 5 }, { date: 172_800, trending: 9 }];

  it("draws the score above the interest, and says when only the newest episodes are there", async () => {
    vi.mocked(mediaTrends).mockResolvedValue({ days, episodes: [{ episode: 2, averageScore: 88, inProgress: 1000 }, { episode: 1, averageScore: 86, inProgress: 1000 }], moreEpisodes: true });
    renderWithProviders(<DetailTrend mediaId={1} />);
    expect((await screen.findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(["detail.scoreTrend", "detail.viewerTrend", "detail.trend"]);
    expect(screen.getAllByText(/detail\.scoreTrendNewest/)).toHaveLength(2);
  });

  it("leaves the score out where there is no curve to draw, as for a manga", async () => {
    vi.mocked(mediaTrends).mockResolvedValue({ days, episodes: [{ episode: 1, averageScore: 86, inProgress: 1000 }], moreEpisodes: false });
    renderWithProviders(<DetailTrend mediaId={1} />);
    expect((await screen.findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(["detail.trend"]);
  });
});

describe("the friends", () => {
  beforeEach(() => signIn());
  afterEach(signOut);
  const row = (id: number, name: string, score: number, progress: number) => ({ id, status: "CURRENT" as const, progress, score, user: { id, name, avatar: null } });

  it("names each with status, progress and score, and fetches more on a press only", async () => {
    vi.mocked(mediaFriends).mockImplementation(async (_id, page) => ({
      pageInfo: { total: 2, currentPage: page, hasNextPage: page === 1 },
      entries: page === 1 ? [row(1, "Mikan", 9, 8)] : [row(2, "Hoshi", 0, 0)],
    }));
    renderWithProviders(<DetailFriends mediaId={1} type="ANIME" total={12} />);
    const mikan = (await screen.findByText("Mikan")).closest("li")!;
    expect(within(mikan).getByRole("link")).toHaveAttribute("href", "/user/Mikan");
    expect(mikan).toHaveTextContent("status.ANIME.CURRENT");
    expect(mikan).toHaveTextContent("8 / 12");
    expect(mikan).toHaveTextContent("9");
    expect(mediaFriends).toHaveBeenCalledTimes(1);
    await user().click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    const hoshi = (await screen.findByText("Hoshi")).closest("li")!;
    expect(hoshi).not.toHaveTextContent("0 / 12");
    expect(hoshi).not.toHaveTextContent("–");
    await waitFor(() => expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull());
  });

  it("says so when nobody followed has the title", async () => {
    vi.mocked(mediaFriends).mockResolvedValue({ pageInfo: { total: 0, currentPage: 1, hasNextPage: false }, entries: [] });
    renderWithProviders(<DetailFriends mediaId={1} type="ANIME" total={12} />);
    expect(await screen.findByText("detail.friendsNone")).toBeInTheDocument();
  });
});

describe("the links", () => {
  const link = (id: number, site: string, type: string) => ({ id, site, url: "https://example.org", type, color: null, language: null, notes: null, isDisabled: false });

  it("names each group, and calls a manga's sites places to read", () => {
    const links = [link(1, "Streamer", "STREAMING"), link(2, "Official Site", "INFO"), link(3, "Social", "SOCIAL")];
    const { unmount } = renderWithProviders(<DetailLinks links={links} manga={false} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["detail.linksStreaming", "detail.linksInfo", "detail.linksSocial"]);
    unmount();
    renderWithProviders(<DetailLinks links={links} manga />);
    expect(screen.getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("detail.linksReading");
  });

  it("draws nothing without a link", () => {
    renderWithProviders(<DetailLinks links={[]} manga={false} />);
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
