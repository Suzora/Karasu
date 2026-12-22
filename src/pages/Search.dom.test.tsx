import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders, settle, signIn, signOut, useLocalProfile } from "@/test/render";
import { entry, listResult, media } from "@/test/fixtures";
import { forgetAllTold, noteAdded } from "@/lib/sessionEntries";
import { useAuth } from "@/stores/auth";
import { useTheme } from "@/stores/theme";

const browse = vi.fn();
const sections = vi.fn();
const people = vi.fn();
const peoplePage = vi.fn();
const friends = vi.fn();
const feed = vi.fn();
const services = vi.fn();
const localList = vi.fn();

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  fetchMediaList: (...args: unknown[]) => localList(...args),
}));

vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  browseMedia: (...args: unknown[]) => browse(...args),
  browseSections: (...args: unknown[]) => sections(...args),
  genreTagCollections: () => Promise.resolve({ genres: ["Action", "Ecchi", "Hentai"], tags: [{ name: "Travel", isAdult: false }] }),
  linkServices: (...args: unknown[]) => services(...args),
}));

vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  browsePeople: (...args: unknown[]) => people(...args),
  browsePeoplePage: (...args: unknown[]) => peoplePage(...args),
  popularFriends: (...args: unknown[]) => friends(...args),
  reviewFeed: (...args: unknown[]) => feed(...args),
}));

import Search from "./Search";

function Url() {
  const { search } = useLocation();
  return <output data-testid="url">{search}</output>;
}

beforeEach(() => {
  signIn();
  useContentFilter.setState({ level: "off", ready: true, error: null });
  browse.mockReset();
  browse.mockResolvedValue({ media: [], pageInfo: { hasNextPage: false } });
  sections.mockReset();
  sections.mockResolvedValue({});
  people.mockReset();
  people.mockResolvedValue({});
  peoplePage.mockReset();
  feed.mockReset();
  feed.mockResolvedValue({ pageInfo: { hasNextPage: false }, reviews: [] });
  friends.mockReset();
  friends.mockResolvedValue([]);
  services.mockReset();
  services.mockResolvedValue([{ id: 5, site: "Service A", language: null }, { id: 9, site: "Service B", language: null }]);
});

afterEach(() => {
  vi.useRealTimers();
  forgetAllTold();
  signOut();
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("Search in the URL", () => {
  it("brings back the query, the scope and a filter from the URL it returns to, without taking the focus", async () => {
    renderWithProviders(<Search />, { route: "/search?scope=MANGA&q=frieren&status=FINISHED" });

    const field = screen.getByRole("searchbox", { name: "search.placeholder" });
    expect(field).toHaveValue("frieren");
    expect(field).not.toHaveFocus();
    expect(screen.getByRole("button", { name: "search.manga" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(browse).toHaveBeenCalled());
    const [type, filters] = browse.mock.calls[0];
    expect(type).toBe("MANGA");
    expect(filters).toMatchObject({ search: "frieren", status: "FINISHED" });
  });

  it("writes a picked scope into the URL and keeps the filters a flip does not touch", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search?scope=MANGA&format=NOVEL&status=FINISHED" },
    );

    await user.click(screen.getByRole("button", { name: "search.anime" }));

    // The format belongs to the other medium and goes; the status means the same for both and stays.
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^\?status=FINISHED$/));
  });

  it("keeps a format it arrives with, in the URL and in every request", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search?scope=MANGA&q=frieren&format=NOVEL&status=FINISHED" },
    );
    await waitFor(() => expect(browse).toHaveBeenCalled());
    await settle();
    expect(screen.getByTestId("url")).toHaveTextContent("format=NOVEL");
    expect(browse.mock.calls.every(([, f]) => (f as { formats?: string[] }).formats?.join() === "NOVEL")).toBe(true);
  });

  it("takes the focus when reached by a link, so typing can start at once", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Go to="/search" />} />
        <Route path="/search" element={<Search />} />
      </Routes>,
    );
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(await screen.findByRole("searchbox", { name: "search.placeholder" })).toHaveFocus();
  });
});

