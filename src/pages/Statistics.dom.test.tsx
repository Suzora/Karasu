import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation, useNavigationType } from "react-router";
import type { MediaListEntry } from "@/api/types";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const row = { count: 2, meanScore: 8, minutesWatched: 600, chaptersRead: 0 };
const block = {
  count: 2, meanScore: 8, standardDeviation: 1, minutesWatched: 600, episodesWatched: 24, chaptersRead: 0, volumesRead: 0,
  genres: [{ ...row, genre: "Action" }],
  tags: [{ ...row, tag: { id: 7, name: "Magic" } }],
  voiceActors: [{ ...row, voiceActor: { id: 500, name: { full: "Some Voice", native: null }, image: null } }],
  studios: [{ ...row, studio: { id: 31, name: "Some Studio" } }],
  staff: [],
  formats: [{ format: "TV", count: 2, meanScore: 8 }],
  statuses: [{ status: "COMPLETED", count: 2, meanScore: 8 }],
  scores: [{ score: 8, count: 2 }],
  releaseYears: [{ releaseYear: 2020, count: 1 }, { releaseYear: 2021, count: 1 }],
  startYears: [{ startYear: 2023, count: 1, meanScore: 7 }, { startYear: 2024, count: 1, meanScore: 9 }],
  lengths: [],
  countries: [{ country: "JP", count: 1 }, { country: "KR", count: 1 }],
};
const entry = (id: number, title: string) =>
  ({
    id, mediaId: id, status: "COMPLETED", score: 8, progress: 12, repeat: 0, updatedAt: id, startedAt: null, completedAt: null,
    media: { id, type: "ANIME", title: { romaji: title, english: null, native: null }, coverImage: { large: null }, genres: ["Action"], format: "TV", duration: 30, isAdult: false, countryOfOrigin: "JP" },
  }) as unknown as MediaListEntry;

vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  userStatistics: async () => ({ id: 1, name: "me", stats: null, statistics: { anime: block, manga: block } }),
}));
vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  fetchMediaList: async () => ({ fromCache: false, pending: 0, fetchedAt: 0, lists: [{ name: "x", status: "COMPLETED", isCustomList: false, entries: [entry(1, "First"), entry(2, "Second")] }] }),
}));

import Statistics from "./Statistics";

const Where = () => <output data-testid="where">{`${useNavigationType()} ${useLocation().search}`}</output>;
const mount = (route: string) => renderWithProviders(<><Statistics /><Where /></>, { route });
const pickOf = (link: HTMLElement) => new URLSearchParams(link.getAttribute("href")!.split("?")[1]).get("titles");

beforeEach(() => {
  useContentFilter.setState({ level: "off", ready: true, error: null });
  signIn();
});
afterEach(() => {
  cleanup();
  signOut();
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("the statistics lead to their titles", () => {
  it("opens the titles behind a genre and finds the way back to the same part", async () => {
    const user = userEvent.setup({ delay: null });
    mount("/stats?tab=genresTags");
    await user.click(await screen.findByRole("link", { name: /^1?\s*Action/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Action" })).toBeInTheDocument();
    expect(await screen.findAllByRole("link", { name: "Second" })).not.toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "stats.genresTags" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^POP \?tab=genresTags$/));
    expect(screen.getByTestId("where")).not.toHaveTextContent("titles");
  });

  it("finds the way back from titles that are the first page open, too", async () => {
    mount("/stats?tab=genresTags&titles=genre:Action");
    await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name: "stats.genresTags" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^REPLACE \?tab=genresTags$/));
  });

  it("links a tag, a score's column, a format, both kinds of year and a country", async () => {
    mount("/stats?tab=genresTags");
    expect(pickOf(await screen.findByRole("link", { name: /Magic/ }))).toBe("tag:Magic");
    cleanup();
    mount("/stats?tab=ratings");
    expect(pickOf(await screen.findByRole("link", { name: /stats\.titlesScore.*"8"/ }))).toBe("score:8");
    expect(pickOf(screen.getByRole("link", { name: /format\.TV/ }))).toBe("format:TV");
    cleanup();
    mount("/stats?tab=years");
    expect(pickOf(await screen.findByRole("link", { name: /^2020/ }))).toBe("released:2020");
    expect(pickOf(screen.getAllByRole("link", { name: /^2023/ })[0])).toBe("started:2023");
    cleanup();
    mount("/stats");
    expect(pickOf(await screen.findByRole("link", { name: /country\.KR/ }))).toBe("country:KR");
  });

  it("sends a person and a studio to their own page, narrowed to the list", async () => {
    mount("/stats?tab=people");
    expect(await screen.findByRole("link", { name: /Some Voice/ })).toHaveAttribute("href", "/staff/500?mine=1");
    expect(screen.getByRole("link", { name: /Some Studio/ })).toHaveAttribute("href", "/studio/31?mine=1");
  });

  it("leaves the titles when another part or medium is chosen", async () => {
    const user = userEvent.setup({ delay: null });
    mount("/stats?tab=genresTags&titles=genre:Action");
    await screen.findByRole("heading", { level: 2, name: "Action" });
    await user.click(within(screen.getByRole("radiogroup", { name: "stats.mediaTypeLabel" })).getByRole("radio", { name: "nav.manga" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("?tab=genresTags&type=MANGA"));
    expect(screen.getByTestId("where")).not.toHaveTextContent("titles");
  });
});
