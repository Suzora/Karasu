import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router";
import type { MediaListEntry } from "@/api/types";

const { cached, draft } = vi.hoisted(() => ({
  cached: { entry: undefined as unknown },
  /** Stands in for a part that keeps typed text in its own state, as the composers and the quick editor do. */
  draft: async (label: string) => {
    const { createElement, useState } = await import("react");
    return function Draft() {
      const [text, setText] = useState("");
      return createElement("textarea", { "aria-label": label, value: text, onChange: (e: { target: { value: string } }) => setText(e.target.value) });
    };
  },
}));

vi.mock("@/api/anilist", async (original) => ({ ...(await original<object>()), isTauri: true }));
vi.mock("@/hooks/useCachedEntry", () => ({ useCachedEntry: () => cached.entry, useCachedList: () => undefined }));
vi.mock("@/components/media/DetailTabs", async () => ({ DetailTabs: await draft("review") }));
vi.mock("@/components/media/StatusMenu", async () => ({ StatusMenu: await draft("notes") }));
vi.mock("@/api/queries", async (original) => ({
  ...(await original<object>()),
  animeDetail: async () => ({
    id: 7, type: "ANIME", title: { romaji: "Seven", english: null, native: null }, coverImage: {}, bannerImage: null,
    status: "FINISHED", format: "TV", episodes: 12, duration: 24, chapters: null, volumes: null, genres: [], tags: [],
    synonyms: [], studios: { edges: [] }, externalLinks: [], rankings: [],
    // Related titles stand after the tabs in one column and before them in two.
    relations: { edges: [{ relationType: "SEQUEL", node: { id: 8, type: "ANIME", title: { romaji: "Eight", english: null, native: null }, coverImage: {}, genres: [], isAdult: false } }] },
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
  let main: HTMLElement;
  let width = 0;
  let observers: { run: () => void; target?: Element }[] = [];

  beforeEach(() => {
    observers = [];
    vi.stubGlobal("ResizeObserver", class {
      private own: { run: () => void; target?: Element };
      constructor(run: () => void) {
        observers.push((this.own = { run }));
      }
      observe(target: Element) {
        this.own.target = target;
      }
      unobserve() {}
      disconnect() {
        this.own.target = undefined;
      }
    });
    main = document.createElement("main");
    main.id = "main";
    Object.defineProperty(main, "offsetWidth", { get: () => width });
    document.body.append(main);
  });

  afterEach(() => {
    main.remove();
    vi.unstubAllGlobals();
  });

  const at = async (px: number) => {
    width = px;
    await show();
  };
  const resize = (px: number) =>
    act(() => {
      width = px;
      for (const o of observers) if (o.target === main) o.run();
    });
  const sideColumn = () => screen.queryByRole("complementary");

  it("stands in one column where the side column would leave the rest too little", async () => {
    await at(560);
    expect(sideColumn()).toBeNull();
  });

  it("keeps its side column on a wide page", async () => {
    await at(1024);
    expect(sideColumn()).not.toBeNull();
  });

  it.each([[560, 816], [816, 560]])("keeps typed text and its field in place from %i to %i px", async (from, to) => {
    useAuth.setState({ mode: "local", viewer: null });
    cached.entry = { id: 1, mediaId: 7, status: "CURRENT", progress: 1 } as MediaListEntry;
    await at(from);
    const fields = ["review", "notes"].map((name) => screen.getByRole("textbox", { name }));
    for (const field of fields) fireEvent.change(field, { target: { value: "half a sentence" } });
    expect(sideColumn() !== null).toBe(from === 816);
    // A field that is only moved keeps its text, but the phone's keyboard closes and an open dialog enters again.
    const moves = new MutationObserver(() => {});
    moves.observe(document.body, { childList: true, subtree: true });

    resize(to);

    expect(sideColumn() !== null).toBe(to === 816);
    const removed = moves.takeRecords().flatMap((m) => [...m.removedNodes]);
    moves.disconnect();
    expect(screen.getByRole("textbox", { name: "review" })).toHaveValue("half a sentence");
    expect(screen.getByRole("textbox", { name: "notes" })).toHaveValue("half a sentence");
    expect(fields.filter((field) => removed.some((node) => node.contains(field)))).toEqual([]);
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
