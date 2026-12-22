import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import type { CharacterDetail, MediaYearEdge, MediaYearPage, PersonMediaEdge, StaffDetail, StaffRoleEdge, StaffRolesPage, StudioDetail } from "@/api/social";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders, signIn, signOut } from "@/test/render";

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));

const detail: StaffDetail = {
  id: 500,
  name: { full: "Konomi Kohara", native: null },
  image: null,
  description: null,
  primaryOccupations: ["Voice Actor"],
  gender: null,
  age: null,
  homeTown: null,
  yearsActive: null,
  languageV2: null,
  dateOfBirth: null,
  dateOfDeath: null,
  favourites: 0,
  siteUrl: null,
  isFavourite: false,
  isFavouriteBlocked: false,
  staffMedia: { edges: [] },
  characters: { nodes: [] },
};

let staffDetail = detail;

const role = (id: number, year: number | null, title: string, name: string, weight = "SUPPORTING"): StaffRoleEdge => ({
  id,
  characterRole: weight,
  characterName: null,
  node: {
    id: 1000 + id,
    type: "ANIME",
    title: { romaji: title, english: null, native: null },
    coverImage: { large: null },
    format: "TV",
    isAdult: false,
    genres: [],
    startDate: { year },
  } as NonNullable<StaffRoleEdge["node"]>,
  characters: [{ id: 9000 + id, name: { full: name }, image: { medium: null } }],
});

const page = (edges: StaffRoleEdge[], currentPage: number, hasNextPage: boolean): StaffRolesPage => ({
  pageInfo: { currentPage, hasNextPage },
  edges,
});

const staffRoles = vi.fn<(id: number, page: number, mine?: boolean) => Promise<StaffRolesPage>>();

const characterDetail: CharacterDetail = {
  id: 41,
  name: { full: "Roxy Migurdia", native: null, alternative: [] },
  image: null,
  description: null,
  gender: null,
  age: null,
  bloodType: null,
  dateOfBirth: null,
  favourites: 0,
  siteUrl: null,
  isFavourite: false,
  isFavouriteBlocked: false,
  media: { edges: [] },
};

const studioDetail: StudioDetail = { id: 31, name: "Studio Bind", isAnimationStudio: true, favourites: 0, siteUrl: null, isFavourite: false };

const mediaRole = (id: number, year: number | null, title: string, extra: Partial<MediaYearEdge> = {}): MediaYearEdge => ({
  id,
  node: {
    id: 1000 + id,
    type: "ANIME",
    title: { romaji: title, english: null, native: null },
    coverImage: { large: null },
    format: "TV",
    isAdult: false,
    genres: [],
    startDate: { year },
  } as NonNullable<MediaYearEdge["node"]>,
  ...extra,
});

const characterMedia = vi.fn<(id: number, page: number, mine?: boolean) => Promise<MediaYearPage>>();
const studioMedia = vi.fn<(id: number, page: number, mine?: boolean) => Promise<MediaYearPage>>();

const staffWorks = vi.fn<(id: number, page: number) => Promise<{ pageInfo: { currentPage: number; hasNextPage: boolean }; edges: PersonMediaEdge[] }>>();

vi.mock("@/api/social", async (orig) => ({
  ...(await orig<typeof import("@/api/social")>()),
  staff: () => Promise.resolve(staffDetail),
  staffWorks: (id: number, page: number) => staffWorks(id, page),
  character: () => Promise.resolve(characterDetail),
  studio: () => Promise.resolve(studioDetail),
  staffRoles: (id: number, page: number, mine?: boolean) => (mine ? staffRoles(id, page, true) : staffRoles(id, page)),
  characterMedia: (id: number, page: number, mine?: boolean) => (mine ? characterMedia(id, page, true) : characterMedia(id, page)),
  studioMedia: (id: number, page: number, mine?: boolean) => (mine ? studioMedia(id, page, true) : studioMedia(id, page)),
}));

import { CharacterPage, StaffPage, StudioPage } from "./Person";

function mount(route = "/staff/500") {
  return renderWithProviders(
    <Routes>
      <Route path="/staff/:id" element={<StaffPage />} />
      <Route path="/character/:id" element={<CharacterPage />} />
      <Route path="/studio/:id" element={<StudioPage />} />
    </Routes>,
    { route },
  );
}

const rolesSection = () => screen.getByRole("heading", { name: "person.roles" }).closest("section")!;