function Go({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)}>
      go
    </button>
  );
}

describe("Search on the way back", () => {
  const nav: { go: NavigateFunction } = { go: () => {} };
  function Nav() {
    nav.go = useNavigate();
    return null;
  }
  // A cache that outlives the page, as the app's does; the shared test client drops a query the moment it unmounts.
  function app() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/search?q=frieren"]}>
          <Nav />
          <Routes>
            <Route path="/search" element={<Search />} />
            <Route path="/media/:id" element={<p>title</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return client;
  }

  afterEach(() => vi.useRealTimers());

  it("shows the pages it had without asking again, however old they are", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    app();
    await waitFor(() => expect(browse).toHaveBeenCalledTimes(1));
    act(() => nav.go("/media/1"));
    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    act(() => nav.go(-1));
    await screen.findByRole("searchbox", { name: "search.placeholder" });
    await settle();
    expect(browse).toHaveBeenCalledTimes(1);
  });

  it("shows the pages it had on Back to another entry of the page it is already on", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    app();
    await waitFor(() => expect(browse).toHaveBeenCalledTimes(1));
    // A link to the bare page keeps this component mounted and points its observer at another key.
    act(() => nav.go("/search"));
    await waitFor(() => expect(screen.getByRole("searchbox", { name: "search.placeholder" })).toHaveValue(""));
    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    act(() => nav.go(-1));
    await waitFor(() => expect(screen.getByRole("searchbox", { name: "search.placeholder" })).toHaveValue("frieren"));
    await settle();
    expect(browse).toHaveBeenCalledTimes(1);
  });

  it("asks again once something marked the search out of date while it was away", async () => {
    const client = app();
    await waitFor(() => expect(browse).toHaveBeenCalledTimes(1));
    act(() => nav.go("/media/1"));
    await act(() => client.invalidateQueries());
    act(() => nav.go(-1));
    await waitFor(() => expect(browse).toHaveBeenCalledTimes(2));
  });
});

