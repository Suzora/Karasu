import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, signIn, signOut } from "@/test/render";
import { entry, listResult, media, nowPlaying } from "@/test/fixtures";
import { useNowPlaying } from "@/stores/nowPlaying";
import { useContentFilter } from "@/stores/contentFilter";

let width = 1300;
let phone = false;
vi.mock("@/hooks/useElementWidth", () => ({ useElementWidth: () => width }));
vi.mock("@/hooks/usePhoneShell", () => ({ usePhoneShell: () => phone }));

const lists = vi.fn();
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  fetchMediaList: (userId: number, type: string) => lists(userId, type),
}));
vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  seasonHero: async () => [],
}));
vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  activities: async () => ({ pageInfo: { total: 0, currentPage: 1, lastPage: 1, hasNextPage: false }, activities: [] }),
  favouriteBirthdays: async () => [],
}));
vi.mock("@/components/media/RecommendedSection", () => ({
  default: ({ type }: { type: string }) => <section><h2>{`rec-${type}`}</h2></section>,
}));

import Dashboard from "./Dashboard";

beforeEach(() => {
  useContentFilter.setState({ ready: true, level: "off", blurAdult: true });
  signIn();
  lists.mockReset();
  lists.mockImplementation(async (_u: number, type: string) =>
    type === "ANIME" ? listResult([entry({ id: 1, media: media({ id: 1, episodes: 12 }) })]) : listResult([]),
  );
});

afterEach(() => {
  width = 1300;
  phone = false;
  useNowPlaying.setState({ current: null });
  signOut();
});

const h2s = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

/** The Overview in the maintainer's order: banner, lists, continue, coming up, recommendations; the rail beside. */
describe("Dashboard", () => {
  it("lays the middle out in the dictated order and the rail after it", async () => {
    renderWithProviders(<Dashboard />);
    await screen.findByText("dashboard.myLists");
    expect(h2s()).toEqual([
      "dashboard.myLists",
      "dashboard.continueBoth",
      "dashboard.comingUp",
      "rec-ANIME",
      "rec-MANGA",
      "dashboard.stats",
      "dashboard.ownActivity",
    ]);
  });

  it("puts the titles behind right above the continue row, and only there", async () => {
    const now = Math.floor(Date.now() / 1000);
    lists.mockImplementation(async (_u: number, type: string) =>
      type === "ANIME"
        ? listResult([entry({ id: 1, progress: 1, media: media({ id: 1, episodes: 12, nextAiringEpisode: { episode: 4, airingAt: now + 3600 } }) })])
        : listResult([]),
    );
    renderWithProviders(<Dashboard />);
    await screen.findByText("dashboard.catchUp");
    const order = h2s();
    expect(order.indexOf("dashboard.catchUp")).toBe(order.indexOf("dashboard.continueBoth") - 1);
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("puts the rail beside the page when there is room and below it when there is not", async () => {
    const { unmount } = renderWithProviders(<Dashboard />);
    expect((await screen.findByText("dashboard.stats")).closest("aside")).toHaveClass("sticky");
    unmount();
    width = 900;
    renderWithProviders(<Dashboard />);
    expect((await screen.findByText("dashboard.stats")).closest("aside")).not.toHaveClass("sticky");
  });

  it("leaves the detected title to the docked window on the phone", async () => {
    phone = true;
    useNowPlaying.setState({ current: nowPlaying() });
    renderWithProviders(<Dashboard />);
    await screen.findByText("dashboard.stats");
    expect(screen.queryByRole("region", { name: "dashboard.nowPlaying" })).toBeNull();
  });

  it("puts the statistics and activity on a second page on the phone", async () => {
    phone = true;
    renderWithProviders(<Dashboard />);
    const stats = await screen.findByText("dashboard.stats");
    expect(screen.getByRole("region", { name: "dashboard.pageMine" })).toContainElement(stats);
    expect(screen.getByRole("region", { name: "dashboard.pageOverview" })).toContainElement(screen.getByText("dashboard.myLists"));
  });

  it("renders empty lists without a NaN anywhere", async () => {
    lists.mockImplementation(async () => listResult([]));
    const { container } = renderWithProviders(<Dashboard />);
    await waitFor(() => expect(screen.getByText("dashboard.stats")).toBeInTheDocument());
    expect(container.textContent).not.toContain("NaN");
    expect(container.textContent).not.toContain("0 / 0");
    expect(screen.getByText("dashboard.nothingWatching")).toBeInTheDocument();
  });
});

/** A list that has not answered is unknown, and nothing on the page may put a zero or "empty" in its place. */
describe("Dashboard without the manga list", () => {
  const cell = (label: string) => screen.getByText(label).parentElement!;
  const cases: [string, () => Promise<never>][] = [
    ["failed", () => Promise.reject(new Error("NETWORK"))],
    ["is still loading", () => new Promise<never>(() => {})],
  ];

  it.each(cases)("states no manga figures when it %s", async (_name, manga) => {
    lists.mockImplementation((_u: number, type: string) =>
      type === "ANIME" ? Promise.resolve(listResult([entry({ id: 1, status: "COMPLETED", media: media({ id: 1 }) })])) : manga(),
    );
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Dashboard />);
    await screen.findByText("dashboard.stats");
    expect(cell("dashboard.statManga")).toHaveTextContent(/–$/);
    expect(cell("dashboard.statChapters")).toHaveTextContent(/–$/);
    expect(cell("dashboard.statAnime")).toHaveTextContent(/1$/);
    expect(screen.queryByText("dashboard.nothingWatching")).toBeNull();
    const toggle = screen.getByRole("button", { name: /^common\.manga/ });
    expect(toggle).toHaveTextContent(/^common\.manga$/);
    await user.click(toggle);
    expect(screen.queryByText("dashboard.shelfEmpty")).toBeNull();
  });

  it("says that it failed where its shelves would stand, and fills them after a retry", async () => {
    let fails = true;
    lists.mockImplementation(async (_u: number, type: string) => {
      if (type === "MANGA" && fails) throw new Error("NETWORK");
      return listResult([entry({ id: 1, media: media({ id: 1 }) })]);
    });
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Dashboard />);
    await user.click(await screen.findByRole("button", { name: /^common\.manga/ }));
    const shelves = screen.getByRole("heading", { name: "dashboard.myLists" }).closest("section")!;
    const alert = await within(shelves).findByRole("alert");
    fails = false;
    await user.click(within(alert).getByRole("button", { name: "common.retry" }));
    expect(await screen.findByRole("link", { name: "status.MANGA.CURRENT, 1" })).toBeInTheDocument();
    expect(cell("dashboard.statManga")).toHaveTextContent(/1$/);
  });
});