beforeEach(() => {
  staffDetail = detail;
  for (const ask of [staffRoles, characterMedia, studioMedia, staffWorks]) ask.mockReset();
  useContentFilter.setState({ level: "off", ready: true, error: null });
  signIn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  signOut();
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("StaffPage roles", () => {
  it("groups the roles by year, newest first, with an undated title as upcoming", async () => {
    staffRoles.mockResolvedValueOnce(
      page([role(1, null, "Next Season", "Aki"), role(2, 2024, "Older", "Nao"), role(3, 2026, "Newer", "Mei", "MAIN")], 1, true),
    );
    mount();
    await screen.findByRole("heading", { name: "person.roles" });
    const section = rolesSection();
    expect(within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["person.rolesUpcoming", "2026", "2024"]);
    for (const link of within(section).getAllByRole("link", { name: "Newer" })) expect(link).toHaveAttribute("href", "/media/1003");
    expect(within(section).getByRole("link", { name: "Mei" })).toHaveAttribute("href", "/character/9003");
    expect(within(section).getByText("format.TV · detail.roleMain")).toBeInTheDocument();
    // A page is still behind, so the header makes no count that the next request could change.
    expect(within(section).queryByText("3")).toBeNull();
    expect(staffRoles).toHaveBeenCalledTimes(1);
  });

  it("asks for the next page on a press alone, and counts once the last page is in", async () => {
    staffRoles
      .mockResolvedValueOnce(page([role(1, 2026, "First", "Aki")], 1, true))
      .mockResolvedValueOnce(page([role(2, 2025, "Second", "Nao")], 2, false));
    const user = userEvent.setup({ delay: null });
    mount();
    await screen.findByText("Aki");
    expect(staffRoles).toHaveBeenCalledTimes(1);
    expect(staffRoles).toHaveBeenCalledWith(500, 1);
    await user.click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    await screen.findByText("Nao");
    expect(staffRoles).toHaveBeenLastCalledWith(500, 2);
    expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
    expect(within(rolesSection()).getByText("2")).toBeInTheDocument();
  });

  it("draws no section for a staff member AniList lists no roles for", async () => {
    staffRoles.mockResolvedValueOnce(page([], 1, false));
    mount();
    await screen.findByRole("heading", { name: "Konomi Kohara" });
    await waitFor(() => expect(staffRoles).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("heading", { name: "person.roles" })).toBeNull();
  });

  it("says the roles could not be loaded and offers to try again", async () => {
    staffRoles.mockRejectedValueOnce(new Error("NETWORK")).mockResolvedValueOnce(page([role(1, 2026, "First", "Aki")], 1, false));
    const user = userEvent.setup({ delay: null });
    mount();
    expect(await screen.findByText("person.rolesFailed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "common.retry" }));
    expect(await screen.findByText("Aki")).toBeInTheDocument();
    expect(screen.queryByText("person.rolesFailed")).toBeNull();
  });
});

describe("CharacterPage and StudioPage by year", () => {
  it("lists a character's appearances by year with the Japanese voice on the card, and no popularity strip", async () => {
    const voice = { id: 500, name: { full: "Konomi Kohara" }, image: { medium: null } };
    characterMedia.mockResolvedValueOnce({
      pageInfo: { currentPage: 1, hasNextPage: false },
      edges: [mediaRole(1, 2024, "Older", { characterRole: "SUPPORTING", voiceActors: [] }), mediaRole(2, 2026, "Newer", { characterRole: "MAIN", voiceActors: [voice] })],
    });
    mount("/character/41");
    await screen.findByRole("heading", { name: "person.appearances" });
    const section = screen.getByRole("heading", { name: "person.appearances" }).closest("section")!;
    expect(within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["2026", "2024"]);
    expect(within(section).getByRole("link", { name: "Konomi Kohara" })).toHaveAttribute("href", "/staff/500");
    expect(within(section).getByText("format.TV · detail.roleMain")).toBeInTheDocument();
    expect(within(section).getByText("2")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "person.appearsIn" })).toBeNull();
    expect(characterMedia).toHaveBeenCalledWith(41, 1);
  });

  it("lists a studio's productions by year and marks the ones it was the main studio of", async () => {
    studioMedia.mockResolvedValueOnce({
      pageInfo: { currentPage: 1, hasNextPage: false },
      edges: [mediaRole(1, 2025, "Lead", { isMainStudio: true }), mediaRole(2, 2025, "Helped", { isMainStudio: false })],
    });
    mount("/studio/31");
    await screen.findByRole("heading", { name: "person.productions" });
    const section = screen.getByRole("heading", { name: "person.productions" }).closest("section")!;
    expect(within(section).getByText("format.TV · person.mainStudio")).toBeInTheDocument();
    expect(within(section).getAllByText("format.TV")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "social.loadMorePlain" })).toBeNull();
    expect(studioMedia).toHaveBeenCalledWith(31, 1);
  });
});

