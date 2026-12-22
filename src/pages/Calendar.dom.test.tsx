import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useNavigate, type NavigateFunction } from "react-router";
import type { AiringSlot } from "@/api/queries";
import { forgetPlaces } from "@/lib/scrollMemory";
import { useContentFilter } from "@/stores/contentFilter";
import { entry, listResult, media } from "@/test/fixtures";
import { renderWithProviders, signIn, signOut } from "@/test/render";

const listed = vi.hoisted(() => ({ result: { lists: [] } as unknown }));
const asked = vi.hoisted(() => ({ weeks: [] as number[] }));
/** What a test changes about the one title that airs; null leaves its cover out. */
const airs = vi.hoisted(() => ({ cover: null as string | null, isAdult: false }));

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
  fetchMediaList: () => Promise.resolve(listed.result),
}));

vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  airingWeek: (gt: number): Promise<AiringSlot[]> => {
    asked.weeks.push(gt);
    return Promise.resolve([
      {
        id: 1,
        episode: 3,
        airingAt: gt + 3600,
        media: {
          id: 154587,
          type: "ANIME",
          title: { romaji: "Frieren", english: null, native: null },
          coverImage: { large: airs.cover },
          format: "TV",
          isAdult: airs.isAdult,
          genres: [],
        },
      } as unknown as AiringSlot,
    ]);
  },
}));

import Calendar from "./Calendar";

const nav: { go: NavigateFunction } = { go: () => {} };

function Nav() {
  nav.go = useNavigate();
  return null;
}

function Harness() {
  return (
    <>
      <Nav />
      <Routes>
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/media/:id" element={<p>title page</p>} />
      </Routes>
    </>
  );
}

const scrollerOf = (el: HTMLElement) => el.closest<HTMLElement>(".overflow-y-auto")!;

beforeEach(() => {
  signIn();
});

afterEach(() => {
  signOut();
  forgetPlaces();
  listed.result = { lists: [] };
  Object.assign(airs, { cover: null, isAdult: false });
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("Calendar's week", () => {
  it("starts today, as the Overview's week does, rather than on the Monday before", async () => {
    asked.weeks.length = 0;
    renderWithProviders(<Harness />, { route: "/calendar" });
    await screen.findByRole("button", { name: "calendar.nextWeek" });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    expect(asked.weeks[0]).toBe(Math.floor(today.getTime() / 1000));
  });
});

describe("Calendar's edges", () => {
  it("shows a list title that airs exactly as the week begins, and leaves out one that airs as it ends", async () => {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const start = Math.floor(midnight.getTime() / 1000);
    midnight.setDate(midnight.getDate() + 7);
    const end = Math.floor(midnight.getTime() / 1000);
    const airing = (id: number, romaji: string, airingAt: number) =>
      entry({ id, media: media({ id, title: { romaji, english: null, native: null }, nextAiringEpisode: { episode: 5, airingAt } }) });
    listed.result = listResult([airing(1, "At the start", start), airing(2, "At the end", end)]);
    renderWithProviders(<Harness />, { route: "/calendar" });
    expect(await screen.findByRole("link", { name: /At the start/ })).toBeInTheDocument();
    // The count beside the lens is of what is drawn, so the next week's first episode is not in it.
    expect(screen.getByRole("button", { name: /calendar\.lensMine/ })).toHaveTextContent(/1$/);
  });
});

describe("Calendar and Back", () => {
  it("returns to where the week was left when Back comes from a title it opened", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Harness />, { route: "/calendar?lens=all" });

    const slot = await screen.findByRole("link", { name: /Frieren/ });
    const scroller = scrollerOf(slot);
    scroller.scrollTop = 640;
    fireEvent.scroll(scroller);

    await user.click(slot);
    expect(await screen.findByText("title page")).toBeInTheDocument();
    act(() => nav.go(-1));

    const again = await screen.findByRole("link", { name: /Frieren/ });
    await waitFor(() => expect(scrollerOf(again).scrollTop).toBe(640));
  });
});

describe("Calendar's column", () => {
  it("chooses the lens and the view from pressed buttons, and exports from a small icon by the title", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Harness />, { route: "/calendar?lens=all" });
    await screen.findByRole("link", { name: /Frieren/ });
    expect(screen.getByRole("button", { name: /calendar\.lensAll/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "calendar.exportIcs" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /calendar\.viewTiles/ }));
    expect(screen.getByRole("button", { name: /calendar\.viewTiles/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: /calendar\.lensMine/ }));
    expect(screen.getByRole("button", { name: /calendar\.lensMine/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers the way back to this week only once the week moved", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Harness />, { route: "/calendar" });
    await screen.findByRole("button", { name: "calendar.nextWeek" });
    expect(screen.queryByRole("button", { name: "calendar.thisWeek" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "calendar.nextWeek" }));
    expect(await screen.findByRole("button", { name: "calendar.thisWeek" })).toBeInTheDocument();
  });
});

describe("Calendar's tiles", () => {
  it("write the title under the cover, with only the time and the state on the art", async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Harness />, { route: "/calendar?lens=all" });
    await screen.findByRole("link", { name: /Frieren/ });
    await user.click(screen.getByRole("button", { name: /calendar\.viewTiles/ }));
    const tile = await screen.findByRole("link", { name: /Frieren/ });
    const cover = tile.querySelector("[data-cover]")!;
    expect(cover).not.toHaveTextContent("Frieren");
    expect(tile).toHaveTextContent("Frieren");
  });
});

describe("Calendar's covers", () => {
  const cover = async () => (await screen.findByRole("link", { name: /Frieren/ })).querySelector("img")!;
  const views: ["viewWeek" | "viewTiles" | "viewAgenda", string][] = [
    ["viewWeek", "veil"],
    ["viewTiles", "veil"],
    ["viewAgenda", "veil-thumb"],
  ];

  it.each(views)("blur an explicit title in %s while that setting is on, and only then", async (view, veil) => {
    Object.assign(airs, { cover: "https://img.example/18.jpg", isAdult: true });
    useContentFilter.setState({ level: "off", blurAdult: true, ready: true, error: null });
    const user = userEvent.setup({ delay: null });
    renderWithProviders(<Harness />, { route: "/calendar?lens=all" });
    await user.click(await screen.findByRole("button", { name: `calendar.${view}` }));
    expect(await cover()).toHaveClass(veil);
    // The blur spreads past the picture, so its frame has to cut it off.
    if (veil === "veil") expect((await cover()).parentElement).toHaveClass("overflow-hidden");
    act(() => useContentFilter.setState({ blurAdult: false }));
    expect(await cover()).not.toHaveClass(veil);
  });

  it("stay clear for every other title", async () => {
    Object.assign(airs, { cover: "https://img.example/tv.jpg" });
    useContentFilter.setState({ level: "off", blurAdult: true, ready: true, error: null });
    renderWithProviders(<Harness />, { route: "/calendar?lens=all" });
    expect((await cover()).className).not.toContain("veil");
  });
});
