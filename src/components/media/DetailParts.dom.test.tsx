import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { mediaCast, mediaTrends, type CastPage } from "@/api/queries";
import { DetailCast } from "./DetailCast";
import { DetailLinks } from "./DetailLinks";
import { DetailTrend } from "./DetailTrend";

vi.mock("@/api/anilist", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/anilist")>()), isTauri: true }));
vi.mock("@/api/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/queries")>()),
  mediaCast: vi.fn(),
  mediaTrends: vi.fn(),
}));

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
    vi.mocked(mediaTrends).mockResolvedValue({ days, episodes: [{ episode: 2, averageScore: 88 }, { episode: 1, averageScore: 86 }], moreEpisodes: true });
    renderWithProviders(<DetailTrend mediaId={1} />);
    expect((await screen.findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(["detail.scoreTrend", "detail.trend"]);
    expect(screen.getByText(/detail\.scoreTrendNewest/)).toBeInTheDocument();
  });

  it("leaves the score out where there is no curve to draw, as for a manga", async () => {
    vi.mocked(mediaTrends).mockResolvedValue({ days, episodes: [{ episode: 1, averageScore: 86 }], moreEpisodes: false });
    renderWithProviders(<DetailTrend mediaId={1} />);
    expect((await screen.findAllByRole("heading", { level: 3 })).map((h) => h.textContent)).toEqual(["detail.trend"]);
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
