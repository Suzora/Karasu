import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { renderWithProviders } from "@/test/render";
import { EpisodeRows } from "./EpisodeRows";

const rows = Array.from({ length: 9 }, (_, i) => ({ number: i + 1, name: `Part ${i + 1}`, url: `https://example.com/${i + 1}`, site: "Site", seen: i < 2 }));

describe("EpisodeRows", () => {
  it("shows six, then all of them on request", () => {
    renderWithProviders(<EpisodeRows rows={rows} />);
    expect(screen.getAllByText(/^Part /)).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: /detail\.episodesShowAll/ }));
    expect(screen.getAllByText(/^Part /)).toHaveLength(9);
    expect(screen.queryByRole("button", { name: /detail\.episodesShowAll/ })).not.toBeInTheDocument();
  });

  it("offers no button when six hold everything", () => {
    renderWithProviders(<EpisodeRows rows={rows.slice(0, 6)} />);
    expect(screen.queryByRole("button", { name: /detail\.episodesShowAll/ })).not.toBeInTheDocument();
  });

  it("says in words which ones are watched and opens the one pressed", () => {
    renderWithProviders(<EpisodeRows rows={rows} />);
    expect(screen.getAllByText("detail.episodeSeen")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /Part 3/ }));
    expect(vi.mocked(openUrl)).toHaveBeenCalledWith("https://example.com/3");
  });

  it("disables an episode with nowhere to go", () => {
    renderWithProviders(<EpisodeRows rows={[{ ...rows[0], url: null }]} />);
    expect(screen.getByRole("button", { name: /Part 1/ })).toBeDisabled();
  });
});
