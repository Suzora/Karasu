import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router";
import type { MediaListEntry } from "@/api/types";

const { cached } = vi.hoisted(() => ({ cached: { entry: undefined as unknown } }));

vi.mock("@/api/anilist", async (original) => ({ ...(await original<object>()), isTauri: true }));
vi.mock("@/hooks/useCachedEntry", () => ({ useCachedEntry: () => cached.entry, useCachedList: () => undefined }));
vi.mock("@/components/media/DetailTabs", () => ({ DetailTabs: () => null }));
vi.mock("@/api/queries", async (original) => ({
  ...(await original<object>()),
  animeDetail: async () => ({
    id: 7, type: "ANIME", title: { romaji: "Seven", english: null, native: null }, coverImage: {}, bannerImage: null,
    status: "FINISHED", format: "TV", episodes: 12, duration: 24, chapters: null, volumes: null, genres: [], tags: [],
    synonyms: [], relations: { edges: [] }, studios: { edges: [] }, externalLinks: [], rankings: [],
    recommendations: { nodes: [], pageInfo: {} }, mediaListEntry: null, isAdult: false,
  }),
}));

import { renderWithProviders } from "@/test/render";
import { useAuth } from "@/stores/auth";
import { useLibrary } from "@/stores/library";
import AnimeDetail from "@/pages/AnimeDetail";

const show = async () => {
  renderWithProviders(<Routes><Route path="/media/:id" element={<AnimeDetail />} /></Routes>, { route: "/media/7" });
  await screen.findByRole("heading", { level: 1, name: "Seven" });
};

/** The page keys its columns on its own width, which the sidebar takes from; the window's says nothing about it. */
describe("AnimeDetail's columns", () => {
  const at = async (width: number) => {
    const main = document.createElement("main");
    main.id = "main";
    Object.defineProperty(main, "offsetWidth", { value: width });
    document.body.append(main);
    try {
      await show();
      return document.querySelector("aside") !== null;
    } finally {
      main.remove();
    }
  };

  it("stands in one column where the side column would leave the rest too little", async () => {
    expect(await at(560)).toBe(false);
  });

  it("keeps its side column on a wide page", async () => {
    expect(await at(1024)).toBe(true);
  });
});

/** AniList answers no entry in local mode, so everything counted from it has to read the local list's. */
describe("AnimeDetail with a local list", () => {
  beforeEach(() => {
    useAuth.setState({ mode: "local", viewer: null });
    useLibrary.setState({ episodes: { 7: [1, 2, 12] } });
  });

  it("offers neither time left nor the next episode for a title that is done", async () => {
    cached.entry = { id: 1, mediaId: 7, status: "COMPLETED", progress: 12 } as MediaListEntry;
    await show();
    expect(screen.queryByText(/detail\.timeLeft/)).toBeNull();
    expect(screen.queryByRole("button", { name: "common.playNext" })).toBeNull();
  });

  it("offers both while an episode is left", async () => {
    cached.entry = { id: 1, mediaId: 7, status: "CURRENT", progress: 11 } as MediaListEntry;
    await show();
    expect(screen.getByText(/detail\.timeLeft/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "common.playNext" })).toBeInTheDocument();
  });

  it("waits for the local list before it counts what is left", async () => {
    cached.entry = undefined;
    await show();
    expect(screen.queryByText(/detail\.timeLeft/)).toBeNull();
    expect(screen.queryByRole("button", { name: "common.playNext" })).toBeNull();
  });
});