/** On the desktop every filter stands in the column; the phone folds them behind one button. */
describe("Search filters", () => {
  it("shows every filter in the column, counts what is active and clears it", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search?status=FINISHED" },
    );
    // Status is one of the folded ones, so the fold says that something in it is on.
    expect(screen.queryByRole("combobox", { name: "search.statusLabel" })).toBeNull();
    const fold = screen.getByRole("button", { name: /^search\.moreFilters/ });
    expect(fold).toHaveTextContent("1");
    await user.click(fold);
    expect(screen.getByRole("combobox", { name: "search.statusLabel" })).toHaveValue("FINISHED");
    expect(screen.getByRole("complementary")).toHaveTextContent("(1)");
    await user.click(screen.getByRole("button", { name: "list.clearFilter" }));
    await waitFor(() => expect(screen.getByTestId("url")).toBeEmptyDOMElement());
  });

  const at = (route: string) =>
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route },
    );
  const lastFilters = () => browse.mock.lastCall?.[1] as Record<string, unknown>;

  it("narrows to several services, asking AniList for their names only once the row is opened", async () => {
    const user = userEvent.setup({ delay: null });
    at("/search?sort=POPULARITY_DESC");
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(services).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /^search\.serviceLabel/ }));
    expect(screen.getByText("search.serviceNote")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Service A" }));
    await user.click(screen.getByRole("button", { name: "Service B" }));
    await waitFor(() => expect(lastFilters()).toMatchObject({ services: [5, 9] }));
    // A second press takes it back, since "not on this service" is nothing AniList can answer.
    await user.click(screen.getByRole("button", { name: "Service A" }));
    await waitFor(() => expect(lastFilters()).toMatchObject({ services: [9] }));
    expect(services).toHaveBeenCalledExactlyOnceWith("ANIME");
  });

  it("names the services a link arrives with", async () => {
    at("/search?service=9");
    await waitFor(() => expect(screen.getByRole("button", { name: /^search\.serviceLabel/ })).toHaveTextContent("Service B"));
    // The chosen value is in the name too, not only on screen.
    expect(screen.getByRole("button", { name: "search.serviceLabel: Service B" })).toBeInTheDocument();
  });

  it("picks several formats", async () => {
    const user = userEvent.setup({ delay: null });
    at("/search?format=MOVIE");
    await user.click(screen.getByRole("button", { name: /^list\.formatLabel/ }));
    await user.click(screen.getByRole("button", { name: "format.TV" }));
    await waitFor(() => expect(lastFilters()).toMatchObject({ formats: ["TV", "MOVIE"] }));
  });

  it("asks once for a typed range, after the typing pauses", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ delay: null });
    at("/search?sort=POPULARITY_DESC");
    await waitFor(() => expect(browse).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: /^search\.moreFilters/ }));
    await user.click(screen.getByRole("button", { name: /^search\.episodesLabel/ }));
    await user.type(screen.getByRole("spinbutton", { name: "search.rangeMin" }), "12");
    await settle();
    await waitFor(() => expect(browse).toHaveBeenCalledTimes(2));
    expect(lastFilters()).toMatchObject({ countFrom: 12 });
    expect(screen.getByTestId("url")).toHaveTextContent("min=12");
  });

  it("offers a tag's strength only once a tag is picked", async () => {
    const user = userEvent.setup({ delay: null });
    at("/search");
    await user.click(screen.getByRole("button", { name: /^search\.moreFilters/ }));
    expect(screen.queryByRole("combobox", { name: "search.tagRankLabel" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^search\.tagLabel/ }));
    await user.click(await screen.findByRole("button", { name: "Travel" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "search.tagRankLabel" }), "60");
    await waitFor(() => expect(lastFilters()).toMatchObject({ tagIn: ["Travel"], minTagRank: 60 }));
  });

  it("drops what belongs to one medium on the way to the other", async () => {
    const user = userEvent.setup({ delay: null });
    at("/search?format=TV&service=5&min=12&score=80&unlisted=1");
    await user.click(screen.getByRole("button", { name: "search.manga" }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^\?scope=MANGA&score=80&unlisted=1$/));
  });

  it("lets AniList leave out the own list when signed in", async () => {
    const user = userEvent.setup({ delay: null });
    at("/search");
    await user.click(screen.getByRole("switch", { name: "search.unlisted" }));
    await waitFor(() => expect(lastFilters()).toMatchObject({ unlisted: true }));
  });

  it("drops a title from that view once it was added, without asking again", async () => {
    browse.mockResolvedValue({ media: [title(1, "Added"), title(2, "Left")], pageInfo: { hasNextPage: false } });
    at("/search?unlisted=1");
    expect((await screen.findAllByText("Added")).length).toBeGreaterThan(0);
    act(() => noteAdded(useAuth.getState().viewer!.id, 1, { id: 8, status: "PLANNING", progress: 0, score: 0, repeat: 0, notes: null }));
    expect(screen.queryByText("Added")).toBeNull();
    expect(screen.getAllByText("Left").length).toBeGreaterThan(0);
    expect(browse).toHaveBeenCalledTimes(1);
  });

  it("offers no own-list switch to someone without a list", () => {
    signOut();
    at("/search?unlisted=1");
    expect(screen.queryByRole("switch", { name: "search.unlisted" })).toBeNull();
    expect(browse).not.toHaveBeenCalled();
  });

  it("leaves out the local list itself, and keeps Load more when a page holds nothing else", async () => {
    signOut();
    useLocalProfile();
    localList.mockResolvedValue(listResult([entry({ mediaId: 1 })]));
    browse.mockResolvedValue({ media: [title(1, "Known")], pageInfo: { hasNextPage: true } });
    at("/search?unlisted=1");
    expect(await screen.findByText("search.pageEmpty", { selector: "[role=status]" })).toBeInTheDocument();
    expect(screen.queryByText("Known")).toBeNull();
    expect(lastFilters().unlisted).toBeUndefined();
    expect(screen.getByRole("button", { name: "social.loadMorePlain" })).toBeEnabled();
  });
});

