import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import type { HeroMedia } from "@/api/queries";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders } from "@/test/render";
import { entry, media } from "@/test/fixtures";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const hero = vi.fn<() => Promise<HeroMedia[]>>();
vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  seasonHero: () => hero(),
}));

import { OverviewBanner } from "./OverviewBanner";
import english from "@/lib/greetings/events/en.json";

const art = (id: number): HeroMedia => ({
  id,
  type: "ANIME",
  title: { romaji: `Title ${id}`, english: null, native: null },
  bannerImage: `https://s4.anilist.co/banner/${id}.jpg`,
  coverImage: { extraLarge: null, large: null, color: null },
  relations: null,
  format: "TV",
  status: "RELEASING",
  episodes: 12,
  nextAiringEpisode: null,
  averageScore: 80,
  genres: [],
  isAdult: false,
});

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

beforeEach(() => {
  localStorage.clear();
  useContentFilter.setState({ ready: true, level: "off", blurAdult: true });
  hero.mockReset();
  hero.mockResolvedValue([art(7)]);
});

afterEach(() => vi.useRealTimers());

/** The Overview's banner: a greeting with a line of real data, the search, the image's source and the 48-hour strip. */
describe("OverviewBanner", () => {
  it("greets with the classic line until the catalogue is in, then with a drawn one", async () => {
    // An ordinary day, whatever the calendar says when the suite runs.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 5, 17, 15));
    renderWithProviders(<OverviewBanner name="Kyusetzu" anime={[]} manga={[]} strip={false} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toMatch(/^dashboard\.greet(Morning|Day|Evening):\{"name":"Kyusetzu"\}$/);
    await waitFor(() => expect(heading.textContent).not.toMatch(/^dashboard\.greet/));
    expect(heading.textContent).toContain("Kyusetzu");
  });

  it("greets for the occasion on a festive day, on every visit, and as always on the day after", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
    const halloween: string[] = english.halloween.map((l) => l.replace("{name}", "Kyusetzu"));
    const visit = async () => {
      const { unmount } = renderWithProviders(<OverviewBanner name="Kyusetzu" anime={[]} manga={[]} strip={false} />);
      const heading = screen.getByRole("heading", { level: 1 });
      await waitFor(() => expect(heading.textContent).not.toMatch(/^dashboard\.greet/));
      const text = heading.textContent ?? "";
      unmount();
      return text;
    };
    vi.setSystemTime(new Date(2027, 9, 31, 15));
    for (let i = 0; i < 12; i++) expect(halloween).toContain(await visit());
    vi.setSystemTime(new Date(2027, 10, 3, 15));
    expect(halloween).not.toContain(await visit());
  });

  it("draws another line on the next visit", async () => {
    const first = renderWithProviders(<OverviewBanner name="Kyusetzu" anime={[]} manga={[]} strip={false} />);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).not.toMatch(/^dashboard\.greet/));
    const before = screen.getByRole("heading", { level: 1 }).textContent;
    first.unmount();
    renderWithProviders(<OverviewBanner name="Kyusetzu" anime={[]} manga={[]} strip={false} />);
    const after = screen.getByRole("heading", { level: 1 }).textContent;
    expect(after).not.toMatch(/^dashboard\.greet/);
    expect(after).not.toBe(before);
  });

  it("submits the search to /search?q=", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <>
        <OverviewBanner name="Kyusetzu" anime={[]} manga={[]} strip={false} />
        <Where />
      </>,
    );
    await user.type(screen.getByRole("searchbox", { name: "dashboard.search" }), "frieren{Enter}");
    expect(screen.getByTestId("where")).toHaveTextContent("/search?q=frieren");
  });

  it("links the image credit to its title", async () => {
    renderWithProviders(<OverviewBanner name="Kyusetzu" anime={[]} manga={[]} strip={false} />);
    expect(await screen.findByRole("link", { name: /^dashboard\.imageCredit/ })).toHaveAttribute("href", "/media/7");
  });

  it("draws the strip only when asked, each title at its offset", () => {
    const now = Math.floor(Date.now() / 1000);
    const soon = entry({ id: 3, media: media({ id: 3, nextAiringEpisode: { episode: 2, airingAt: now + 43200 } }) });
    const { rerender } = renderWithProviders(<OverviewBanner name="Kyusetzu" anime={[soon]} manga={[]} strip={false} />);
    expect(screen.queryByRole("list", { name: "dashboard.strip" })).toBeNull();
    rerender(<OverviewBanner name="Kyusetzu" anime={[soon]} manga={[]} strip />);
    const item = screen.getByRole("list", { name: "dashboard.strip" }).querySelector("li")!;
    expect(parseFloat(item.style.left)).toBeCloseTo(25, 0);
  });
});