describe("only what is on the own list", () => {
  const mine = () => screen.getByRole("radio", { name: "person.onMyList" });
  const everything = () => screen.getByRole("radio", { name: "person.allTitles" });

  it("asks AniList for the listed titles on a press and keeps the whole list behind the other choice", async () => {
    studioMedia.mockImplementation(async (_id, _page, own) => ({
      pageInfo: { currentPage: 1, hasNextPage: false },
      edges: own ? [mediaRole(2, 2025, "Listed")] : [mediaRole(1, 2026, "Unlisted"), mediaRole(2, 2025, "Listed")],
    }));
    const user = userEvent.setup({ delay: null });
    mount("/studio/31");
    expect(await screen.findByText("Unlisted")).toBeInTheDocument();
    expect(everything()).toBeChecked();
    await user.click(mine());
    await waitFor(() => expect(screen.queryByText("Unlisted")).toBeNull());
    expect(screen.getByText("Listed")).toBeInTheDocument();
    expect(studioMedia).toHaveBeenLastCalledWith(31, 1, true);
    await user.click(everything());
    expect(await screen.findByText("Unlisted")).toBeInTheDocument();
  });

  it("opens narrowed from a link that says so, and says when nothing is left", async () => {
    characterMedia.mockResolvedValue({ pageInfo: { currentPage: 1, hasNextPage: false }, edges: [] });
    mount("/character/41?mine=1");
    expect(await screen.findByText("person.noneOnMyList")).toBeInTheDocument();
    expect(mine()).toBeChecked();
    expect(characterMedia).toHaveBeenCalledWith(41, 1, true);
  });

  it("narrows a staff member's works as well, where there are no roles to narrow", async () => {
    const work = (id: number, title: string): PersonMediaEdge => ({ staffRole: "Director", node: mediaRole(id, 2020, title).node! });
    staffDetail = { ...detail, staffMedia: { edges: [work(1, "Unlisted work"), work(2, "Listed work")] } };
    staffRoles.mockResolvedValue(page([], 1, false));
    staffWorks.mockResolvedValue({ pageInfo: { currentPage: 1, hasNextPage: false }, edges: [work(2, "Listed work")] });
    const user = userEvent.setup({ delay: null });
    mount();
    expect(await screen.findByTitle("Unlisted work")).toBeInTheDocument();
    await waitFor(() => expect(staffRoles).toHaveBeenCalledTimes(1));
    expect(staffWorks).not.toHaveBeenCalled();
    await user.click(mine());
    await waitFor(() => expect(screen.queryByTitle("Unlisted work")).toBeNull());
    expect(screen.getByTitle("Listed work")).toBeInTheDocument();
    expect(staffWorks).toHaveBeenCalledWith(500, 1);
  });

  it("offers no such choice without an AniList account, which has no list there to ask for", async () => {
    signOut();
    studioMedia.mockResolvedValue({ pageInfo: { currentPage: 1, hasNextPage: false }, edges: [mediaRole(1, 2026, "Shown")] });
    mount("/studio/31?mine=1");
    expect(await screen.findByText("Shown")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "person.onMyList" })).toBeNull();
    expect(studioMedia).toHaveBeenCalledWith(31, 1);
  });
});

describe("what the content filter hides on a person page", () => {
  const hidden = (id: number, over: { isAdult?: boolean; genres?: string[] }) => {
    const edge = mediaRole(id, 2025, `Hidden ${id}`);
    return { ...edge, node: { ...edge.node!, ...over } };
  };
  const productions = async () => (await screen.findByRole("heading", { name: "person.productions" })).closest("section")!;

  beforeEach(() => useContentFilter.setState({ level: "strict", ready: true, error: null }));

  it("is left out of the count and named under the header", async () => {
    studioMedia.mockResolvedValue({ pageInfo: { currentPage: 1, hasNextPage: false }, edges: [mediaRole(1, 2026, "Shown"), hidden(2, { isAdult: true }), hidden(3, { genres: ["Ecchi"] })] });
    mount("/studio/31");
    const section = await productions();
    expect(await within(section).findByText("Shown")).toBeInTheDocument();
    expect(within(section).getByText("1")).toBeInTheDocument();
    expect(within(section).queryByText("3")).toBeNull();
    expect(within(section).getByText(/^list\.hiddenBoth/)).toBeInTheDocument();
  });

  it("explains a list it hides completely", async () => {
    studioMedia.mockResolvedValue({ pageInfo: { currentPage: 1, hasNextPage: false }, edges: [hidden(2, { isAdult: true })] });
    mount("/studio/31");
    const section = await productions();
    expect(await within(section).findByText(/^list\.hiddenAdult/)).toBeInTheDocument();
    expect(within(section).getByText("0")).toBeInTheDocument();
  });

  it("is left out of a staff member's works the same way", async () => {
    const work = (edge: MediaYearEdge): PersonMediaEdge => ({ staffRole: "Director", node: edge.node! });
    staffDetail = { ...detail, staffMedia: { edges: [work(mediaRole(1, 2020, "Shown work")), work(hidden(2, { isAdult: true }))] } };
    staffRoles.mockResolvedValue(page([], 1, false));
    mount();
    const section = (await screen.findByRole("heading", { name: "person.appearsIn" })).closest("section")!;
    expect(within(section).getByTitle("Shown work")).toBeInTheDocument();
    expect(within(section).getByText("1")).toBeInTheDocument();
    expect(within(section).getByText(/^list\.hiddenAdult/)).toBeInTheDocument();
  });
});
