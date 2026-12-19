import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MediaListEntry } from "@/api/types";
import { useContentFilter } from "@/stores/contentFilter";
import { checkA11y } from "@/test/a11y";
import { renderWithProviders } from "@/test/render";

const listTags = vi.fn<() => Promise<{ id: number; tags: { name: string; rank: number }[] }[]>>();
vi.mock("@/api/queries", async (orig) => ({ ...(await orig<typeof import("@/api/queries")>()), listTags: () => listTags() }));
vi.mock("@/api/anilist", async (orig) => ({ ...(await orig<typeof import("@/api/anilist")>()), isTauri: true }));

import { StatTitles } from "./StatTitles";

const entry = (id: number, title: string, score = 0, genres = ["Action"]) =>
  ({
    id, mediaId: id, status: "COMPLETED", score, progress: 12, updatedAt: id, startedAt: null,
    media: { id, type: "ANIME", title: { romaji: title, english: null, native: null }, coverImage: { large: null }, genres, format: "TV", duration: 30, isAdult: false },
  }) as unknown as MediaListEntry;
const entries = [entry(1, "Good", 7), entry(2, "Best", 9), entry(3, "Other", 8, ["Drama"])];
const back = vi.fn();
const mount = (pick: Parameters<typeof StatTitles>[0]["pick"], list = entries, loading = false) =>
  renderWithProviders(<StatTitles pick={pick} entries={list} loading={loading} type="ANIME" userId={1} backLabel="stats.genresTags" onBack={back} />);

beforeEach(() => useContentFilter.setState({ level: "off", ready: true, error: null }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("StatTitles", () => {
  it("shows the titles behind a genre, the best rated first, without a request", async () => {
    const { container } = mount({ by: "genre", value: "Action" });
    expect(screen.getByRole("heading", { level: 2, name: "Action" })).toBeInTheDocument();
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/media/2", "/media/1"]);
    expect(screen.getByText(/stats\.titleCount/)).toBeInTheDocument();
    expect(listTags).not.toHaveBeenCalled();
    await checkA11y(container);
  });

  it("goes back on a press", async () => {
    mount({ by: "genre", value: "Action" });
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "stats.genresTags" }));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("asks for the list's tags only for a tag, and can ask again after a failure", async () => {
    listTags.mockRejectedValueOnce(new Error("NETWORK")).mockResolvedValueOnce([{ id: 3, tags: [{ name: "Magic", rank: 80 }] }]);
    mount({ by: "tag", value: "Magic" });
    await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name: "common.retry" }));
    expect((await screen.findAllByRole("link")).map((l) => l.getAttribute("href"))).toEqual(["/media/3"]);
    expect(listTags).toHaveBeenCalledTimes(2);
  });

  it("says so when no listed title is behind the row, but never while the list is still loading", () => {
    mount({ by: "country", value: "KR" });
    expect(screen.getByText("stats.titlesNone")).toBeInTheDocument();
    cleanup();
    mount({ by: "country", value: "KR" }, [], true);
    expect(screen.queryByText("stats.titlesNone")).toBeNull();
  });

  it("draws a long answer in steps", async () => {
    mount({ by: "genre", value: "Action" }, Array.from({ length: 70 }, (_, i) => entry(i + 1, `T${i}`)));
    expect(screen.getAllByRole("link")).toHaveLength(60);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "social.loadMorePlain" }));
    expect(screen.getAllByRole("link")).toHaveLength(70);
  });
});
