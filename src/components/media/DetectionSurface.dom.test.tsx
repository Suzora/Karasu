import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import DetectionSurface, { ScrobbleActions } from "./DetectionSurface";
import MatchPicker from "@/components/overlays/MatchPicker";
import { useNowPlaying, type NowPlaying, type ScrobbleState } from "@/stores/nowPlaying";
import { renderWithProviders } from "@/test/render";
import { idleScrobble, media, nowPlaying } from "@/test/fixtures";

const correct = vi.hoisted(() => vi.fn((_input: { episodeOffset?: number }) => Promise.resolve(null)));
vi.mock("@/stores/nowPlaying", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/stores/nowPlaying")>()),
  setDetectionOverride: correct,
}));
vi.mock("@/api/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/queries")>()),
  searchMedia: () => Promise.resolve({ media: [media({ id: 9 })] }),
}));

function mount(playing: NowPlaying, scrobble: Partial<ScrobbleState>) {
  useNowPlaying.setState({ current: playing, scrobble: idleScrobble(scrobble) });
  return renderWithProviders(<DetectionSurface playing={playing} />);
}

describe("a block is worded for what is being read or watched", () => {
  const manga = nowPlaying({ mediaType: "MANGA" });

  it("speaks of chapters for a manga", () => {
    mount(manga, { phase: "blocked", reason: { code: "alreadyWatched", episode: 5, progress: 7 } });
    expect(screen.getByText(/^nowPlaying\.blockedAlreadyWatchedManga:/)).toBeTruthy();
  });

  it("speaks of chapters for a gap in a manga", () => {
    mount(manga, { phase: "blocked", reason: { code: "episodeGap", episode: 9, progress: 5 } });
    expect(screen.getByText(/^nowPlaying\.blockedGapManga:/)).toBeTruthy();
  });

  it("still speaks of episodes for an anime", () => {
    mount(nowPlaying(), { phase: "blocked", reason: { code: "episodeGap", episode: 9, progress: 5 } });
    expect(screen.getByText(/^nowPlaying\.blockedGap:/)).toBeTruthy();
  });

  it("asks for the real chapter when a manga match is corrected", () => {
    const noop = () => {};
    renderWithProviders(
      <MatchPicker parsedTitle="A" season={-1} mediaType="MANGA" detectedEpisode={5} onPick={noop} onCancel={noop} />,
    );
    expect(screen.getByLabelText(/^library\.reallyChapter/)).toBeTruthy();
  });
});

describe("a correction is counted from the number the file carries", () => {
  beforeEach(() => correct.mockClear());

  async function pick(playing: NowPlaying, typed?: string): Promise<number | undefined> {
    useNowPlaying.setState({ current: playing, scrobble: idleScrobble() });
    renderWithProviders(<ScrobbleActions playing={playing} />);
    fireEvent.click(screen.getByRole("button", { name: "nowPlaying.correctTitle" }));
    const field = await screen.findByLabelText<HTMLInputElement>(/^library\.reallyEpisode/);
    if (typed) fireEvent.change(field, { target: { value: typed } });
    fireEvent.click(await screen.findByText("Cowboy Bebop"));
    return correct.mock.calls[0]?.[0].episodeOffset;
  }

  // Episode 14 sent on to a sequel's episode 2 by the wrong entry's own rule.
  const redirected = { episode: 2, countedEpisode: 14, sourceEpisode: 14 };

  it("stores no offset when a redirected number is left alone", async () => {
    expect(await pick(nowPlaying(redirected))).toBe(0);
  });

  it("keeps the offset a correction already has", async () => {
    expect(await pick(nowPlaying({ episode: 2, countedEpisode: 2, sourceEpisode: 14, overridden: true }))).toBe(-12);
  });

  it("takes a typed number against the file's own", async () => {
    expect(await pick(nowPlaying(redirected), "3")).toBe(-11);
  });
});