const title = (id: number, name: string, over: Record<string, unknown> = {}) =>
  ({ ...media({ id, title: { romaji: name, english: name, native: null } }), mediaListEntry: null, ...over });
const page = (...items: unknown[]) => ({ media: items });
const person = (id: number, name: string, favourites: number) => ({ id, name: { full: name }, image: null, favourites });

/** AniList's own search page shows these with nothing typed; Karasu shows them from one cached request a medium. */
describe("Search with nothing typed", () => {
  it("shows a medium's sections in AniList's order, each with a way to everything it samples", async () => {
    sections.mockResolvedValue({
      trending: page(title(1, "Trend One")),
      season: page(title(2, "Season One")),
      nextSeason: page(title(3, "Next One")),
      popular: page(title(4, "Popular One")),
      top: page(title(5, "Top One", { popularity: 490000 })),
    });
    renderWithProviders(<Search />, { route: "/search" });

    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual([
      "search.browseTrending",
      "search.browseSeason",
      "search.browseNextSeason",
      "search.browsePopular",
      "search.browseTop",
    ]);
    expect(screen.getAllByRole("link", { name: /dashboard\.showAll/ })).toHaveLength(5);
    expect(screen.getByRole("link", { name: /#1/ })).toHaveTextContent("Top One");
    // The lens chips went with the sections, which open the same views.
    expect(screen.queryByRole("button", { name: /search\.chip/ })).toBeNull();
    expect(sections).toHaveBeenCalledTimes(1);
    expect(sections.mock.calls[0][0]).toBe("ANIME");
    expect(browse).not.toHaveBeenCalled();
  });

  it("shows manga its own sections, with no season among them", async () => {
    sections.mockResolvedValue({ trending: page(title(1, "A")), popular: page(title(2, "B")), manhwa: page(title(3, "C")), top: page(title(4, "D")) });
    renderWithProviders(<Search />, { route: "/search?scope=MANGA" });
    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["search.browseTrending", "search.browsePopular", "search.browseManhwa", "search.browseTop"]);
    expect(sections.mock.calls[0][0]).toBe("MANGA");
  });

  it("hides what the content filter hides, counts a title in two sections once, and keeps AniList's ranks", async () => {
    useContentFilter.setState({ level: "strict", ready: true, error: null });
    const ecchi = title(9, "Hidden", { genres: ["Ecchi"] });
    sections.mockResolvedValue({
      trending: page(ecchi, title(1, "Shown")),
      top: page(title(5, "First"), ecchi, title(6, "Third")),
    });
    renderWithProviders(<Search />, { route: "/search" });

    await screen.findByText("Shown");
    expect(screen.queryByText("Hidden")).toBeNull();
    expect(screen.getByText(/list\.hiddenSuggestive/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#1/ })).toHaveTextContent("First");
    expect(screen.getByRole("link", { name: /#3/ })).toHaveTextContent("Third");
    expect(screen.queryByRole("link", { name: /#2/ })).toBeNull();
  });

  it("opens a section's Show all as the paged grid under its name, with the way back", async () => {
    const user = userEvent.setup({ delay: null });
    sections.mockResolvedValue({ trending: page(title(1, "Trend One")) });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search" },
    );

    await user.click(await screen.findByRole("link", { name: /search\.browseTrending/ }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^\?sort=TRENDING_DESC$/));
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(browse.mock.calls[0][1]).toMatchObject({ sort: "TRENDING_DESC", search: undefined });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("search.browseTrending");

    await user.click(screen.getByRole("link", { name: "search.browseBack" }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^$/));
    expect(await screen.findAllByRole("heading", { level: 2 })).toHaveLength(1);
  });

  /** The old lenses set the sort alone, which counted as no filter, so three of the four fetched nothing at all. */
  it("browses a chosen sort with nothing typed, naming the section it is", async () => {
    renderWithProviders(<Search />, { route: "/search?scope=MANGA&sort=SCORE_DESC" });
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(browse.mock.calls[0][0]).toBe("MANGA");
    expect(browse.mock.calls[0][1]).toMatchObject({ sort: "SCORE_DESC" });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("search.browseTop");
    expect(sections).not.toHaveBeenCalled();
  });

  it("names no section once a Show all is refined", async () => {
    renderWithProviders(<Search />, { route: "/search?sort=TRENDING_DESC&genre=Drama" });
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("shows characters today's birthdays and the most favourited, and staff theirs from the same answer", async () => {
    const user = userEvent.setup({ delay: null });
    people.mockResolvedValue({
      characterBirthdays: { characters: [person(1, "Kenma Kozume", 9943)] },
      characterFavourites: { characters: [person(2, "Satoru Gojou", 39511)] },
      staffBirthdays: { staff: [person(3, "Akari Kitou", 4943)] },
      staffFavourites: { staff: [person(4, "Kenjirou Tsuda", 20117)] },
    });
    renderWithProviders(<Search />, { route: "/search?scope=CHARACTERS" });

    expect(await screen.findByRole("link", { name: /Kenma Kozume/ })).toHaveAttribute("href", "/character/1");
    expect(screen.getByRole("link", { name: /Satoru Gojou/ })).toHaveTextContent("40k");
    // The heart is drawn, so the count says what it counts to a screen reader.
    expect(screen.getByRole("link", { name: /Satoru Gojou.*detail\.favorites/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "search.browseFavouriteCharacters" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "search.staffScope" }));
    expect(await screen.findByRole("link", { name: /Akari Kitou/ })).toHaveAttribute("href", "/staff/3");
    expect(screen.getByRole("heading", { name: "search.browseFavouriteStaff" })).toBeInTheDocument();
    // One answer serves both scopes, keyed by AniList's day.
    expect(people).toHaveBeenCalledTimes(1);
    expect(people.mock.calls[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("opens a people section's Show all as a list that pages on a button", async () => {
    const user = userEvent.setup({ delay: null });
    peoplePage
      .mockResolvedValueOnce({ pageInfo: { hasNextPage: true }, rows: [person(2, "Satoru Gojou", 39511)] })
      .mockResolvedValueOnce({ pageInfo: { hasNextPage: false }, rows: [person(5, "Levi", 38900)] });
    renderWithProviders(<Search />, { route: "/search?scope=CHARACTERS&browse=favourites" });

    expect(await screen.findByRole("link", { name: /Satoru Gojou/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("search.browseFavouriteCharacters");
    expect(peoplePage).toHaveBeenCalledWith("character", "favourites", 1);
    expect(people).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    expect(await screen.findByRole("link", { name: /Levi/ })).toBeInTheDocument();
    expect(peoplePage).toHaveBeenLastCalledWith("character", "favourites", 2);
  });

  /** A manga's year is the year it started, so the year a search names carries over while the anime season does not. */
  it("keeps the year on the way to manga and drops the season, which manga lack", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search?year=2026&season=FALL&sort=POPULARITY_DESC" },
    );
    await user.click(screen.getByRole("button", { name: "search.manga" }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^\?scope=MANGA&year=2026&sort=POPULARITY_DESC$/));
    await waitFor(() => expect(browse.mock.lastCall?.[0]).toBe("MANGA"));
    const filters = browse.mock.lastCall?.[1] as { year?: string; season?: string };
    expect(filters.year).toBe("2026");
    expect(filters.season).toBeUndefined();
  });

  /** The sections have no sort, and a select that already showed Popularity could never be picked to open its grid. */
  it("shows the sections' sort as Relevance, so every other sort opens its grid", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search" },
    );
    const select = await screen.findByRole("combobox", { name: "search.sortRow" });
    expect(select).toHaveValue("SEARCH_MATCH");
    await user.selectOptions(select, "POPULARITY_DESC");
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^\?sort=POPULARITY_DESC$/));
    expect(await screen.findByRole("heading", { level: 2, name: "search.browsePopular" })).toBeInTheDocument();
  });

  it("keeps a section's grid and its one request while a single character is typed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ delay: null, advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<Search />, { route: "/search?sort=TRENDING_DESC" });
      await waitFor(() => expect(browse).toHaveBeenCalledTimes(1));
      await user.type(screen.getByRole("searchbox", { name: "search.placeholder" }), "f");
      await act(() => vi.advanceTimersByTimeAsync(600));
      expect(browse).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("search.browseTrending");
    } finally {
      vi.useRealTimers();
    }
  });

  /** One character searched nothing, yet it once switched a filtered grid to relevance and asked for it again. */
  it("keeps a filtered grid's sort and its one request while a single character is typed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ delay: null, advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<Search />, { route: "/search?status=FINISHED" });
      await waitFor(() => expect(browse).toHaveBeenCalledTimes(1));
      await user.type(screen.getByRole("searchbox", { name: "search.placeholder" }), "f");
      await act(() => vi.advanceTimersByTimeAsync(600));
      expect(browse.mock.calls.map(([, f]) => (f as { sort: string }).sort)).toEqual(["POPULARITY_DESC"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("dates a manga in the top list by the year it started, since a manga has no season", async () => {
    sections.mockResolvedValue({
      top: page(title(4, "D", { type: "MANGA", format: "MANGA", season: null, seasonYear: null, startDate: { year: 1989 } })),
    });
    renderWithProviders(<Search />, { route: "/search?scope=MANGA" });
    expect(await screen.findByRole("link", { name: /#1/ })).toHaveTextContent("1989");
  });

  it("draws the day's titles from the oldest on, and opens the whole day", async () => {
    sections.mockResolvedValue({ day: page(title(1, "Newer", { startDate: { year: 2018 } }), title(2, "Older", { startDate: { year: 1987 } })) });
    renderWithProviders(<Search />, { route: "/search" });
    const older = await screen.findByText("Older");
    expect(older.compareDocumentPosition(screen.getByText("Newer")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: /dashboard\.showAll/ }).getAttribute("href")).toMatch(/year=-\d{4}&day=\d{4}/);
  });

  /** No filter row names the day, so without the heading a refined grid would hide why it is so short. */
  it("keeps naming the day once its grid is refined", async () => {
    renderWithProviders(<Search />, { route: "/search?sort=POPULARITY_DESC&year=-2025&day=1219&format=TV" });
    expect(await screen.findByRole("heading", { level: 2 })).toHaveTextContent("search.browseDay");
  });

  it("leaves a sequel out of the hidden gems, and says the whole list keeps them", async () => {
    const before = { edges: [{ relationType: "PREQUEL" }] };
    sections.mockResolvedValue({ gems: page(title(1, "Start here"), title(2, "Third season", { relations: before })) });
    const { unmount } = renderWithProviders(<Search />, { route: "/search" });
    await screen.findByText("Start here");
    expect(screen.queryByText("Third season")).toBeNull();
    const all = screen.getByRole("link", { name: /dashboard\.showAll/ }).getAttribute("href")!;
    unmount();
    renderWithProviders(<Search />, { route: all });
    expect(await screen.findByText("search.browseGemsAll")).toBeInTheDocument();
    expect(browse.mock.lastCall?.[1]).toMatchObject({ minScore: 80, maxUsers: 15000 });
  });

  /** The notice says what the screen left out, so a hidden title past the covers a row draws is not in it. */
  it("counts no hidden title past the covers a row draws", async () => {
    const cols = useTheme.getState().coverCols;
    useContentFilter.setState({ level: "strict", ready: true, error: null });
    useTheme.setState({ coverCols: 2 });
    try {
      sections.mockResolvedValue({ trending: page(title(1, "A"), title(2, "B"), title(9, "X", { genres: ["Ecchi"] })) });
      renderWithProviders(<Search />, { route: "/search" });
      await screen.findByText("A");
      expect(screen.queryByText(/list\.hiddenSuggestive/)).toBeNull();
    } finally {
      useTheme.setState({ coverCols: cols });
    }
  });

  it("says a term is too short rather than showing the sections as its answer", async () => {
    renderWithProviders(<Search />, { route: "/search?q=K" });
    expect(await screen.findByText("search.prompt")).toBeInTheDocument();
    expect(sections).not.toHaveBeenCalled();
  });

  it("says a name is too short rather than showing the people sections as its answer", async () => {
    renderWithProviders(<Search />, { route: "/search?scope=CHARACTERS&q=Ai" });
    expect(await screen.findByText("search.entityPrompt")).toBeInTheDocument();
    expect(people).not.toHaveBeenCalled();
  });

  /** The page and its sections read the season once between them, or a season's turn names one grid after another. */
  it("names a section after the season the page opened in, across a season's turn", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 8, 30, 23, 59));
      const user = userEvent.setup({ delay: null });
      sections.mockResolvedValue({ trending: page(title(1, "T")), season: page(title(2, "S")), nextSeason: page(title(3, "N")) });
      renderWithProviders(<Search />, { route: "/search" });
      await screen.findByRole("link", { name: /search\.browseSeason/ });
      vi.setSystemTime(new Date(2026, 9, 1, 0, 1));
      await user.click(screen.getByRole("link", { name: /search\.browseTrending/ }));
      await user.click(await screen.findByRole("link", { name: "search.browseBack" }));
      await user.click(await screen.findByRole("link", { name: /search\.browseSeason/ }));
      expect(await screen.findByRole("heading", { level: 2, name: "search.browseSeason" })).toBeInTheDocument();
      expect(sections.mock.calls.every(([, now]) => (now as { season: string }).season === "SUMMER")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a people list on the way to a medium", async () => {
    const user = userEvent.setup({ delay: null });
    peoplePage.mockResolvedValue({ pageInfo: { hasNextPage: false }, rows: [] });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search?scope=STAFF&browse=birthdays" },
    );
    await user.click(screen.getByRole("button", { name: "search.anime" }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^$/));
  });
});

describe("what friends are on", () => {
  const friend = (id: number, name: string, progress: number, m = media({ id: 1, title: { romaji: "Shared", english: "Shared", native: null } })) => ({
    progress,
    user: { id, name, avatar: null },
    media: m,
  });
  const trending = { trending: { media: [media({ id: 50, title: { romaji: "Trend", english: "Trend", native: null } })] } };

  it("shows a title two friends are on in a row of the start page, and names them", async () => {
    sections.mockResolvedValue(trending);
    friends.mockResolvedValue([friend(2, "Mikan", 4), friend(3, "Hoshi", 7)]);
    renderWithProviders(<Search />, { route: "/search" });
    expect(await screen.findByRole("heading", { name: /search\.browseFriends/ })).toBeInTheDocument();
    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(screen.getByText(/search\.friendsOn.*Mikan, Hoshi/)).toBeInTheDocument();
    expect(friends).toHaveBeenCalledExactlyOnceWith("ANIME");
  });

  it("draws no row while nobody shares a title", async () => {
    sections.mockResolvedValue(trending);
    friends.mockResolvedValue([friend(2, "Mikan", 4)]);
    renderWithProviders(<Search />, { route: "/search" });
    await screen.findByText("Trend");
    await waitFor(() => expect(screen.queryByRole("heading", { name: /search\.browseFriends/ })).toBeNull());
  });

  it("asks nothing without an account", async () => {
    useLocalProfile();
    sections.mockResolvedValue(trending);
    renderWithProviders(<Search />, { route: "/search" });
    await screen.findByText("Trend");
    expect(friends).not.toHaveBeenCalled();
  });

  it("opens the ranking with everyone's progress, and a typed search takes its place", async () => {
    const user = userEvent.setup({ delay: null });
    friends.mockResolvedValue([friend(2, "Mikan", 4), friend(3, "Hoshi", 7)]);
    renderWithProviders(<Search />, { route: "/search?browse=friends" });
    expect(await screen.findByText("Mikan 4 · Hoshi 7")).toBeInTheDocument();
    expect(sections).not.toHaveBeenCalled();
    await user.type(screen.getByRole("searchbox", { name: "search.placeholder" }), "frieren");
    await waitFor(() => expect(browse).toHaveBeenCalled());
    expect(screen.queryByText("Mikan 4 · Hoshi 7")).toBeNull();
  });

  it("leaves out a title the content filter hides", async () => {
    useContentFilter.setState({ level: "strict", ready: true, error: null });
    const adult = { ...media({ id: 9, title: { romaji: "Hidden", english: "Hidden", native: null } }), isAdult: true };
    friends.mockResolvedValue([friend(2, "Mikan", 4, adult), friend(3, "Hoshi", 7, adult)]);
    renderWithProviders(<Search />, { route: "/search?browse=friends" });
    expect(await screen.findByText(/list\.hiddenAdult/)).toBeInTheDocument();
    expect(screen.queryByText("Hidden")).toBeNull();
  });
});

describe("the reviews scope", () => {
  it("shows the newest of both mediums without a search field, since AniList searches no reviews", async () => {
    renderWithProviders(<Search />, { route: "/search?scope=REVIEWS" });
    await waitFor(() => expect(feed).toHaveBeenCalledExactlyOnceWith({ mediaType: undefined, helpful: false }, 1));
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("button", { name: "detail.reviews" })).toHaveAttribute("aria-pressed", "true");
    expect(sections).not.toHaveBeenCalled();
  });

  it("writes the order and the medium into the URL, and drops both on the way to another scope", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(
      <>
        <Search />
        <Url />
      </>,
      { route: "/search?scope=REVIEWS" },
    );
    await user.click(screen.getByRole("radio", { name: "search.reviewsHelpful" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "search.reviewsMedium" }), "MANGA");
    await waitFor(() => expect(feed).toHaveBeenLastCalledWith({ mediaType: "MANGA", helpful: true }, 1));
    expect(screen.getByTestId("url")).toHaveTextContent("?scope=REVIEWS&order=helpful&medium=MANGA");
    await user.click(screen.getByRole("button", { name: "search.anime" }));
    await waitFor(() => expect(screen.getByTestId("url")).toHaveTextContent(/^$/));
  });
});

describe("the genres the search offers", () => {
  const offered = async (level: "off" | "moderate" | "strict") => {
    useContentFilter.setState({ level, ready: true, error: null });
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Search />, { route: "/search" });
    await user.click(screen.getByRole("button", { name: /^search\.genreLabel/ }));
    await screen.findByRole("button", { name: "Action" });
    return ["Action", "Ecchi", "Hentai"].filter((name) => screen.queryByRole("button", { name }));
  };

  it("leaves out the ones the content filter hides, as the tags do", async () => {
    expect(await offered("strict")).toEqual(["Action"]);
  });

  it("keeps the suggestive one at the moderate level", async () => {
    expect(await offered("moderate")).toEqual(["Action", "Ecchi"]);
  });

  it("offers all of them with the filter off", async () => {
    expect(await offered("off")).toEqual(["Action", "Ecchi", "Hentai"]);
  });
});
