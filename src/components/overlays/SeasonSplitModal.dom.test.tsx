import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SequelCandidate } from "@/api/queries";
import { useContentFilter } from "@/stores/contentFilter";
import { renderWithProviders } from "@/test/render";

const sequels = vi.fn<(id: number) => Promise<SequelCandidate[]>>();

vi.mock("@/api/anilist", async (orig) => ({
  ...(await orig<typeof import("@/api/anilist")>()),
  isTauri: true,
}));
vi.mock("@/api/queries", async (orig) => ({
  ...(await orig<typeof import("@/api/queries")>()),
  sequelsOf: (id: number) => sequels(id),
}));

import { SeasonSplitModal } from "./SeasonSplitModal";

const sequel = (over: Partial<SequelCandidate> = {}): SequelCandidate => ({
  id: 2,
  title: { romaji: "Second Season", english: null, native: null },
  coverImage: { large: "https://img.example/second.jpg" },
  format: "TV",
  episodes: 12,
  status: "FINISHED",
  isAdult: false,
  genres: [],
  startDate: { year: 2020 },
  ...over,
});

const target = {
  mediaId: 1,
  title: "First Season",
  overflow: { firstExtra: 13, extraFiles: 12, knownEpisodes: 12, hint: null },
  maxEpisode: 24,
} as unknown as Parameters<typeof SeasonSplitModal>[0]["target"];

const open = () =>
  renderWithProviders(<SeasonSplitModal target={target} onConfirm={() => {}} onClose={() => {}} error={null} pending={false} />);

beforeEach(() => {
  sequels.mockReset();
  useContentFilter.setState({ level: "off", blurAdult: true, ready: true, error: null });
});

afterEach(() => {
  useContentFilter.setState({ level: "strict", ready: false, error: null });
});

describe("the season split's sequels", () => {
  it("says the request failed rather than that there is no sequel, and asks again on a press", async () => {
    sequels.mockRejectedValueOnce(new Error("NETWORK")).mockResolvedValueOnce([sequel()]);
    const user = userEvent.setup({ delay: null });
    open();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("library.splitNoSequels")).toBeNull();
    await user.click(screen.getByRole("button", { name: "common.retry" }));
    expect(await screen.findByText("Second Season")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says there is no sequel once AniList answered with none", async () => {
    sequels.mockResolvedValue([]);
    open();
    await waitFor(() => expect(screen.getByText("library.splitNoSequels")).toBeInTheDocument());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("blurs an explicit sequel's cover while that setting is on", async () => {
    sequels.mockResolvedValue([sequel({ isAdult: true }), sequel({ id: 3, title: { romaji: "Third Season", english: null, native: null } })]);
    open();
    const cover = async (name: string) => (await screen.findByRole("button", { name: new RegExp(name) })).querySelector("img");
    expect(await cover("Second Season")).toHaveClass("veil-thumb");
    expect(await cover("Third Season")).not.toHaveClass("veil-thumb");
  });
});
