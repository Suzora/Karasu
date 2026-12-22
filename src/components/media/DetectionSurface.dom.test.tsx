import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import DetectionSurface from "./DetectionSurface";
import MatchPicker from "@/components/overlays/MatchPicker";
import { useNowPlaying, type NowPlaying, type ScrobbleState } from "@/stores/nowPlaying";
import { renderWithProviders } from "@/test/render";
import { idleScrobble, nowPlaying } from "@/test/fixtures";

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
